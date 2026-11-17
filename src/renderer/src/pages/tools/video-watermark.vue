<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { ipcClient } from '../../ipc/client'
import type { ScannedFile } from '../../../../shared/types/scan'
import type { OutputConfig, ApplyProgress } from '../../../../shared/types/output'
import type { WatermarkPreset, WatermarkTextImageRef } from '../../../../shared/types/watermark'
import {
  VIDEO_FORMAT_OPTIONS,
  DEFAULT_VIDEO_FORMATS,
  VIDEO_QUALITY_OPTIONS,
  MOVE_TRAJECTORY_OPTIONS,
  DEFAULT_MOVE_OPTIONS
} from '../../../../shared/types/video-watermark'
import type {
  FfmpegDownloadProgress,
  FfmpegStatus,
  MoveOptions,
  VideoQuality,
  VideoWatermarkConfig
} from '../../../../shared/types/video-watermark'
import { normalizeWatermarkItems } from '../../../../shared/watermark-preset'
import { buildTextImages } from '../../utils/watermark-items'
import { createNameMatcher } from '../../../../shared/name-filter'
import { positionLabel } from '../../utils/watermark-preset-view'
import { useWatermarkPresets } from '../../composables/useWatermarkPresets'
import WatermarkPresetPicker from '../../components/tools/watermark/WatermarkPresetPicker.vue'
import OutputModePicker from '../../components/tools/OutputModePicker.vue'
import NameFilterInput from '../../components/tools/NameFilterInput.vue'

console.log('[video-watermark] 页面初始化')

// ——— ffmpeg 状态 ———
const ffmpeg = ref<FfmpegStatus | null>(null)
const ffmpegChecking = ref(true)
const ffmpegBusy = ref(false)
const ffmpegError = ref('')
const ffmpegProgress = ref<FfmpegDownloadProgress | null>(null)
let offFfmpegProgress: (() => void) | null = null

const ffmpegReady = computed(() => ffmpeg.value?.ready === true)
const ffmpegSourceLabel = computed(() => {
  switch (ffmpeg.value?.source) {
    case 'downloaded':
      return '已下载'
    case 'custom':
      return '自定义路径'
    case 'system':
      return '系统 PATH'
    default:
      return '未配置'
  }
})

// ——— 目录与格式 ———
const rootDir = ref('')
const formats = ref<string[]>([...DEFAULT_VIDEO_FORMATS])
const nameFilter = ref('')
const files = ref<ScannedFile[]>([])
const selected = ref<Set<string>>(new Set())
const scanning = ref(false)
const scanError = ref('')
const truncated = ref(false)
const scanElapsed = ref(0)

// ——— 预设 ———
const { presets, selectedPresetId, selectedPreset, load: loadPresets } = useWatermarkPresets()
const presetItemCount = computed(() =>
  selectedPreset.value ? normalizeWatermarkItems(selectedPreset.value).length : 0
)

// ——— 画质 / 动态水印 ———
const quality = ref<VideoQuality>('medium')
const move = ref<MoveOptions>({ ...DEFAULT_MOVE_OPTIONS })

// ——— 预览 ———
const previewTarget = ref('')
const previewOriginal = ref('')
const previewWatermarked = ref('')
const previewing = ref(false)
const previewError = ref('')
const previewMeta = ref<{
  width: number
  height: number
  durationSec: number
  isHdr: boolean
} | null>(null)

// ——— 输出 ———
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
let offProgress: (() => void) | null = null

// ——— 筛选与分页 ———
const nameMatcher = computed(() => createNameMatcher(nameFilter.value))
const filteredFiles = computed(() => {
  const test = nameMatcher.value
  return test ? files.value.filter((f) => test(f.name, f.baseName)) : files.value
})

const PAGE = 80
const visibleCount = ref(PAGE)

