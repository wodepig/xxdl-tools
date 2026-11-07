<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { ipcClient } from '../../ipc/client'
import type { ScannedFile } from '../../../../shared/types/scan'
import type { OutputConfig, ApplyProgress } from '../../../../shared/types/output'
import type { WatermarkPreset } from '../../../../shared/types/watermark'
import {
  IMAGE_FORMAT_OPTIONS,
  DEFAULT_IMAGE_FORMATS,
  IMAGE_WATERMARK_IPC
} from '../../../../shared/types/image-watermark'
import type { ImageWatermarkConfig } from '../../../../shared/types/image-watermark'
import { renderTextAsImage, stripDataUrl } from '../../utils/watermark-text'
import { createNameMatcher } from '../../../../shared/name-filter'
import { useWatermarkPresets } from '../../composables/useWatermarkPresets'
import WatermarkPresetEditor from '../../components/tools/watermark/WatermarkPresetEditor.vue'
import OutputModePicker from '../../components/tools/OutputModePicker.vue'
import NameFilterInput from '../../components/tools/NameFilterInput.vue'

console.log('[image-watermark] 页面初始化')

// ——— 目录与格式 ———
const rootDir = ref('')
const formats = ref<string[]>([...DEFAULT_IMAGE_FORMATS])
const nameFilter = ref('')
const files = ref<ScannedFile[]>([])
const selected = ref<Set<string>>(new Set())
const scanning = ref(false)
const scanError = ref('')
const truncated = ref(false)
const scanElapsed = ref(0)

// ——— 预设（与 DOCX/PPT 水印工具共用）———
const { presets, selectedPresetId, selectedPreset, load: loadPresets, save: savePreset, remove: removePreset } =
  useWatermarkPresets()
const showPresetEditor = ref(false)

// ——— 缩略图 ———
const thumbCache = ref<Map<string, string>>(new Map())
const thumbQueue: string[] = []
let thumbActive = 0
const THUMB_CONCURRENCY = 5
const THUMB_CACHE_MAX = 300

// ——— 单张预览 ———
const previewTarget = ref('')
const previewOriginal = ref('')
const previewWatermarked = ref('')
const previewing = ref(false)

// ——— 输出方式 ———
const output = ref<OutputConfig>({
  mode: 'copy',
  onConflict: 'rename',
  flatten: false,
  copySuffix: '_wm'
})

// ——— 执行 ———
const applying = ref(false)
const progress = ref<ApplyProgress | null>(null)
const lastOutputRoot = ref('')

// ——— 文件名筛选（纯视图层过滤，不触发重扫）———
const nameMatcher = computed(() => createNameMatcher(nameFilter.value))
const filteredFiles = computed(() => {
  const test = nameMatcher.value
  return test ? files.value.filter((f) => test(f.name, f.baseName)) : files.value
})

// ——— 分页 ———
const PAGE = 60
const visibleCount = ref(PAGE)

watch(nameFilter, () => {
  visibleCount.value = PAGE
  // 正在预览的图被筛掉了，切到命中结果里的第一张
  const list = filteredFiles.value
  if (list.length > 0 && !list.some((f) => f.path === previewTarget.value)) {
    previewTarget.value = list[0].path
  }
})

const visibleFiles = computed(() => filteredFiles.value.slice(0, visibleCount.value))
const selectedFiles = computed(() => files.value.filter((f) => selected.value.has(f.path)))
const allChecked = computed(() => {
  const list = filteredFiles.value
  return list.length > 0 && list.every((f) => selected.value.has(f.path))
})

// ——— 目录选择 ———
async function selectDir(): Promise<void> {
  const dir = await ipcClient.imageWatermark.selectDir()
  if (!dir) return
  rootDir.value = dir
  await runScan()
}

