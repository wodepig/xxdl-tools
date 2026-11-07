<script setup lang="ts">
import { ref, computed, watch, onBeforeUnmount } from 'vue'
import { ipcClient } from '../../ipc/client'
import type { ScannedFile } from '../../../../shared/types/scan'
import type { OutputConfig, ApplyProgress } from '../../../../shared/types/output'
import type { RenameRule, SequenceOptions } from '../../../../shared/rename-engine'
import {
  computeRenamePlan,
  ruleNeedsImageSize,
  defaultAffixRule,
  defaultTemplateRule,
  defaultReplaceRule
} from '../../../../shared/rename-engine'
import type { FileRenameConfig } from '../../../../shared/types/file-rename'
import { FILE_RENAME_IPC } from '../../../../shared/types/file-rename'
import { createNameMatcher } from '../../../../shared/name-filter'
import OutputModePicker from '../../components/tools/OutputModePicker.vue'
import NameFilterInput from '../../components/tools/NameFilterInput.vue'

console.log('[file-rename] 页面初始化')

const TOOL_ID = 'file-rename'
void TOOL_ID

// ——— 目录与文件 ———
const rootDir = ref('')
const files = ref<ScannedFile[]>([])
const selected = ref<Set<string>>(new Set())
const scanning = ref(false)
const scanError = ref('')
const truncated = ref(false)
const scanElapsed = ref(0)
const extFilter = ref('')
const nameFilter = ref('')
const probedImageSize = ref(false)

// ——— 规则 ———
const ruleKind = ref<RenameRule['kind']>('affix')
const affixRule = ref(defaultAffixRule())
const templateRule = ref(defaultTemplateRule())
const replaceRule = ref(defaultReplaceRule())
const sequence = ref<SequenceOptions>({ indexStart: 1, dirIndexStart: 1 })

const rule = computed<RenameRule>(() => {
  if (ruleKind.value === 'template') return templateRule.value
  if (ruleKind.value === 'replace') return replaceRule.value
  return affixRule.value
})

// ——— 输出方式 ———
const output = ref<OutputConfig>({
  mode: 'copy',
  onConflict: 'rename',
  flatten: false,
  copySuffix: '_copy'
})

// ——— 执行 ———
const applying = ref(false)
const progress = ref<ApplyProgress | null>(null)
const resultType = ref<'success' | 'error'>('success')
const lastOutputRoot = ref('')

// ——— 分页 ———
const PAGE = 100
const visibleCount = ref(PAGE)

// ——— 变量提示 ———
const VAR_GROUPS: { title: string; items: { token: string; desc: string }[] }[] = [
  {
    title: '基础',
    items: [
      { token: '{name}', desc: '原文件名' },
      { token: '{ext}', desc: '扩展名' },
      { token: '{index}', desc: '全局序号' },
      { token: '{index:000}', desc: '序号补零到 3 位' },
      { token: '{dirIndex}', desc: '目录内序号' },
      { token: '{dirname}', desc: '所在文件夹名' }
    ]
  },
  {
    title: '时间',
    items: [
      { token: '{date}', desc: '今天日期' },
      { token: '{date:YYYYMMDD}', desc: '指定格式' },
      { token: '{time}', desc: '当前时间' },
      { token: '{created}', desc: '文件创建时间' },
      { token: '{modified}', desc: '文件修改时间' }
    ]
  },
  {
    title: '属性',
    items: [
      { token: '{size}', desc: '文件大小' },
      { token: '{width}', desc: '图片宽度' },
      { token: '{height}', desc: '图片高度' }
    ]
  }
]

function insertToken(token: string): void {
  templateRule.value.template += token
}

// ——— 文件名筛选（纯视图层过滤，不触发重扫）———
const nameMatcher = computed(() => createNameMatcher(nameFilter.value))
const filteredFiles = computed(() => {
  const test = nameMatcher.value
  return test ? files.value.filter((f) => test(f.name, f.baseName)) : files.value
})