watch(nameFilter, () => {
  visibleCount.value = PAGE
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

const outOfFilterSelectedCount = computed(() => {
  if (!nameMatcher.value) return 0
  const inFilter = new Set(filteredFiles.value.map((f) => f.path))
  let n = 0
  for (const p of selected.value) if (!inFilter.has(p)) n++
  return n
})

// ——— ffmpeg ———
function applyFfmpegStatus(status: FfmpegStatus | undefined): void {
  if (!status) return
  ffmpeg.value = status
  if (status.ready) ffmpegError.value = ''
}

async function refreshFfmpeg(): Promise<void> {
  ffmpegChecking.value = true
  try {
    const res = await ipcClient.videoWatermark.ffmpegStatus()
    applyFfmpegStatus(res.status)
    if (!res.ok && res.error) ffmpegError.value = res.error
  } catch (e) {
    ffmpegError.value = `检测 ffmpeg 失败：${e}`
  } finally {
    ffmpegChecking.value = false
  }
}

async function downloadFfmpeg(): Promise<void> {
  if (ffmpegBusy.value) return
  ffmpegBusy.value = true
  ffmpegError.value = ''
  ffmpegProgress.value = {
    phase: 'packument',
    percent: 0,
    received: 0,
    total: 0,
    message: '准备下载'
  }
  offFfmpegProgress = ipcClient.videoWatermark.onFfmpegProgress((p) => {
    ffmpegProgress.value = p
  })
  try {
    const res = await ipcClient.videoWatermark.ffmpegDownload()
    applyFfmpegStatus(res.status)
    if (!res.ok) {
      ffmpegError.value = res.error || '下载失败'
      notify(res.error || 'ffmpeg 下载失败', 'error')
    } else {
      notify(`ffmpeg ${res.status.version} 已就绪`, 'success')
    }
  } catch (e) {
    ffmpegError.value = `下载失败：${e}`
    notify('ffmpeg 下载失败', 'error')
  } finally {
    ffmpegBusy.value = false
    ffmpegProgress.value = null
    offFfmpegProgress?.()
    offFfmpegProgress = null
    await refreshFfmpeg()
  }
}

async function cancelFfmpegDownload(): Promise<void> {
  await ipcClient.videoWatermark.ffmpegCancelDownload()
  notify('已取消下载', 'error')
}

async function chooseFfmpeg(): Promise<void> {
  if (ffmpegBusy.value) return
  ffmpegBusy.value = true
  try {
    const res = await ipcClient.videoWatermark.ffmpegSetPath()
    if (res.ok) {
      applyFfmpegStatus(res.status)
      notify(`已使用 ${res.status.path}`, 'success')
    } else if (res.error && res.error !== '已取消') {
      ffmpegError.value = res.error
      notify(res.error, 'error')
    }
  } finally {
    ffmpegBusy.value = false
  }
}

async function detectSystemFfmpeg(): Promise<void> {
  if (ffmpegBusy.value) return
  ffmpegBusy.value = true
  try {
    const res = await ipcClient.videoWatermark.ffmpegDetectSystem()
    if (res.ok) {
      applyFfmpegStatus(res.status)
      notify(`已使用系统 ffmpeg ${res.status.version}`, 'success')
    } else {
      ffmpegError.value = res.error || '未检测到系统 ffmpeg'
      notify(ffmpegError.value, 'error')
    }
  } finally {
    ffmpegBusy.value = false
  }
}

// ——— 目录 ———
async function selectDir(): Promise<void> {
  const dir = await ipcClient.videoWatermark.selectDir()
  if (!dir) return
  rootDir.value = dir
  await runScan()
}

async function runScan(): Promise<void> {
  if (!rootDir.value) return
  if (formats.value.length === 0) {
    notify('请至少勾选一种视频格式', 'error')
    return
  }
  scanning.value = true
  scanError.value = ''
  files.value = []
  selected.value = new Set()
  visibleCount.value = PAGE

  const res = await ipcClient.videoWatermark.scan({
    rootDir: rootDir.value,
    extensions: formats.value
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
  persist()
  if (filteredFiles.value.length > 0) previewTarget.value = filteredFiles.value[0].path
}

function toggleFormat(value: string): void {
  formats.value = formats.value.includes(value)
    ? formats.value.filter((v) => v !== value)
    : [...formats.value, value]
}

// ——— 勾选 ———
function toggle(path: string): void {
  const next = new Set(selected.value)
  if (next.has(path)) next.delete(path)
  else next.add(path)
  selected.value = next
  if (next.has(path)) previewTarget.value = path
}

function toggleAll(): void {
  const next = new Set(selected.value)
  if (allChecked.value) {
    for (const f of filteredFiles.value) next.delete(f.path)
  } else {
    for (const f of filteredFiles.value) next.add(f.path)
  }
  selected.value = next
}

function selectOnlyFiltered(): void {
  selected.value = new Set(filteredFiles.value.map((f) => f.path))
}

// ——— 预览 ———
async function buildTextTiles(preset: WatermarkPreset): Promise<WatermarkTextImageRef[]> {
  return await buildTextImages(preset, (b64) => ipcClient.watermark.saveTempImage(b64))
}

async function runPreview(): Promise<void> {
  const target = previewTarget.value || filteredFiles.value[0]?.path
  if (!target || !selectedPreset.value || !ffmpegReady.value) {
    previewOriginal.value = ''
    previewWatermarked.value = ''
    previewMeta.value = null
    return
  }
  previewing.value = true
  previewError.value = ''
  try {
    const textImages = await buildTextTiles(selectedPreset.value)
    const res = await ipcClient.videoWatermark.preview({
      sourcePath: target,
      presetId: selectedPreset.value.id,
      textImages,
      move: move.value
    })
    if (res.ok && res.original && res.watermarked) {
      previewOriginal.value = res.original
      previewWatermarked.value = res.watermarked
      previewMeta.value = {
        width: res.width ?? 0,
        height: res.height ?? 0,
        durationSec: res.durationSec ?? 0,
        isHdr: Boolean(res.isHdr)
      }
    } else {
      previewOriginal.value = ''
      previewWatermarked.value = ''
      previewMeta.value = null
      previewError.value = res.error || '预览失败'
    }
  } catch (e) {
    previewError.value = `预览失败：${e}`
  } finally {
    previewing.value = false
  }
}

watch([selectedPresetId, previewTarget], () => runPreview())
watch(move, () => runPreview(), { deep: true })

// ——— 输出目录 ———
async function pickOutputDir(): Promise<void> {
  const dir = await ipcClient.videoWatermark.selectOutputDir(rootDir.value || undefined)
  if (!dir) return
  output.value = { ...output.value, outputDir: dir }
}

// ——— 执行 ———
async function applyWatermark(): Promise<void> {
  if (!ffmpegReady.value) {
    notify('请先配置 ffmpeg', 'error')
    return
  }
  if (selectedFiles.value.length === 0) {
    notify('请先勾选要处理的视频', 'error')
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
        `覆盖模式会直接替换 ${selectedFiles.value.length} 个原视频（统一输出为 MP4），且不可撤销。\n建议先备份。\n\n确定继续吗？`
      )
    ) {
      return
    }
  }

  applying.value = true
  progress.value = null
  offProgress = ipcClient.videoWatermark.onProgress((p) => {
    progress.value = p
  })

  try {
    const textImages = await buildTextTiles(selectedPreset.value)
    const res = await ipcClient.videoWatermark.apply({
      rootDir: rootDir.value,
      items: selectedFiles.value.map((f) => ({ path: f.path, newName: f.name })),
      presetId: selectedPreset.value.id,
      textImages,
      quality: quality.value,
      move: move.value,
      output: output.value
    })

    if (!res.ok) {
      notify(res.error || '执行失败', 'error')
      return
    }
    lastOutputRoot.value = res.outputRoot
    if (res.cancelled) {
      notify(`已停止，已完成 ${res.success} 个（失败 ${res.failed}），已完成的不会回滚`, 'error')
    } else {
      notify(`完成：成功 ${res.success} / 失败 ${res.failed} / 跳过 ${res.skipped}`, 'success')
    }
    if (res.errors.length > 0) {
      console.log('[video-watermark] 失败明细:', res.errors)
    }
    persist()
  } finally {
    applying.value = false
    progress.value = null
    offProgress?.()
    offProgress = null
  }
}

function cancelApply(): void {
  ipcClient.videoWatermark.cancel()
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
    const cfg: VideoWatermarkConfig = {
      lastRootDir: rootDir.value,
      lastExtensions: formats.value,
      lastPresetId: selectedPresetId.value,
      lastQuality: quality.value,
      lastOutput: output.value,
      lastNameFilter: nameFilter.value.trim(),
      lastMove: move.value
    }
    ipcClient.videoWatermark.setConfig(cfg)
  }, 500)
}