async function runScan(): Promise<void> {
  if (!rootDir.value) return
  if (formats.value.length === 0) {
    notify('请至少勾选一种图片格式', 'error')
    return
  }
  scanning.value = true
  scanError.value = ''
  files.value = []
  selected.value = new Set()
  visibleCount.value = PAGE
  thumbCache.value = new Map()

  const res = await ipcClient.imageWatermark.scan({
    rootDir: rootDir.value,
    extensions: formats.value,
    probeImageSize: true
  })
  scanning.value = false

  if (!res.ok) {
    scanError.value = res.error
    return
  }
  files.value = res.files
  truncated.value = res.truncated
  scanElapsed.value = res.elapsedMs
  selected.value = new Set(res.files.map((f) => f.path))
  queueThumbs(filteredFiles.value.slice(0, visibleCount.value).map((f) => f.path))
  persist()
  if (filteredFiles.value.length > 0) previewTarget.value = filteredFiles.value[0].path
}

function toggleFormat(value: string): void {
  const next = formats.value.includes(value)
    ? formats.value.filter((v) => v !== value)
    : [...formats.value, value]
  formats.value = next
}

// ——— 缩略图按需加载 ———
function queueThumbs(paths: string[]): void {
  for (const p of paths) {
    if (thumbCache.value.has(p)) continue
    if (!thumbQueue.includes(p)) thumbQueue.push(p)
  }
  pumpThumbs()
}

function pumpThumbs(): void {
  while (thumbActive < THUMB_CONCURRENCY && thumbQueue.length > 0) {
    const path = thumbQueue.shift()!
    if (thumbCache.value.has(path)) continue
    thumbActive++
    ipcClient.imageWatermark
      .thumbnail({ path, maxSize: 200 })
      .then((url) => {
        if (url) {
          const next = new Map(thumbCache.value)
          next.set(path, url)
          // LRU：Map 保序，超出上限时淘汰最早的
          while (next.size > THUMB_CACHE_MAX) {
            const first = next.keys().next().value
            if (first === undefined) break
            next.delete(first)
          }
          thumbCache.value = next
        }
      })
      .catch(() => {
        /* 单张失败忽略 */
      })
      .finally(() => {
        thumbActive--
        pumpThumbs()
      })
  }
}

watch(visibleCount, () => {
  queueThumbs(filteredFiles.value.slice(0, visibleCount.value).map((f) => f.path))
})

// ——— 勾选 ———
function toggle(path: string): void {
  const next = new Set(selected.value)
  if (next.has(path)) next.delete(path)
  else next.add(path)
  selected.value = next
  if (next.has(path)) previewTarget.value = path
}

/** 全选 / 取消全选只作用于筛选命中的图片，避免误操作筛掉的那些 */
function toggleAll(): void {
  const next = new Set(selected.value)
  if (allChecked.value) {
    for (const f of filteredFiles.value) next.delete(f.path)
  } else {
    for (const f of filteredFiles.value) next.add(f.path)
  }
  selected.value = next
}

/** 已勾选但被文件名筛掉的数量（筛选是视图过滤，不会自动改勾选状态） */
const outOfFilterSelectedCount = computed(() => {
  if (!nameMatcher.value) return 0
  const inFilter = new Set(filteredFiles.value.map((f) => f.path))
  let n = 0
  for (const p of selected.value) {
    if (!inFilter.has(p)) n++
  }
  return n
})

/** 把勾选范围收窄到筛选结果 */
function selectOnlyFiltered(): void {
  selected.value = new Set(filteredFiles.value.map((f) => f.path))
}

// ——— 预设 ———
const samplePaths = computed(() => {
  const arr: string[] = []
  if (previewTarget.value) arr.push(previewTarget.value)
  else if (filteredFiles.value[0]?.path) arr.push(filteredFiles.value[0].path)
  return arr
})

async function onPresetSaved(preset: WatermarkPreset): Promise<void> {
  try {
    await savePreset(preset)
    notify('预设已保存', 'success')
    showPresetEditor.value = false
    await runPreview()
  } catch (e) {
    notify(`保存失败: ${e}`, 'error')
  }
}

async function onPresetDelete(id: string): Promise<void> {
  try {
    await removePreset(id)
    notify('预设已删除', 'success')
  } catch (e) {
    notify(`删除失败: ${e}`, 'error')
  }
}