watch(nameFilter, () => {
  visibleCount.value = PAGE
})

// ——— 计算改名预览 ———
const selectedFiles = computed(() => files.value.filter((f) => selected.value.has(f.path)))

const plan = computed(() => {
  if (selectedFiles.value.length === 0) return []
  return computeRenamePlan(selectedFiles.value, rule.value, sequence.value)
})

const planMap = computed(() => {
  const m = new Map<string, string>()
  for (const p of plan.value) m.set(p.file.path, p.newName)
  return m
})

const changedCount = computed(() => {
  let n = 0
  for (const p of plan.value) {
    if (p.newName !== p.file.name) n++
  }
  return n
})

// ——— 目录选择 ———
async function selectDir(): Promise<void> {
  const dir = await ipcClient.fileRename.selectDir()
  if (!dir) return
  rootDir.value = dir
  await runScan()
}

async function runScan(): Promise<void> {
  if (!rootDir.value) return
  console.log(
    '[file-rename] 开始扫描:',
    rootDir.value,
    '| 扩展名过滤:',
    extFilter.value || '(全部)',
    '| 探测图片尺寸:', ruleNeedsImageSize(rule.value)
  )
  scanning.value = true
  scanError.value = ''
  files.value = []
  selected.value = new Set()
  visibleCount.value = PAGE

  const needSize = ruleNeedsImageSize(rule.value)
  const res = await ipcClient.fileRename.scan({
    rootDir: rootDir.value,
    extensions: parseExt(extFilter.value),
    probeImageSize: needSize
  })
  scanning.value = false
  console.log(
    '[file-rename] 扫描返回:',
    res.ok ? `${res.files.length} 个文件, 耗时 ${res.elapsedMs}ms` : `失败 ${res.error}`
  )

  if (!res.ok) {
    scanError.value = res.error
    return
  }
  files.value = res.files
  truncated.value = res.truncated
  scanElapsed.value = res.elapsedMs
  probedImageSize.value = needSize
  selected.value = new Set(res.files.map((f) => f.path))
  persist()
}

function parseExt(input: string): string[] {
  return input
    .split(/[,，\s]+/)
    .map((s) => s.trim().toLowerCase().replace(/^\./, ''))
    .filter(Boolean)
}

// 规则用到宽高但尚未探测时，自动重扫一次
let rescanTimer: ReturnType<typeof setTimeout> | null = null
watch(rule, () => {
  if (rescanTimer) clearTimeout(rescanTimer)
  rescanTimer = setTimeout(() => {
    if (!rootDir.value) return
    if (ruleNeedsImageSize(rule.value) && !probedImageSize.value) {
      runScan()
    }
  }, 600)
})

// ——— 勾选 ———
const allChecked = computed(() => {
  const list = filteredFiles.value
  return list.length > 0 && list.every((f) => selected.value.has(f.path))
})
const selectedCount = computed(() => selected.value.size)

function toggle(path: string): void {
  const next = new Set(selected.value)
  if (next.has(path)) next.delete(path)
  else next.add(path)
  selected.value = next
}

/** 全选 / 取消全选只作用于筛选命中的文件，避免误操作筛掉的那些 */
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

// ——— 输出目录 ———
async function pickOutputDir(): Promise<void> {
  const dir = await ipcClient.fileRename.selectDir('选择输出目录')
  if (!dir) return
  output.value = { ...output.value, outputDir: dir }
}

let progressHits = 0
let lastProgressLog = 0
/** 进度监听的取消函数，避免每次执行都重复注册一个监听器 */
let unsubProgress: (() => void) | null = null

// ——— 执行 ———
function onProgressPayload(...args: unknown[]): void {
  const p = args[1] as ApplyProgress | undefined
  if (p && typeof p === 'object') {
    progress.value = p
    progressHits++
    const now = Date.now()
    if (progressHits === 1 || progressHits % 50 === 0 || now - lastProgressLog > 2000) {
      lastProgressLog = now
      console.log(
        `[file-rename] 进度 ${p.done}/${p.total} (成功 ${p.success} 失败 ${p.failed} 跳过 ${p.skipped})`,
        p.currentPath
      )
    }
  }
}