watch([rootDir, formats, selectedPresetId, quality, output, nameFilter, move], persist, {
  deep: true
})

onMounted(async () => {
  await refreshFfmpeg()
  try {
    const cfg = await ipcClient.videoWatermark.getConfig()
    if (cfg.lastRootDir) rootDir.value = cfg.lastRootDir
    if (cfg.lastExtensions?.length) formats.value = cfg.lastExtensions
    if (cfg.lastOutput) output.value = cfg.lastOutput
    if (cfg.lastNameFilter) nameFilter.value = cfg.lastNameFilter
    if (cfg.lastQuality) quality.value = cfg.lastQuality
    if (cfg.lastMove) move.value = { ...DEFAULT_MOVE_OPTIONS, ...cfg.lastMove }
  } catch (e) {
    console.error('[video-watermark] 读取配置失败:', e)
  }
  await loadPresets()
  try {
    const saved = await ipcClient.videoWatermark.getConfig()
    if (saved.lastPresetId) selectedPresetId.value = saved.lastPresetId
  } catch {
    /* ignore */
  }
})

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`
  return `${(bytes / 1073741824).toFixed(2)} GB`
}

function formatDuration(sec: number): string {
  if (!sec || sec <= 0) return '--:--'
  const total = Math.round(sec)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`
}