// ——— 单张预览 ———
async function runPreview(): Promise<void> {
  const target = previewTarget.value || filteredFiles.value[0]?.path
  if (!target) return
  if (!selectedPreset.value) {
    previewOriginal.value = ''
    previewWatermarked.value = ''
    return
  }
  previewing.value = true
  try {
    const textAsImagePath = await buildTextAsImage(selectedPreset.value)
    const res = await ipcClient.imageWatermark.preview({
      sourcePath: target,
      presetId: selectedPreset.value.id,
      textAsImagePath,
      maxSize: 320
    })
    if (res) {
      previewOriginal.value = res.original
      previewWatermarked.value = res.watermarked
    } else {
      previewOriginal.value = ''
      previewWatermarked.value = ''
    }
  } catch (e) {
    console.error('[image-watermark] 预览失败:', e)
  } finally {
    previewing.value = false
  }
}

/** 文字水印预渲染成图片后落盘，返回路径 */
async function buildTextAsImage(preset: WatermarkPreset): Promise<string | undefined> {
  if (preset.type !== 'text' || !preset.content) return undefined
  const dataUrl = renderTextAsImage(
    preset.content,
    preset.fontSize || 36,
    preset.color || '#000000',
    preset.scale || 100
  )
  return await ipcClient.watermark.saveTempImage(stripDataUrl(dataUrl))
}

watch(selectedPresetId, () => runPreview())
watch(previewTarget, () => runPreview())

// ——— 输出目录 ———
async function pickOutputDir(): Promise<void> {
  const dir = await ipcClient.imageWatermark.selectOutputDir(rootDir.value || undefined)
  if (!dir) return
  output.value = { ...output.value, outputDir: dir }
}

// ——— 执行 ———
function onProgressPayload(...args: unknown[]): void {
  const p = args[1] as ApplyProgress | undefined
  if (p && typeof p === 'object') progress.value = p
}

async function applyWatermark(): Promise<void> {
  if (selectedFiles.value.length === 0) {
    notify('请先勾选要处理的图片', 'error')
    return
  }
  if (!selectedPreset.value) {
    notify('请选择水印预设', 'error')
    return
  }
  if (output.value.mode === 'newDir' && !output.value.outputDir) {
    notify('请选择输出目录', 'error')
    return
  }
  if (output.value.mode === 'overwrite') {
    if (
      !window.confirm(
        `覆盖模式会直接改写 ${selectedFiles.value.length} 张原图，且不可撤销。建议先备份。\n\n确定继续吗？`
      )
    ) {
      return
    }
  }

  applying.value = true
  progress.value = null
  ipcClient.on(IMAGE_WATERMARK_IPC.PROGRESS, onProgressPayload)

  const textAsImagePath = await buildTextAsImage(selectedPreset.value)
  const res = await ipcClient.imageWatermark.apply({
    rootDir: rootDir.value,
    items: selectedFiles.value.map((f) => ({ path: f.path, newName: f.name })),
    presetId: selectedPreset.value.id,
    textAsImagePath,
    output: output.value
  })

  applying.value = false
  progress.value = null

  if (!res.ok) {
    notify(res.error || '执行失败', 'error')
    return
  }
  lastOutputRoot.value = res.outputRoot
  if (res.cancelled) {
    notify(
      `已停止，已完成 ${res.success} 张（失败 ${res.failed}），已完成的不会回滚`,
      'error'
    )
  } else {
    notify(`完成：成功 ${res.success} / 失败 ${res.failed} / 跳过 ${res.skipped}`, 'success')
  }
  persist()
}

function cancelApply(): void {
  ipcClient.imageWatermark.cancel()
}

// ——— Toast ———
const toast = ref('')
const toastType = ref<'success' | 'error'>('success')
let toastTimer: ReturnType<typeof setTimeout> | null = null
function notify(msg: string, type: 'success' | 'error' = 'success'): void {
  toast.value = msg
  toastType.value = type
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toast.value = ''
  }, 3200)
}

// ——— 持久化 ———
let persistTimer: ReturnType<typeof setTimeout> | null = null
function persist(): void {
  if (persistTimer) clearTimeout(persistTimer)
  persistTimer = setTimeout(() => {
    const cfg: ImageWatermarkConfig = {
      lastRootDir: rootDir.value,
      lastExtensions: formats.value,
      lastPresetId: selectedPresetId.value,
      lastOutput: output.value,
      lastNameFilter: nameFilter.value.trim()
    }
    ipcClient.imageWatermark.setConfig(cfg)
  }, 500)
}