function ensureProgressListener(): void {
  if (unsubProgress) return
  unsubProgress = ipcClient.on(FILE_RENAME_IPC.PROGRESS, onProgressPayload)
}

async function applyRename(): Promise<void> {
  console.log('[file-rename] 点击执行', {
    勾选数: selectedFiles.value.length,
    改名数: changedCount.value,
    mode: output.value.mode,
    onConflict: output.value.onConflict,
    flatten: output.value.flatten,
    outputDir: output.value.outputDir ?? '(未设置)',
    rootDir: rootDir.value
  })

  if (selectedFiles.value.length === 0) {
    console.warn('[file-rename] 中止：未勾选任何文件')
    notify('请先勾选要处理的文件', 'error')
    return
  }
  if (output.value.mode === 'newDir' && !output.value.outputDir) {
    console.warn('[file-rename] 中止：新目录模式但未选择输出目录')
    notify('请选择输出目录', 'error')
    return
  }
  if (changedCount.value === 0 && output.value.mode !== 'newDir') {
    console.warn('[file-rename] 中止：新文件名与原文件名完全相同')
    notify('新文件名与原文件名相同，无需处理', 'error')
    return
  }
  if (output.value.mode === 'overwrite') {
    const preview = plan.value
      .filter((p) => p.newName !== p.file.name)
      .slice(0, 5)
      .map((p) => `${p.file.name} → ${p.newName}`)
      .join('\n')
    console.log('[file-rename] 覆盖模式，弹出原生 confirm 确认框（若窗口卡住，检查是否被弹到主窗口后面）')
    const confirmed = window.confirm(
      `覆盖模式将改写 ${changedCount.value} 个文件，且不可撤销。\n\n${preview}\n\n确定继续吗？`
    )
    console.log('[file-rename] confirm 返回:', confirmed)
    if (!confirmed) {
      console.log('[file-rename] 用户取消了确认框')
      return
    }
  }

  applying.value = true
  progress.value = null
  progressHits = 0
  ensureProgressListener()

  const payload = {
    rootDir: rootDir.value,
    items: plan.value.map((p) => ({ path: p.file.path, newName: p.newName })),
    output: output.value
  }
  console.log(`[file-rename] 发起 IPC apply，共 ${payload.items.length} 项`, payload.items.slice(0, 3))

  const t0 = Date.now()
  const slowTimer = setTimeout(() => {
    console.warn(
      '[file-rename] 主进程 5 秒未返回，可能卡在某个文件的 IO 上。' +
        '请查看主进程日志（dev 模式看终端；打包版看 数据目录/logs/xxdl-tools-*.log），' +
        '搜索 [output-path] 的「卡住告警」即可定位到具体文件。'
    )
  }, 5000)

  let res: Awaited<ReturnType<typeof ipcClient.fileRename.apply>>
  try {
    res = await ipcClient.fileRename.apply(payload)
  } catch (e) {
    clearTimeout(slowTimer)
    applying.value = false
    progress.value = null
    console.error('[file-rename] IPC apply 抛出异常:', e)
    notify(`执行异常: ${e}`, 'error')
    return
  }
  clearTimeout(slowTimer)
  console.log(`[file-rename] IPC apply 返回，耗时 ${Date.now() - t0}ms`, res)

  applying.value = false
  progress.value = null

  if (!res.ok) {
    console.error('[file-rename] 执行失败:', res.error)
    notify(res.error || '执行失败', 'error')
    return
  }
  lastOutputRoot.value = res.outputRoot
  if (res.errors.length > 0) {
    console.error('[file-rename] 失败明细:', res.errors)
  }
  if (res.cancelled) {
    notify(
      `已停止，已完成 ${res.success} 个（失败 ${res.failed}），已完成的不会回滚`,
      'error'
    )
  } else {
    notify(`完成：成功 ${res.success} / 失败 ${res.failed} / 跳过 ${res.skipped}`, 'success')
  }
  persist()
  console.log('[file-rename] 执行完毕，重新扫描目录')
  await runScan()
}