const qualityHint = computed(
  () => VIDEO_QUALITY_OPTIONS.find((q) => q.value === quality.value)?.desc ?? ''
)

const overallPercent = computed(() =>
  progress.value && progress.value.total > 0
    ? Math.round((progress.value.done / progress.value.total) * 100)
    : 0
)

onBeforeUnmount(() => {
  if (toastTimer) clearTimeout(toastTimer)
  if (persistTimer) clearTimeout(persistTimer)
  offProgress?.()
  offFfmpegProgress?.()
})
</script>

<template>
  <div class="flex h-full flex-col overflow-hidden">
    <div class="flex-1 overflow-y-auto p-6">
      <div class="mx-auto max-w-5xl space-y-6">
        <!-- ⓪ ffmpeg 设置 -->
        <div
          class="rounded-xl border"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
        >
          <div
            class="flex items-center justify-between border-b px-5 py-3.5"
            :style="{ borderColor: 'var(--border)' }"
          >
            <div class="flex items-center gap-2.5">
              <div
                class="h-2.5 w-2.5 rounded-full"
                :style="{ backgroundColor: ffmpegReady ? '#10b981' : '#ef4444' }"
              ></div>
              <span class="text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">
                视频引擎（ffmpeg）
              </span>
              <span
                v-if="ffmpegReady"
                class="rounded px-1.5 py-0.5 text-[10px]"
                :style="{ backgroundColor: 'rgba(16,185,129,0.1)', color: '#10b981' }"
              >
                {{ ffmpegSourceLabel }}
              </span>
            </div>
            <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
              视频水印需要 ffmpeg，可自动下载或使用本机已有的
            </span>
          </div>

          <div class="space-y-3 p-5">
            <!-- 检测中 -->
            <div v-if="ffmpegChecking" class="flex items-center gap-2">
              <UIcon
                name="i-heroicons-arrow-path"
                size="16"
                class="animate-spin"
                style="color: #6366f1"
              />
              <span class="text-xs" :style="{ color: 'var(--text-muted)' }">正在检测 ffmpeg…</span>
            </div>

            <!-- 下载中 -->
            <div v-else-if="ffmpegBusy && ffmpegProgress" class="space-y-2">
              <div class="flex items-center justify-between text-[11px]">
                <span :style="{ color: 'var(--text-secondary)' }">
                  {{ ffmpegProgress.message }}
                </span>
                <span :style="{ color: 'var(--text-muted)' }">{{ ffmpegProgress.percent }}%</span>
              </div>
              <div
                class="h-1.5 overflow-hidden rounded-full"
                :style="{ backgroundColor: 'var(--border)' }"
              >
                <div
                  class="h-full rounded-full transition-all"
                  :style="{ width: `${ffmpegProgress.percent}%`, backgroundColor: '#06b6d4' }"
                ></div>
              </div>
              <UButton
                v-if="ffmpegProgress.phase === 'download'"
                variant="outline"
                color="error"
                size="sm"
                icon="i-heroicons-stop"
                @click="cancelFfmpegDownload"
              >
                取消下载
              </UButton>
            </div>

            <!-- 已就绪 -->
            <div v-else-if="ffmpegReady" class="space-y-2.5">
              <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                <span :style="{ color: 'var(--text-secondary)' }">
                  ffmpeg {{ ffmpeg?.version }}
                </span>
                <span
                  class="min-w-0 flex-1 truncate"
                  :style="{ color: 'var(--text-muted)' }"
                  :title="ffmpeg?.path"
                >
                  {{ ffmpeg?.path }}
                </span>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <UButton
                  variant="outline"
                  size="sm"
                  icon="i-heroicons-folder-open"
                  @click="ipcClient.videoWatermark.openFolder(ffmpeg?.path || '')"
                >
                  打开所在目录
                </UButton>
                <UButton
                  variant="outline"
                  size="sm"
                  icon="i-heroicons-arrow-path"
                  :disabled="ffmpegBusy"
                  @click="chooseFfmpeg"
                >
                  更换 ffmpeg
                </UButton>
                <UButton
                  variant="outline"
                  size="sm"
                  icon="i-heroicons-arrow-down-tray"
                  :disabled="ffmpegBusy"
                  @click="downloadFfmpeg"
                >
                  重新下载
                </UButton>
              </div>
              <p class="text-[10px]" :style="{ color: 'var(--text-muted)' }">
                ffmpeg 为开源工具，部分杀毒软件可能误报，可把
                {{ ffmpeg?.path }} 添加为信任项。
              </p>
            </div>

            <!-- 未配置 / 不可用 -->
            <div v-else class="space-y-3">
              <p class="text-xs" :style="{ color: 'var(--text-secondary)' }">
                {{ ffmpeg?.message || '尚未配置 ffmpeg' }}
              </p>
              <div class="flex flex-wrap items-center gap-2">
                <UButton
                  icon="i-heroicons-arrow-down-tray"
                  :loading="ffmpegBusy"
                  :disabled="ffmpegBusy"
                  @click="downloadFfmpeg"
                >
                  自动下载（约 79MB）
                </UButton>
                <UButton
                  variant="outline"
                  icon="i-heroicons-folder-open"
                  :disabled="ffmpegBusy"
                  @click="chooseFfmpeg"
                >
                  选择本机 ffmpeg…
                </UButton>
                <button
                  class="text-[11px] underline underline-offset-2"
                  :style="{ color: '#6366f1' }"
                  :disabled="ffmpegBusy"
                  @click="detectSystemFfmpeg"
                >
                  自动检测系统已安装
                </button>
              </div>
            </div>

            <p v-if="ffmpegError" class="flex items-center gap-1.5 text-xs" style="color: #ef4444">
              <UIcon name="i-heroicons-exclamation-triangle" size="14" />
              {{ ffmpegError }}
            </p>
          </div>
        </div>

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
              递归遍历所有子目录，输出统一为 MP4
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
              <span class="text-xs" :style="{ color: 'var(--text-secondary)' }">视频格式</span>
              <label
                v-for="opt in VIDEO_FORMAT_OPTIONS"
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
              视频必须重新编码才能加水印，1080p 大约需要 2-5 倍视频时长的处理时间。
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
              共 {{ files.length }} 个视频，扫描耗时 {{ scanElapsed }}ms
            </p>
          </div>
        </div>

        <!-- ② 视频列表 -->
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
                视频列表
              </span>
              <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
                已选 {{ selected.size }} / 共 {{ files.length }}
                <template v-if="nameFilter.trim()"
                  >（筛选命中 {{ filteredFiles.length }}）</template
                >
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
            <UIcon
              name="i-heroicons-arrow-path"
              size="20"
              class="animate-spin"
              style="color: #6366f1"
            />
            <span class="text-sm" :style="{ color: 'var(--text-muted)' }">正在扫描目录…</span>
          </div>

          <div
            v-else-if="files.length === 0"
            class="flex flex-col items-center justify-center gap-2.5 py-14"
            :style="{ color: 'var(--text-muted)' }"
          >
            <UIcon name="i-heroicons-video-camera" size="40" class="opacity-30" />
            <p class="text-sm">
              {{ rootDir ? '该目录下没有匹配格式的视频' : '请先选择主目录' }}
            </p>
          </div>

          <div
            v-else-if="filteredFiles.length === 0"
            class="flex flex-col items-center justify-center gap-2.5 py-14"
            :style="{ color: 'var(--text-muted)' }"
          >
            <UIcon name="i-heroicons-funnel" size="40" class="opacity-30" />
            <p class="text-sm">
              没有文件名匹配「{{ nameFilter }}」的视频（共扫描到 {{ files.length }} 个）
            </p>
            <button
              class="text-[11px] underline underline-offset-2"
              :style="{ color: '#6366f1' }"
              @click="nameFilter = ''"
            >
              清除筛选
            </button>
          </div>

          <div v-else>
            <div
              v-if="outOfFilterSelectedCount > 0"
              class="m-4 mb-0 flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-[11px]"
              :style="{
                borderColor: '#f59e0b',
                backgroundColor: 'rgba(245,158,11,0.08)',
                color: '#d97706'
              }"
            >
              <UIcon name="i-heroicons-exclamation-triangle" size="13" />
              <span
                >还有
                {{ outOfFilterSelectedCount }} 个被筛掉的视频处于勾选状态，执行时会一并处理</span
              >
              <button class="underline underline-offset-2" @click="selectOnlyFiltered">
                仅选筛选结果
              </button>
            </div>

            <div class="p-4">
              <div
                class="overflow-hidden rounded-lg border"
                :style="{ borderColor: 'var(--border)' }"
              >
                <div
                  v-for="f in visibleFiles"
                  :key="f.path"
                  class="vw-row flex cursor-pointer items-center gap-3 border-b px-3 py-2.5 transition-colors last:border-b-0"
                  :style="{ borderColor: 'var(--border)' }"
                  @click="toggle(f.path)"
                >
                  <span
                    class="flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 text-white"
                    :style="{
                      borderColor: selected.has(f.path) ? '#06b6d4' : 'var(--border)',
                      backgroundColor: selected.has(f.path) ? '#06b6d4' : 'transparent'
                    }"
                  >
                    <UIcon v-if="selected.has(f.path)" name="i-heroicons-check" size="10" />
                  </span>
                  <UIcon
                    name="i-heroicons-video-camera"
                    size="16"
                    class="shrink-0"
                    :style="{ color: selected.has(f.path) ? '#06b6d4' : 'var(--text-muted)' }"
                  />
                  <div class="min-w-0 flex-1">
                    <p
                      class="truncate text-xs"
                      :style="{ color: 'var(--text-primary)' }"
                      :title="f.relPath"
                    >
                      {{ f.name }}
                    </p>
                    <p class="truncate text-[10px]" :style="{ color: 'var(--text-muted)' }">
                      {{ f.relPath }}
                    </p>
                  </div>
                  <span class="shrink-0 text-[10px]" :style="{ color: 'var(--text-muted)' }">
                    {{ formatSize(f.size) }}
                  </span>
                </div>
              </div>
              <button
                v-if="visibleCount < filteredFiles.length"
                class="mt-3 w-full rounded-lg border py-2 text-xs transition-colors"
                :style="{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }"
                @click="visibleCount += 80"
              >
                加载更多（还有 {{ filteredFiles.length - visibleCount }} 个）
              </button>
            </div>
          </div>
        </div>

        <!-- ③ 水印与画质 -->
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
                水印与画质
              </span>
            </div>
            <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
              预设只能选择，维护请到「水印管理」
            </span>
          </div>

          <div class="space-y-4 p-5">
            <div class="flex flex-col gap-2">
              <span class="text-xs" :style="{ color: 'var(--text-secondary)' }">当前预设</span>
              <WatermarkPresetPicker
                :presets="presets"
                :model-value="selectedPresetId"
                size="md"
                @update:model-value="selectedPresetId = $event"
              />
            </div>

            <div
              v-if="selectedPreset"
              class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-2 text-[11px]"
              :style="{ backgroundColor: 'var(--bg-base)', color: 'var(--text-muted)' }"
            >
              <span>
                类型：
                <span :style="{ color: 'var(--text-secondary)' }">
                  {{ selectedPreset.type === 'text' ? '文字' : '图片' }}
                </span>
              </span>
              <span>
                位置：
                <span :style="{ color: 'var(--text-secondary)' }">
                  {{ move.enabled ? '动态（按下方轨迹）' : positionLabel(selectedPreset.position) }}
                </span>
              </span>
              <span>透明度 {{ selectedPreset.opacity }}%</span>
              <span>旋转 {{ selectedPreset.rotation }}°</span>
              <span v-if="presetItemCount > 1">
                内容 {{ presetItemCount }} 组
                <template v-if="!move.enabled && selectedPreset.position !== 'tile'">
                  （仅第 1 组生效）
                </template>
              </span>
            </div>

            <!-- 动态水印 -->
            <div
              class="space-y-3 rounded-lg border p-3"
              :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-base)' }"
            >
              <label class="flex cursor-pointer items-center gap-2">
                <input v-model="move.enabled" type="checkbox" class="h-3.5 w-3.5 cursor-pointer" />
                <span class="text-xs font-medium" :style="{ color: 'var(--text-primary)' }">
                  水印移动（全屏扫描）
                </span>
                <span class="text-[10px]" :style="{ color: 'var(--text-muted)' }">
                  开启后忽略预设里的位置设置，多组内容同屏移动、相位错开
                </span>
              </label>

              <div v-if="move.enabled" class="flex flex-wrap items-center gap-x-4 gap-y-2 pl-1">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-[11px]" :style="{ color: 'var(--text-secondary)' }">轨迹</span>
                  <label
                    v-for="opt in MOVE_TRAJECTORY_OPTIONS"
                    :key="opt.value"
                    class="cursor-pointer rounded-md border px-2 py-1 text-[11px] transition-colors"
                    :style="{
                      borderColor: move.trajectory === opt.value ? '#06b6d4' : 'var(--border)',
                      backgroundColor:
                        move.trajectory === opt.value ? 'rgba(6,182,212,0.08)' : 'transparent',
                      color: move.trajectory === opt.value ? '#06b6d4' : 'var(--text-secondary)'
                    }"
                    :title="opt.desc"
                    @click="move.trajectory = opt.value"
                  >
                    {{ opt.label }}
                  </label>
                </div>
                <div class="flex items-center gap-2">
                  <span class="text-[11px]" :style="{ color: 'var(--text-secondary)' }">
                    每趟耗时
                  </span>
                  <input
                    v-model.number="move.cycleSec"
                    type="number"
                    min="1"
                    max="600"
                    class="w-16 rounded-md border px-2 py-1 text-[11px] outline-none"
                    :style="{
                      backgroundColor: 'var(--bg-base)',
                      borderColor: 'var(--border)',
                      color: 'var(--text-primary)'
                    }"
                  />
                  <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">秒</span>
                </div>
              </div>
              <div
                v-if="move.enabled"
                class="pl-1 text-[10px]"
                :style="{ color: 'var(--text-muted)' }"
              >
                {{ MOVE_TRAJECTORY_OPTIONS.find((o) => o.value === move.trajectory)?.desc }}
              </div>
            </div>

            <!-- 画质 -->
            <div class="space-y-2">
              <div class="flex items-center gap-2">
                <span class="text-xs" :style="{ color: 'var(--text-secondary)' }">画质</span>
                <span class="text-[10px]" :style="{ color: 'var(--text-muted)' }">
                  {{ qualityHint }}（视频加水印必然重新编码）
                </span>
              </div>
              <div class="flex flex-wrap gap-2">
                <label
                  v-for="opt in VIDEO_QUALITY_OPTIONS"
                  :key="opt.value"
                  class="flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] transition-colors"
                  :style="{
                    borderColor: quality === opt.value ? '#06b6d4' : 'var(--border)',
                    backgroundColor:
                      quality === opt.value ? 'rgba(6,182,212,0.08)' : 'var(--bg-base)',
                    color: quality === opt.value ? '#06b6d4' : 'var(--text-secondary)'
                  }"
                >
                  <input
                    type="radio"
                    class="h-3 w-3 cursor-pointer"
                    :checked="quality === opt.value"
                    @change="quality = opt.value"
                  />
                  {{ opt.label }}
                </label>
              </div>
            </div>

            <!-- 预览 -->
            <div
              class="rounded-lg border p-3"
              :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-base)' }"
            >
              <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
                  效果预览（抽第 1 秒一帧）：
                  <span :style="{ color: 'var(--text-secondary)' }">
                    {{ previewTarget || '未选择视频' }}
                  </span>
                </p>
                <span
                  v-if="previewMeta"
                  class="text-[10px]"
                  :style="{ color: 'var(--text-muted)' }"
                >
                  {{ previewMeta.width }}×{{ previewMeta.height }} ·
                  {{ formatDuration(previewMeta.durationSec) }}
                  <template v-if="previewMeta.isHdr"> · HDR/10bit（输出转 SDR）</template>
                </span>
              </div>
              <div class="grid gap-3 sm:grid-cols-2">
                <div>
                  <p class="mb-1 text-[10px]" :style="{ color: 'var(--text-muted)' }">原帧</p>
                  <div
                    class="flex h-[180px] items-center justify-center overflow-hidden rounded border"
                    :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-card)' }"
                  >
                    <img
                      v-if="previewOriginal"
                      :src="previewOriginal"
                      class="max-h-full max-w-full object-contain"
                      alt="原帧"
                    />
                    <UIcon
                      v-else
                      name="i-heroicons-photo"
                      size="24"
                      :style="{ color: 'var(--text-muted)' }"
                    />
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
                    <UIcon
                      v-else
                      name="i-heroicons-photo"
                      size="24"
                      :style="{ color: 'var(--text-muted)' }"
                    />
                  </div>
                </div>
              </div>
              <p v-if="!ffmpegReady" class="mt-2 text-[10px]" style="color: #f59e0b">
                配置 ffmpeg 后即可预览
              </p>
              <p v-else-if="previewError" class="mt-2 text-[10px]" style="color: #ef4444">
                {{ previewError }}
              </p>
            </div>
          </div>
        </div>

        <!-- ④ 输出方式 -->
        <div
          class="rounded-xl border"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
        >
          <div
            class="flex items-center justify-between border-b px-5 py-3.5"
            :style="{ borderColor: 'var(--border)' }"
          >
            <div class="flex items-center gap-2.5">
              <div class="h-2.5 w-2.5 rounded-full" style="background-color: #8b5cf6"></div>
              <span class="text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">
                输出方式
              </span>
            </div>
            <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
              所有输出统一为 MP4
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
                :disabled="applying || selected.size === 0 || !ffmpegReady"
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
                @click="ipcClient.videoWatermark.openFolder(lastOutputRoot)"
              >
                打开输出目录
              </UButton>
              <span v-if="!ffmpegReady" class="text-[11px]" style="color: #f59e0b">
                先在上方配置 ffmpeg
              </span>
            </div>

            <div
              v-if="progress"
              class="space-y-2 rounded-lg border p-3"
              :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-base)' }"
            >
              <div class="flex items-center justify-between text-[11px]">
                <span :style="{ color: 'var(--text-secondary)' }">
                  总进度 {{ progress.done }} / {{ progress.total }}（{{ overallPercent }}%）
                </span>
                <span :style="{ color: 'var(--text-muted)' }">
                  成功 {{ progress.success }} · 失败 {{ progress.failed }} · 跳过
                  {{ progress.skipped }}
                </span>
              </div>
              <div
                class="h-1.5 overflow-hidden rounded-full"
                :style="{ backgroundColor: 'var(--border)' }"
              >
                <div
                  class="h-full rounded-full transition-all"
                  :style="{ width: `${overallPercent}%`, backgroundColor: '#06b6d4' }"
                ></div>
              </div>
              <div
                v-if="typeof progress.filePercent === 'number'"
                class="flex items-center gap-2 text-[10px]"
                :style="{ color: 'var(--text-muted)' }"
              >
                <span class="shrink-0">当前文件 {{ Math.round(progress.filePercent) }}%</span>
                <div
                  class="h-1 flex-1 overflow-hidden rounded-full"
                  :style="{ backgroundColor: 'var(--border)' }"
                >
                  <div
                    class="h-full rounded-full transition-all"
                    :style="{
                      width: `${Math.min(100, Math.max(0, progress.filePercent))}%`,
                      backgroundColor: '#8b5cf6'
                    }"
                  ></div>
                </div>
              </div>
              <p class="truncate text-[10px]" :style="{ color: 'var(--text-muted)' }">
                {{ progress.currentPath }}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>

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

<style scoped>
.vw-row:hover {
  background-color: var(--bg-card-hover);
}
</style>