watch([rootDir, formats, selectedPresetId, output, nameFilter], persist)

onMounted(async () => {
  try {
    const cfg = await ipcClient.imageWatermark.getConfig()
    if (cfg.lastRootDir) rootDir.value = cfg.lastRootDir
    if (cfg.lastExtensions?.length) formats.value = cfg.lastExtensions
    if (cfg.lastOutput) output.value = cfg.lastOutput
    if (cfg.lastNameFilter) nameFilter.value = cfg.lastNameFilter
  } catch (e) {
    console.error('[image-watermark] 读取配置失败:', e)
  }
  await loadPresets()
  try {
    const saved = await ipcClient.imageWatermark.getConfig()
    if (saved.lastPresetId) selectedPresetId.value = saved.lastPresetId
  } catch {
    /* ignore */
  }
})

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1048576).toFixed(1)} MB`
}

onBeforeUnmount(() => {
  if (toastTimer) clearTimeout(toastTimer)
  if (persistTimer) clearTimeout(persistTimer)
})
</script>

<template>
  <div class="flex h-full flex-col overflow-hidden">
    <div class="flex-1 overflow-y-auto p-6">
      <div class="mx-auto max-w-5xl space-y-6">
        <!-- ① 选择主目录 + 格式 -->
        <div
          class="rounded-xl border"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
        >
          <div
            class="flex items-center justify-between border-b px-5 py-3.5"
            :style="{ borderColor: 'var(--border)' }"
          >
            <div class="flex items-center gap-2.5">
              <div class="h-2.5 w-2.5 rounded-full" style="background-color: #6366f1"></div>
              <span class="text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">
                选择主目录
              </span>
            </div>
            <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
              递归遍历所有子目录与孙子目录
            </span>
          </div>
          <div class="space-y-3 p-5">
            <div class="flex flex-wrap items-center gap-2">
              <UButton icon="i-heroicons-folder-plus" @click="selectDir">
                {{ rootDir ? '重新选择' : '选择目录' }}
              </UButton>
              <span
                class="min-w-0 flex-1 truncate text-xs"
                :style="{ color: rootDir ? 'var(--text-primary)' : 'var(--text-muted)' }"
              >
                {{ rootDir || '未选择目录' }}
              </span>
              <UButton
                variant="outline"
                size="sm"
                icon="i-heroicons-arrow-path"
                :loading="scanning"
                :disabled="!rootDir || scanning"
                @click="runScan"
              >
                {{ scanning ? '扫描中…' : '重新扫描' }}
              </UButton>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <span class="text-xs" :style="{ color: 'var(--text-secondary)' }">图片格式</span>
              <label
                v-for="opt in IMAGE_FORMAT_OPTIONS"
                :key="opt.value"
                class="flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] transition-colors"
                :style="{
                  borderColor: formats.includes(opt.value) ? '#06b6d4' : 'var(--border)',
                  backgroundColor: formats.includes(opt.value)
                    ? 'rgba(6,182,212,0.08)'
                    : 'var(--bg-base)',
                  color: formats.includes(opt.value) ? '#06b6d4' : 'var(--text-secondary)'
                }"
              >
                <input
                  type="checkbox"
                  class="h-3 w-3 cursor-pointer"
                  :checked="formats.includes(opt.value)"
                  @change="toggleFormat(opt.value)"
                />
                {{ opt.label }}
              </label>
            </div>

            <NameFilterInput
              v-model="nameFilter"
              :matched="filteredFiles.length"
              :total="files.length"
            />

            <p class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
              GIF 动图处理后将变为静态图，JPEG 会重新编码（画质略有损失）
            </p>

            <p v-if="scanError" class="flex items-center gap-1.5 text-xs" style="color: #ef4444">
              <UIcon name="i-heroicons-exclamation-triangle" size="14" />
              {{ scanError }}
            </p>
            <p
              v-else-if="truncated"
              class="flex items-center gap-1.5 text-xs"
              style="color: #f59e0b"
            >
              <UIcon name="i-heroicons-exclamation-triangle" size="14" />
              文件过多已截断（上限 5000），建议缩小范围或分批操作
            </p>
            <p v-else-if="files.length" class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
              共 {{ files.length }} 张图片，扫描耗时 {{ scanElapsed }}ms
            </p>
          </div>
        </div>

        <!-- ② 图片列表 -->
        <div
          class="rounded-xl border"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
        >
          <div
            class="flex items-center justify-between border-b px-5 py-3.5"
            :style="{ borderColor: 'var(--border)' }"
          >
            <div class="flex items-center gap-2.5">
              <div class="h-2.5 w-2.5 rounded-full" style="background-color: #10b981"></div>
              <span class="text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">
                图片列表
              </span>
              <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
                已选 {{ selected.size }} / 共 {{ files.length }}
                <template v-if="nameFilter.trim()">
                  （筛选命中 {{ filteredFiles.length }}）
                </template>
              </span>
            </div>
            <button
              v-if="files.length"
              class="text-[11px] underline-offset-2 hover:underline"
              :style="{ color: '#6366f1' }"
              @click="toggleAll"
            >
              {{ allChecked ? '取消全选' : '全选' }}
            </button>
          </div>

          <div v-if="scanning" class="flex items-center justify-center gap-2 py-12">
            <UIcon name="i-heroicons-arrow-path" size="20" class="animate-spin" style="color: #6366f1" />
            <span class="text-sm" :style="{ color: 'var(--text-muted)' }">正在扫描目录…</span>
          </div>

          <div
            v-else-if="files.length === 0"
            class="flex flex-col items-center justify-center gap-2.5 py-14"
            :style="{ color: 'var(--text-muted)' }"
          >
            <UIcon name="i-heroicons-photo" size="40" class="opacity-30" />
            <p class="text-sm">
              {{ rootDir ? '该目录下没有匹配格式的图片' : '请先选择主目录' }}
            </p>
          </div>

          <div
            v-else-if="filteredFiles.length === 0"
            class="flex flex-col items-center justify-center gap-2.5 py-14"
            :style="{ color: 'var(--text-muted)' }"
          >
            <UIcon name="i-heroicons-funnel" size="40" class="opacity-30" />
            <p class="text-sm">
              没有文件名匹配「{{ nameFilter }}」的图片（共扫描到 {{ files.length }} 张）
            </p>
            <button
              class="text-[11px] underline underline-offset-2"
              :style="{ color: '#6366f1' }"
              @click="nameFilter = ''"
            >
              清除筛选
            </button>
          </div>

          <div v-else class="p-4">
            <div
              v-if="outOfFilterSelectedCount > 0"
              class="mb-3 flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-[11px]"
              :style="{
                borderColor: '#f59e0b',
                backgroundColor: 'rgba(245,158,11,0.08)',
                color: '#d97706'
              }"
            >
              <UIcon name="i-heroicons-exclamation-triangle" size="13" />
              <span>还有 {{ outOfFilterSelectedCount }} 张被筛掉的图片处于勾选状态，执行时会一并处理</span>
              <button class="underline underline-offset-2" @click="selectOnlyFiltered">
                仅选筛选结果
              </button>
            </div>
            <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              <div
                v-for="f in visibleFiles"
                :key="f.path"
                class="group relative cursor-pointer rounded-lg border p-2 transition-all"
                :style="{
                  borderColor: selected.has(f.path) ? '#06b6d4' : 'var(--border)',
                  backgroundColor: 'var(--bg-base)',
                  boxShadow: selected.has(f.path) ? '0 0 0 1px #06b6d4' : 'none'
                }"
                @click="toggle(f.path)"
              >
                <div
                  class="absolute right-2 top-2 z-10 flex h-5 w-5 items-center justify-center rounded border-2 text-white transition-all"
                  :style="{
                    borderColor: selected.has(f.path) ? '#06b6d4' : 'var(--border)',
                    backgroundColor: selected.has(f.path) ? '#06b6d4' : 'transparent'
                  }"
                >
                  <UIcon v-if="selected.has(f.path)" name="i-heroicons-check" size="10" />
                </div>
                <div
                  class="aspect-[4/3] overflow-hidden rounded-md"
                  :style="{ backgroundColor: 'var(--bg-card)' }"
                >
                  <img
                    v-if="thumbCache.get(f.path)"
                    :src="thumbCache.get(f.path)"
                    class="h-full w-full object-contain"
                    :alt="f.name"
                  />
                  <div
                    v-else
                    class="flex h-full w-full items-center justify-center"
                    :style="{ color: 'var(--text-muted)' }"
                  >
                    <UIcon name="i-heroicons-arrow-path" size="14" class="animate-spin" />
                  </div>
                </div>
                <p
                  class="mt-1.5 truncate text-[10px]"
                  :style="{ color: 'var(--text-secondary)' }"
                  :title="f.relPath"
                >
                  {{ f.name }}
                </p>
                <p class="truncate text-[9px]" :style="{ color: 'var(--text-muted)' }">
                  {{ f.width ? `${f.width}×${f.height} · ` : '' }}{{ formatSize(f.size) }}
                </p>
              </div>
            </div>
            <button
              v-if="visibleCount < filteredFiles.length"
              class="mt-3 w-full rounded-lg border py-2 text-xs transition-colors"
              :style="{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }"
              @click="visibleCount += 60"
            >
              加载更多（还有 {{ filteredFiles.length - visibleCount }} 张）
            </button>
          </div>
        </div>

        <!-- ③ 水印预设 -->
        <div
          class="rounded-xl border"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
        >
          <div
            class="flex items-center justify-between border-b px-5 py-3.5"
            :style="{ borderColor: 'var(--border)' }"
          >
            <div class="flex items-center gap-2.5">
              <div class="h-2.5 w-2.5 rounded-full" style="background-color: #f59e0b"></div>
              <span class="text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">
                水印预设
              </span>
            </div>
            <UButton
              variant="outline"
              size="sm"
              icon="i-heroicons-swatch"
              @click="showPresetEditor = true"
            >
              管理预设
            </UButton>
          </div>
          <div class="space-y-4 p-5">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-xs" :style="{ color: 'var(--text-secondary)' }">当前预设</span>
              <select
                v-model="selectedPresetId"
                class="min-w-[200px] cursor-pointer rounded-lg border px-3 py-2 text-xs outline-none"
                :style="{
                  backgroundColor: 'var(--bg-base)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-primary)'
                }"
              >
                <option v-if="presets.length === 0" value="">暂无预设，请先新建</option>
                <option v-for="p in presets" :key="p.id" :value="p.id">
                  {{ p.name }}（{{ p.type === 'text' ? '文字' : '图片' }}）
                </option>
              </select>
              <span
                v-if="selectedPreset"
                class="text-[11px]"
                :style="{ color: 'var(--text-muted)' }"
              >
                透明度 {{ selectedPreset.opacity }}% · {{ selectedPreset.position }} ·
                {{ selectedPreset.rotation }}°
              </span>
            </div>

            <!-- 单张预览 -->
            <div
              class="rounded-lg border p-3"
              :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-base)' }"
            >
              <p class="mb-2 text-[11px]" :style="{ color: 'var(--text-muted)' }">
                效果预览：
                <span :style="{ color: 'var(--text-secondary)' }">
                  {{ previewTarget || '未选择图片' }}
                </span>
              </p>
              <div class="grid gap-3 sm:grid-cols-2">
                <div>
                  <p class="mb-1 text-[10px]" :style="{ color: 'var(--text-muted)' }">原图</p>
                  <div
                    class="flex h-[180px] items-center justify-center overflow-hidden rounded border"
                    :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-card)' }"
                  >
                    <img
                      v-if="previewOriginal"
                      :src="previewOriginal"
                      class="max-h-full max-w-full object-contain"
                      alt="原图"
                    />
                    <UIcon v-else name="i-heroicons-photo" size="24" :style="{ color: 'var(--text-muted)' }" />
                  </div>
                </div>
                <div>
                  <p class="mb-1 text-[10px]" :style="{ color: 'var(--text-muted)' }">加水印后</p>
                  <div
                    class="flex h-[180px] items-center justify-center overflow-hidden rounded border"
                    :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-card)' }"
                  >
                    <img
                      v-if="previewWatermarked"
                      :src="previewWatermarked"
                      class="max-h-full max-w-full object-contain"
                      alt="加水印后"
                    />
                    <UIcon
                      v-else-if="previewing"
                      name="i-heroicons-arrow-path"
                      size="24"
                      class="animate-spin"
                      style="color: #6366f1"
                    />
                    <UIcon v-else name="i-heroicons-photo" size="24" :style="{ color: 'var(--text-muted)' }" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- ④ 输出方式 -->
        <div
          class="rounded-xl border"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
        >
          <div
            class="flex items-center gap-2.5 border-b px-5 py-3.5"
            :style="{ borderColor: 'var(--border)' }"
          >
            <div class="h-2.5 w-2.5 rounded-full" style="background-color: #8b5cf6"></div>
            <span class="text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">
              输出方式
            </span>
          </div>
          <div class="p-5">
            <OutputModePicker
              v-model="output"
              :root-dir="rootDir"
              :on-pick-output-dir="pickOutputDir"
            />
          </div>
        </div>

        <!-- ⑤ 执行 -->
        <div
          class="rounded-xl border"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
        >
          <div
            class="flex items-center gap-2.5 border-b px-5 py-3.5"
            :style="{ borderColor: 'var(--border)' }"
          >
            <div class="h-2.5 w-2.5 rounded-full" style="background-color: #06b6d4"></div>
            <span class="text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">
              执行
            </span>
          </div>
          <div class="space-y-3 p-5">
            <div class="flex flex-wrap items-center gap-2">
              <UButton
                icon="i-heroicons-play"
                :loading="applying"
                :disabled="applying || selected.size === 0"
                @click="applyWatermark"
              >
                {{ applying ? '处理中…' : `开始加水印（${selected.size}）` }}
              </UButton>
              <UButton
                v-if="applying"
                variant="outline"
                color="error"
                icon="i-heroicons-stop"
                @click="cancelApply"
              >
                停止
              </UButton>
              <UButton
                v-if="lastOutputRoot"
                variant="outline"
                icon="i-heroicons-folder-open"
                @click="ipcClient.imageWatermark.openFolder(lastOutputRoot)"
              >
                打开输出目录
              </UButton>
            </div>

            <div
              v-if="progress"
              class="space-y-1.5 rounded-lg border p-3"
              :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-base)' }"
            >
              <div class="flex items-center justify-between text-[11px]">
                <span :style="{ color: 'var(--text-secondary)' }">
                  {{ progress.done }} / {{ progress.total }}
                </span>
                <span :style="{ color: 'var(--text-muted)' }">
                  成功 {{ progress.success }} · 失败 {{ progress.failed }} · 跳过
                  {{ progress.skipped }}
                </span>
              </div>
              <div class="h-1.5 overflow-hidden rounded-full" :style="{ backgroundColor: 'var(--border)' }">
                <div
                  class="h-full rounded-full transition-all"
                  :style="{
                    width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%`,
                    backgroundColor: '#06b6d4'
                  }"
                ></div>
              </div>
              <p class="truncate text-[10px]" :style="{ color: 'var(--text-muted)' }">
                {{ progress.currentPath }}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 预设编辑弹窗 -->
    <WatermarkPresetEditor
      :open="showPresetEditor"
      :presets="presets"
      :sample-paths="samplePaths"
      @close="showPresetEditor = false"
      @saved="onPresetSaved"
      @delete="onPresetDelete"
    />

    <!-- Toast -->
    <div
      v-if="toast"
      class="fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-lg border px-4 py-2.5 text-[13px] shadow-xl"
      :style="{
        borderColor: toastType === 'error' ? '#ef4444' : '#10b981',
        backgroundColor: 'var(--bg-card)',
        color: toastType === 'error' ? '#ef4444' : '#10b981'
      }"
    >
      <UIcon
        :name="toastType === 'error' ? 'i-heroicons-x-circle' : 'i-heroicons-check-circle'"
        size="16"
      />
      {{ toast }}
    </div>
  </div>
</template>