function cancelApply(): void {
  console.log('[file-rename] 点击停止')
  ipcClient.fileRename.cancel()
}

/** 打开主进程日志文件（在文件管理器中选中） */
async function openLogFile(): Promise<void> {
  try {
    const p = await ipcClient.fileRename.getLogPath()
    console.log('[file-rename] 主进程日志路径:', p)
    await ipcClient.fileRename.openFolder(p)
  } catch (e) {
    console.error('[file-rename] 打开日志失败:', e)
    notify('打开日志失败', 'error')
  }
}

// ——— Toast ———
const toast = ref('')
let toastTimer: ReturnType<typeof setTimeout> | null = null
function notify(msg: string, type: 'success' | 'error' = 'success'): void {
  toast.value = msg
  resultType.value = type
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
    const cfg: FileRenameConfig = {
      lastRootDir: rootDir.value,
      lastRule: rule.value,
      lastSequence: sequence.value,
      lastOutput: output.value,
      lastExtensions: parseExt(extFilter.value),
      lastNameFilter: nameFilter.value.trim()
    }
    ipcClient.fileRename.setConfig(cfg)
  }, 500)
}

watch([rootDir, output, sequence, rule, nameFilter], persist)

async function loadConfig(): Promise<void> {
  try {
    const cfg = await ipcClient.fileRename.getConfig()
    if (cfg.lastRootDir) rootDir.value = cfg.lastRootDir
    if (cfg.lastRule) {
      ruleKind.value = cfg.lastRule.kind
      if (cfg.lastRule.kind === 'affix') affixRule.value = cfg.lastRule
      else if (cfg.lastRule.kind === 'template') templateRule.value = cfg.lastRule
      else replaceRule.value = cfg.lastRule
    }
    if (cfg.lastSequence) sequence.value = cfg.lastSequence
    if (cfg.lastOutput) output.value = cfg.lastOutput
    if (cfg.lastExtensions?.length) extFilter.value = cfg.lastExtensions.join(', ')
    if (cfg.lastNameFilter) nameFilter.value = cfg.lastNameFilter
  } catch (e) {
    console.error('[file-rename] 读取配置失败:', e)
  }
}

loadConfig()

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1048576).toFixed(1)} MB`
}

const visibleFiles = computed(() => filteredFiles.value.slice(0, visibleCount.value))

onBeforeUnmount(() => {
  if (toastTimer) clearTimeout(toastTimer)
  if (rescanTimer) clearTimeout(rescanTimer)
  if (persistTimer) clearTimeout(persistTimer)
  unsubProgress?.()
  unsubProgress = null
})
</script>

<template>
  <div class="flex h-full flex-col overflow-hidden">
    <div class="flex-1 overflow-y-auto p-6">
      <div class="mx-auto max-w-5xl space-y-6">
        <!-- ① 选择主目录 -->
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
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-xs" :style="{ color: 'var(--text-secondary)' }">
                扩展名过滤
              </span>
              <input
                v-model="extFilter"
                type="text"
                placeholder="留空=全部文件，如 png,jpg 或 png jpg"
                class="min-w-[240px] flex-1 rounded-lg border px-3 py-1.5 text-xs outline-none"
                :style="{
                  backgroundColor: 'var(--bg-base)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-primary)'
                }"
              />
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
            <NameFilterInput
              v-model="nameFilter"
              :matched="filteredFiles.length"
              :total="files.length"
            />
            <p
              v-if="scanError"
              class="flex items-center gap-1.5 text-xs"
              style="color: #ef4444"
            >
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
              共 {{ files.length }} 个文件，扫描耗时 {{ scanElapsed }}ms
            </p>
          </div>
        </div>

        <!-- ② 文件列表与预览 -->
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
                文件列表
              </span>
              <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
                已选 {{ selectedCount }} / 共 {{ files.length }}
                <template v-if="nameFilter.trim()">
                  （筛选命中 {{ filteredFiles.length }}）
                </template>
                ，其中 {{ changedCount }} 个会改名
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
            <UIcon name="i-heroicons-folder-open" size="40" class="opacity-30" />
            <p class="text-sm">
              {{ rootDir ? '该目录下没有匹配的文件' : '请先选择主目录' }}
            </p>
          </div>

          <div
            v-else-if="filteredFiles.length === 0"
            class="flex flex-col items-center justify-center gap-2.5 py-14"
            :style="{ color: 'var(--text-muted)' }"
          >
            <UIcon name="i-heroicons-funnel" size="40" class="opacity-30" />
            <p class="text-sm">
              没有文件名匹配「{{ nameFilter }}」的文件（共扫描到 {{ files.length }} 个）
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
              <span>还有 {{ outOfFilterSelectedCount }} 个被筛掉的文件处于勾选状态，执行时会一并处理</span>
              <button class="underline underline-offset-2" @click="selectOnlyFiltered">
                仅选筛选结果
              </button>
            </div>
            <div class="overflow-x-auto">
              <table class="w-full text-left text-xs">
                <thead>
                  <tr :style="{ color: 'var(--text-muted)' }">
                    <th class="w-9 py-2 text-center"></th>
                    <th class="py-2 font-medium">原文件名</th>
                    <th class="w-8 py-2 text-center"></th>
                    <th class="py-2 font-medium">新文件名</th>
                    <th class="w-32 py-2 font-medium">所在目录</th>
                    <th class="w-20 py-2 text-right font-medium">大小</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="f in visibleFiles"
                    :key="f.path"
                    class="cursor-pointer border-t"
                    :style="{
                      borderColor: 'var(--border)',
                      backgroundColor: selected.has(f.path) ? 'rgba(99,102,241,0.06)' : 'transparent'
                    }"
                    @click="toggle(f.path)"
                  >
                    <td class="py-1.5 text-center" @click.stop="toggle(f.path)">
                      <input
                        type="checkbox"
                        class="h-3.5 w-3.5 cursor-pointer align-middle"
                        :checked="selected.has(f.path)"
                      />
                    </td>
                    <td class="max-w-0 truncate py-1.5 pr-2" :style="{ color: 'var(--text-secondary)' }">
                      {{ f.name }}
                    </td>
                    <td class="py-1.5 text-center">
                      <UIcon
                        v-if="planMap.get(f.path) && planMap.get(f.path) !== f.name"
                        name="i-heroicons-arrow-right"
                        size="12"
                        style="color: #6366f1"
                      />
                    </td>
                    <td class="max-w-0 truncate py-1.5 pr-2">
                      <span
                        v-if="selected.has(f.path) && planMap.get(f.path)"
                        :style="{
                          color:
                            planMap.get(f.path) === f.name ? 'var(--text-muted)' : '#10b981'
                        }"
                      >
                        {{ planMap.get(f.path) }}
                      </span>
                      <span v-else :style="{ color: 'var(--text-muted)' }">—</span>
                    </td>
                    <td class="max-w-[160px] truncate py-1.5 pr-2" :style="{ color: 'var(--text-muted)' }">
                      {{ f.dirRelPath || '（根目录）' }}
                    </td>
                    <td class="py-1.5 text-right" :style="{ color: 'var(--text-muted)' }">
                      {{ formatSize(f.size) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <button
              v-if="visibleCount < filteredFiles.length"
              class="mt-3 w-full rounded-lg border py-2 text-xs transition-colors"
              :style="{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }"
              @click="visibleCount += 100"
            >
              加载更多（还有 {{ filteredFiles.length - visibleCount }} 个）
            </button>
          </div>
        </div>

        <!-- ③ 改名规则 -->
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
                改名规则
              </span>
            </div>
            <div class="flex gap-1.5">
              <button
                v-for="k in [
                  { v: 'affix', t: '前后缀' },
                  { v: 'template', t: '变量模板' },
                  { v: 'replace', t: '查找替换' }
                ]"
                :key="k.v"
                class="rounded-md px-2.5 py-1 text-[11px] transition-colors"
                :style="{
                  backgroundColor: ruleKind === k.v ? '#6366f1' : 'var(--bg-base)',
                  color: ruleKind === k.v ? '#fff' : 'var(--text-secondary)'
                }"
                @click="ruleKind = k.v as RenameRule['kind']"
              >
                {{ k.t }}
              </button>
            </div>
          </div>

          <div class="space-y-4 p-5">
            <!-- 前后缀 -->
            <div v-if="ruleKind === 'affix'" class="grid gap-3 sm:grid-cols-2">
              <div>
                <label class="mb-1.5 block text-xs" :style="{ color: 'var(--text-secondary)' }">
                  前缀（加在原文件名之前）
                </label>
                <input
                  v-model="affixRule.prefix"
                  type="text"
                  placeholder="如 2026_"
                  class="w-full rounded-lg border px-3 py-2 text-xs outline-none"
                  :style="{
                    backgroundColor: 'var(--bg-base)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-primary)'
                  }"
                />
              </div>
              <div>
                <label class="mb-1.5 block text-xs" :style="{ color: 'var(--text-secondary)' }">
                  后缀（加在原文件名之后、扩展名之前）
                </label>
                <input
                  v-model="affixRule.suffix"
                  type="text"
                  placeholder="如 _v2"
                  class="w-full rounded-lg border px-3 py-2 text-xs outline-none"
                  :style="{
                    backgroundColor: 'var(--bg-base)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-primary)'
                  }"
                />
              </div>
            </div>

            <!-- 变量模板 -->
            <div v-else-if="ruleKind === 'template'" class="space-y-3">
              <div>
                <label class="mb-1.5 block text-xs" :style="{ color: 'var(--text-secondary)' }">
                  文件名模板
                </label>
                <input
                  v-model="templateRule.template"
                  type="text"
                  class="w-full rounded-lg border px-3 py-2 font-mono text-xs outline-none"
                  :style="{
                    backgroundColor: 'var(--bg-base)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-primary)'
                  }"
                />
              </div>
              <label class="flex cursor-pointer items-center gap-2">
                <input
                  v-model="templateRule.keepExt"
                  type="checkbox"
                  class="h-3.5 w-3.5 cursor-pointer"
                />
                <span class="text-xs" :style="{ color: 'var(--text-primary)' }">
                  自动补回原扩展名
                </span>
              </label>
              <div
                class="rounded-lg border p-3"
                :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-base)' }"
              >
                <p class="mb-2 text-[11px]" :style="{ color: 'var(--text-muted)' }">
                  点击插入变量（时间类支持 {date:YYYYMMDD} 这类格式串）
                </p>
                <div class="space-y-2">
                  <div v-for="g in VAR_GROUPS" :key="g.title" class="flex flex-wrap items-center gap-1.5">
                    <span class="w-8 shrink-0 text-[11px]" :style="{ color: 'var(--text-muted)' }">
                      {{ g.title }}
                    </span>
                    <button
                      v-for="v in g.items"
                      :key="v.token"
                      class="rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors"
                      :style="{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }"
                      :title="v.desc"
                      @click="insertToken(v.token)"
                    >
                      {{ v.token }}
                    </button>
                  </div>
                </div>
                <p
                  v-if="ruleNeedsImageSize(rule)"
                  class="mt-2 text-[11px]"
                  style="color: #f59e0b"
                >
                  使用了图片宽高变量，扫描时会额外读取图片尺寸，大目录可能较慢
                </p>
              </div>
            </div>

            <!-- 查找替换 -->
            <div v-else class="space-y-3">
              <div class="grid gap-3 sm:grid-cols-2">
                <div>
                  <label class="mb-1.5 block text-xs" :style="{ color: 'var(--text-secondary)' }">
                    查找内容
                  </label>
                  <input
                    v-model="replaceRule.find"
                    type="text"
                    class="w-full rounded-lg border px-3 py-2 text-xs outline-none"
                    :style="{
                      backgroundColor: 'var(--bg-base)',
                      borderColor: 'var(--border)',
                      color: 'var(--text-primary)'
                    }"
                  />
                </div>
                <div>
                  <label class="mb-1.5 block text-xs" :style="{ color: 'var(--text-secondary)' }">
                    替换为
                  </label>
                  <input
                    v-model="replaceRule.replace"
                    type="text"
                    class="w-full rounded-lg border px-3 py-2 text-xs outline-none"
                    :style="{
                      backgroundColor: 'var(--bg-base)',
                      borderColor: 'var(--border)',
                      color: 'var(--text-primary)'
                    }"
                  />
                </div>
              </div>
              <div class="flex flex-wrap gap-4">
                <label class="flex cursor-pointer items-center gap-2">
                  <input
                    v-model="replaceRule.caseSensitive"
                    type="checkbox"
                    class="h-3.5 w-3.5 cursor-pointer"
                  />
                  <span class="text-xs" :style="{ color: 'var(--text-primary)' }">区分大小写</span>
                </label>
                <label class="flex cursor-pointer items-center gap-2">
                  <input
                    v-model="replaceRule.replaceAll"
                    type="checkbox"
                    class="h-3.5 w-3.5 cursor-pointer"
                  />
                  <span class="text-xs" :style="{ color: 'var(--text-primary)' }">替换全部匹配</span>
                </label>
                <label class="flex cursor-pointer items-center gap-2">
                  <input
                    v-model="replaceRule.includeExt"
                    type="checkbox"
                    class="h-3.5 w-3.5 cursor-pointer"
                  />
                  <span class="text-xs" :style="{ color: 'var(--text-primary)' }">
                    同时作用于扩展名
                  </span>
                </label>
              </div>
            </div>

            <!-- 序号起始 -->
            <div class="flex flex-wrap items-center gap-4">
              <div class="flex items-center gap-2">
                <span class="text-xs" :style="{ color: 'var(--text-secondary)' }">全局序号起始</span>
                <input
                  v-model.number="sequence.indexStart"
                  type="number"
                  class="w-20 rounded-lg border px-2 py-1 text-xs outline-none"
                  :style="{
                    backgroundColor: 'var(--bg-base)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-primary)'
                  }"
                />
              </div>
              <div class="flex items-center gap-2">
                <span class="text-xs" :style="{ color: 'var(--text-secondary)' }">目录内序号起始</span>
                <input
                  v-model.number="sequence.dirIndexStart"
                  type="number"
                  class="w-20 rounded-lg border px-2 py-1 text-xs outline-none"
                  :style="{
                    backgroundColor: 'var(--bg-base)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-primary)'
                  }"
                />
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
                :disabled="applying || selectedCount === 0"
                @click="applyRename"
              >
                {{ applying ? '处理中…' : `应用重命名（${selectedCount}）` }}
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
                @click="ipcClient.fileRename.openFolder(lastOutputRoot)"
              >
                打开输出目录
              </UButton>
              <UButton
                variant="ghost"
                icon="i-heroicons-document-text"
                title="打开主进程日志，排查执行卡住时用"
                @click="openLogFile"
              >
                查看日志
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

    <!-- Toast -->
    <div
      v-if="toast"
      class="fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-lg border px-4 py-2.5 text-[13px] shadow-xl"
      :style="{
        borderColor: resultType === 'error' ? '#ef4444' : '#10b981',
        backgroundColor: 'var(--bg-card)',
        color: resultType === 'error' ? '#ef4444' : '#10b981'
      }"
    >
      <UIcon
        :name="resultType === 'error' ? 'i-heroicons-x-circle' : 'i-heroicons-check-circle'"
        size="16"
      />
      {{ toast }}
    </div>
  </div>
</template>
