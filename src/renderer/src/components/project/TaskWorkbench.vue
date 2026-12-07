<script setup lang="ts">
/**
 * 任务工作项界面（两栏）：左工作项列表，右提示词记录。
 *
 * 参考 DevDesk `#task:1`：点击任务后进入。一级「任务」菜单的任务列表与
 * 项目详情「看板 / 任务」Tab 共用本组件（页面内下钻，不新增路由）。
 *
 * 「提示词记录」复用既有数据、零新表，对应参考页「仅保存首条与重要迭代」：
 *   - v1  = WorkItem.prompt（手写主提示词，唯一真源，可编辑 / 复制 / @ 提及 / 快捷短语）
 *   - v2+ = WorkItemChange 重要变更（值得长期保留的补充，不记录普通试错）
 * 时间线倒序：新增入口置顶、最新迭代在上、v1 初始化提示词沉底；迭代标题可留空。
 * 「记录下一版重要迭代」入口点击后就地向下展开输入表单（非弹窗），下方列表保持不动；编辑仍走弹窗。
 * 返回项目详情由顶栏可点击面包屑与头部项目名链接承担。
 *
 * 两种布局（顶部一键切换，偏好存 localStorage）：
 *   - 列表模式：左工作项列表 / 右提示词时间线，右上角编辑任务 + 任务状态快捷切换。
 *   - 聚焦编辑模式：左栏隐藏；头部只留当前工作项下拉（状态 / 记录提示词按钮取消）；主区域拆成
 *     「提示词编辑器」与「提示词历史」两个可折叠区块，默认只展开编辑器；v1 初始提示词收回历史区，
 *     编辑器内「可选信息」（标题 / 分类 / 排序）默认收起。
 *
 * 工作项卡片右上角状态标签即下拉触发器（切换即保存），已完成卡片灰度弱化；
 * 提示词操作栏一律「复制内容」在前，删除走强调不可恢复的二次确认。
 *
 * 两个提示词编辑器统一支持 Ctrl/⌘ + 滚轮缩放字号（localStorage 记忆）、Markdown 编辑/预览
 * 切换（零依赖安全渲染，落库内容仍是纯文本）。v1 主提示词防抖自动写库、迭代表单草稿按工作项
 * 存 localStorage，切换工作项 / 页面均不丢失。
 */
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useProjectStore } from '../../stores/projectStore'
import { useToast } from '../../composables/useToast'
import ProjectModal from './ProjectModal.vue'
import ProjectConfirmDialog from './ProjectConfirmDialog.vue'
import QuickPhraseBridge from './QuickPhraseBridge.vue'
import PromptMention from './PromptMention.vue'
import {
  WORK_STATUS_OPTIONS,
  PRIORITY_OPTIONS,
  CHANGE_TYPE_OPTIONS,
  tsToDateInput,
  dateInputToTs,
  formatDate,
  formatDateTime
} from './form-utils'
import {
  WORK_STATUS_LABELS,
  PRIORITY_LABELS,
  CHANGE_TYPE_LABELS
} from '../../../../shared/types/project'
import type {
  ProjectTask,
  WorkItem,
  WorkItemChange,
  ProjectTaskDraft,
  WorkItemDraft,
  WorkItemChangeDraft,
  WorkStatus,
  Priority,
  ChangeType
} from '../../../../shared/types/project'

const emit = defineEmits<{ back: [] }>()
/** 单个任务的详情界面；所属项目、@ 候选范围都由 task.projectId 派生，无需额外 props */
const props = defineProps<{ taskId: string }>()

const store = useProjectStore()
const { notify } = useToast()
const router = useRouter()

/** 点击项目名 → 返回该项目详情界面（未绑定项目时无跳转入口） */
function openProject(): void {
  const pid = task.value?.projectId
  if (!pid) return
  void router.push({ name: 'project', query: { view: 'active', tab: 'projects', project: pid } })
}

const task = computed<ProjectTask | null>(
  () => store.tasks.value.find((t) => t.id === props.taskId) ?? null
)
const project = computed(() => {
  const pid = task.value?.projectId
  return pid ? store.projects.value.find((p) => p.id === pid) ?? null : null
})
const unbound = computed(() => !task.value?.projectId)
const scopeLabel = computed(() =>
  unbound.value ? '未绑定项目' : `所属项目：${project.value?.name ?? '未知项目'}`
)
const workItems = computed<WorkItem[]>(() =>
  store.workItems.value.filter((w) => w.taskId === props.taskId)
)
/** @ 候选：绑定项目取该项目资料；未绑定取公共资料 */
const mentionAssets = computed(() =>
  unbound.value
    ? store.publicAssets.value
    : store.assets.value.filter((a) => a.projectId === task.value?.projectId)
)

// ——— 布局模式：列表（两栏） / 聚焦编辑（编辑器 + 历史两个可折叠区） ———

type LayoutMode = 'list' | 'focus'
const LAYOUT_PREF_KEY = 'xxdl-tools:task-workbench-layout'
interface LayoutPref {
  mode: LayoutMode
  /** 聚焦模式「提示词编辑器」区是否展开，默认展开 */
  editorOpen: boolean
  /** 聚焦模式「提示词历史」区是否展开（含 v1 初始提示词），默认收起 */
  historyOpen: boolean
  /** 聚焦模式编辑器内「可选信息」是否展开，默认收起 */
  metaOpen: boolean
}
function readLayoutPref(): LayoutPref {
  try {
    const raw = window.localStorage.getItem(LAYOUT_PREF_KEY)
    if (raw) {
      const p = JSON.parse(raw) as Partial<LayoutPref>
      // 兼容旧数据：新增字段缺省时编辑器默认展开、可选信息默认收起
      return {
        mode: p.mode === 'focus' ? 'focus' : 'list',
        editorOpen: p.editorOpen !== false,
        historyOpen: p.historyOpen === true,
        metaOpen: p.metaOpen === true
      }
    }
  } catch {
    // 存储不可用或内容损坏时回退默认，不影响界面
  }
  return { mode: 'list', editorOpen: true, historyOpen: false, metaOpen: false }
}
/** 纯 UI 偏好存 localStorage，不写 app_settings、不动 DB 契约 */
function persistLayoutPref(): void {
  try {
    window.localStorage.setItem(
      LAYOUT_PREF_KEY,
      JSON.stringify({
        mode: layoutMode.value,
        editorOpen: editorOpen.value,
        historyOpen: historyOpen.value,
        metaOpen: metaOpen.value
      })
    )
  } catch {
    // 忽略写入失败
  }
}
const initialLayout = readLayoutPref()
const layoutMode = ref<LayoutMode>(initialLayout.mode)
/** 聚焦模式「提示词编辑器」区：默认展开、占满主区域 */
const editorOpen = ref(initialLayout.editorOpen)
/** 聚焦模式「提示词历史」区（v2+ 迭代 + v1 初始提示词）：默认收起 */
const historyOpen = ref(initialLayout.historyOpen)
/** 编辑器内「可选信息」（标题 / 分类 / 排序）：默认收起，只突出内容输入框 */
const metaOpen = ref(initialLayout.metaOpen)
const isFocus = computed(() => layoutMode.value === 'focus')
function setMode(mode: LayoutMode): void {
  if (layoutMode.value === mode) return
  layoutMode.value = mode
  persistLayoutPref()
}
function toggleEditor(): void {
  editorOpen.value = !editorOpen.value
  persistLayoutPref()
}
function toggleHistory(): void {
  historyOpen.value = !historyOpen.value
  persistLayoutPref()
}
function toggleMeta(): void {
  metaOpen.value = !metaOpen.value
  persistLayoutPref()
}

// ——— 提示词编辑器：字号缩放（Ctrl / ⌘ + 滚轮）与偏好记忆 ———

const EDITOR_FONT_KEY = 'xxdl-tools:prompt-editor-font'
const EDITOR_FONT_DEFAULT = 13
const EDITOR_FONT_MIN = 10
const EDITOR_FONT_MAX = 28
function readEditorFont(): number {
  try {
    const raw = window.localStorage.getItem(EDITOR_FONT_KEY)
    const n = raw ? Number(raw) : NaN
    if (Number.isFinite(n)) {
      return Math.min(EDITOR_FONT_MAX, Math.max(EDITOR_FONT_MIN, Math.round(n)))
    }
  } catch {
    // 存储不可用或内容损坏时回退默认字号
  }
  return EDITOR_FONT_DEFAULT
}
/** 纯 UI 偏好：只写 localStorage，不进 app_settings、不动 DB 契约 */
const editorFontSize = ref(readEditorFont())
function persistEditorFont(): void {
  try {
    window.localStorage.setItem(EDITOR_FONT_KEY, String(editorFontSize.value))
  } catch {
    // 忽略写入失败
  }
}
function stepFontSize(delta: number): void {
  const next = Math.min(EDITOR_FONT_MAX, Math.max(EDITOR_FONT_MIN, editorFontSize.value + delta))
  if (next === editorFontSize.value) return
  editorFontSize.value = next
  persistEditorFont()
}
function resetFontSize(): void {
  editorFontSize.value = EDITOR_FONT_DEFAULT
  persistEditorFont()
}
/** 仅 Ctrl / ⌘ + 滚轮缩放字号；阻止 Chromium 默认的页面缩放 */
function onEditorWheel(e: WheelEvent): void {
  if (!e.ctrlKey && !e.metaKey) return
  e.preventDefault()
  stepFontSize(e.deltaY < 0 ? 1 : -1)
}

// ——— 提示词编辑器：零依赖 Markdown 预览 ———
/** 先整体转义再逐块套标签，杜绝 XSS；不引第三方库，存储内容仍是纯文本（即 Markdown 源文） */
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
function inlineMd(escaped: string): string {
  let s = escaped.replace(/`([^`]+)`/g, (_m, c: string) => `<code class="tk-md-code">${c}</code>`)
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
  // 链接只允许 http/https，其余（含 javascript:）原样降级为文本
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label: string, url: string) => {
    const decoded = url.replace(/&amp;/g, '&')
    return /^https?:\/\//i.test(decoded)
      ? `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`
      : m
  })
  return s
}
function renderMarkdown(src: string): string {
  const lines = escapeHtml(src).split(/\r?\n/)
  const out: string[] = []
  let inCode = false
  let codeBuf: string[] = []
  let listType: 'ul' | 'ol' | '' = ''
  const closeList = (): void => {
    if (listType) {
      out.push(`</${listType}>`)
      listType = ''
    }
  }
  const flushCode = (): void => {
    if (codeBuf.length) out.push(`<pre class="tk-md-pre"><code>${codeBuf.join('\n')}</code></pre>`)
    codeBuf = []
  }
  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      closeList()
      if (inCode) {
        flushCode()
        inCode = false
      } else inCode = true
      continue
    }
    if (inCode) {
      codeBuf.push(line)
      continue
    }
    const heading = line.match(/^(#{1,6})\s+(.*)$/)
    if (heading) {
      closeList()
      out.push(`<h${heading[1].length} class="tk-md-h">${inlineMd(heading[2])}</h${heading[1].length}>`)
      continue
    }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      closeList()
      out.push('<hr class="tk-md-hr" />')
      continue
    }
    // > 已被 escapeHtml 转成 &gt;
    const quote = line.match(/^&gt;\s?(.*)$/)
    if (quote) {
      closeList()
      out.push(`<blockquote class="tk-md-quote">${inlineMd(quote[1])}</blockquote>`)
      continue
    }
    const ul = line.match(/^\s*[-*+]\s+(.*)$/)
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/)
    if (ul || ol) {
      const type = ul ? 'ul' : 'ol'
      if (listType !== type) {
        closeList()
        out.push(`<${type} class="tk-md-list">`)
        listType = type
      }
      out.push(`<li>${inlineMd(ul ? ul[1] : (ol as RegExpMatchArray)[1])}</li>`)
      continue
    }
    closeList()
    out.push(line.trim() ? `<p class="tk-md-p">${inlineMd(line)}</p>` : '<div class="tk-md-gap"></div>')
  }
  closeList()
  if (inCode) flushCode() // 围栏未闭合时也把已输入内容渲染出来
  return out.join('')
}
/** 两个编辑器各自的「编辑 / 预览」视图状态（临时视图，不持久化） */
const inlinePreview = ref(false)
const v1Preview = ref(false)

/** 聚焦模式头部的工作项下拉：与左栏点卡片走同一选中入口 */
function onFocusItemChange(e: Event): void {
  const id = (e.target as HTMLSelectElement).value
  if (id) void store.selectWorkItem(id)
}
/** 下拉按推进顺序列全部工作项（聚焦模式没有左栏搜索框） */
const focusItemOptions = computed(() =>
  [...workItems.value]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt)
    .map((w) => ({ value: w.id, label: w.title }))
)

function recordCountOf(w: WorkItem): number {
  return (w.prompt.trim() ? 1 : 0) + (store.changeCounts.value[w.id] ?? 0)
}
const taskStats = computed(() => ({
  itemCount: workItems.value.length,
  recordCount: workItems.value.reduce((n, w) => n + recordCountOf(w), 0)
}))

// ——— 任务状态快捷切换（右上角，取代原来两个新建按钮） ———

const statusSaving = ref(false)
function onTaskStatusChange(e: Event): void {
  const el = e.target as HTMLSelectElement
  void changeTaskStatus(el.value as WorkStatus, el)
}
async function changeTaskStatus(next: WorkStatus, el?: HTMLSelectElement): Promise<void> {
  const t = task.value
  if (!t || next === t.status || statusSaving.value) return
  statusSaving.value = true
  try {
    const draft: ProjectTaskDraft = {
      projectId: t.projectId,
      title: t.title,
      description: t.description,
      status: next,
      priority: t.priority,
      progress: t.progress,
      startAt: t.startAt,
      endAt: t.endAt,
      actualStartAt: t.actualStartAt,
      actualEndAt: t.actualEndAt,
      sortOrder: t.sortOrder
    }
    const res = await store.updateTask(t.id, draft)
    if (!res.ok && el) el.value = t.status
    notify(
      res.ok ? `任务状态已切换为「${WORK_STATUS_LABELS[next]}」` : res.error ?? '操作失败',
      res.ok ? 'success' : 'error'
    )
  } finally {
    statusSaving.value = false
  }
}

// ——— 左栏工作项：搜索 + 排序 + 键盘 ↑↓ ———

type ItemSort = 'sort' | 'created' | 'updated' | 'status'
const ITEM_SORT_OPTIONS: { value: ItemSort; label: string }[] = [
  { value: 'sort', label: '按推进顺序' },
  { value: 'created', label: '按创建时间' },
  { value: 'updated', label: '按更新时间' },
  { value: 'status', label: '按状态' }
]
const STATUS_ORDER: Record<WorkStatus, number> = {
  pending: 0,
  in_progress: 1,
  completed: 2,
  cancelled: 3
}
const itemSearch = ref('')
const itemSort = ref<ItemSort>('sort')
const filteredWorkItems = computed(() => {
  const kw = itemSearch.value.trim().toLowerCase()
  const arr = workItems.value.filter(
    (w) => !kw || w.title.toLowerCase().includes(kw) || (w.description ?? '').toLowerCase().includes(kw)
  )
  if (itemSort.value === 'created') arr.sort((a, b) => b.createdAt - a.createdAt)
  else if (itemSort.value === 'updated') arr.sort((a, b) => b.updatedAt - a.updatedAt)
  else if (itemSort.value === 'status')
    arr.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.sortOrder - b.sortOrder)
  else arr.sort((a, b) => a.sortOrder - b.sortOrder || b.updatedAt - a.updatedAt)
  return arr
})
const itemListRef = ref<HTMLDivElement | null>(null)
function onItemListKeydown(e: KeyboardEvent): void {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  e.preventDefault()
  const list = filteredWorkItems.value
  if (!list.length) return
  const idx = list.findIndex((w) => w.id === selected.value?.id)
  const delta = e.key === 'ArrowDown' ? 1 : -1
  const next = idx === -1 ? (delta === 1 ? 0 : list.length - 1) : Math.min(list.length - 1, Math.max(0, idx + delta))
  const target = list[next]
  if (!target || target.id === selected.value?.id) return
  void store.selectWorkItem(target.id)
  void nextTick(() => {
    itemListRef.value
      ?.querySelector<HTMLElement>(`[data-wid="${target.id}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  })
}

// ——— 卡片右上角：状态标签本身就是下拉触发器 ———

/** 仅用于防止同一卡片并发保存，无需响应式 */
const wiStatusSaving = new Set<string>()
function onWorkItemStatusChange(w: WorkItem, e: Event): void {
  const el = e.target as HTMLSelectElement
  void changeWorkItemStatus(w, el.value as WorkStatus, el)
}
async function changeWorkItemStatus(
  w: WorkItem,
  next: WorkStatus,
  el?: HTMLSelectElement
): Promise<void> {
  if (next === w.status || wiStatusSaving.has(w.id)) return
  wiStatusSaving.add(w.id)
  try {
    const res = await store.updateWorkItem(w.id, { status: next })
    if (!res.ok && el) el.value = w.status
    notify(
      res.ok ? `工作项状态已切换为「${WORK_STATUS_LABELS[next]}」` : res.error ?? '操作失败',
      res.ok ? 'success' : 'error'
    )
  } finally {
    wiStatusSaving.delete(w.id)
  }
}

/** 选中的工作项必须属于当前任务，避免跨页面串项 */
const selected = computed<WorkItem | null>(() => {
  const w = store.currentWorkItem.value
  return w && w.taskId === props.taskId ? w : null
})
watch(
  () => [props.taskId, workItems.value.map((w) => w.id).join(',')].join('|'),
  () => {
    if (!selected.value && filteredWorkItems.value.length) {
      void store.selectWorkItem(filteredWorkItems.value[0].id)
    }
  },
  { immediate: true }
)

// ——— v1：主提示词编辑（防抖自动保存，切换工作项 / 页面不丢失） ———

const promptText = ref('')
const promptDirty = ref(false)
const promptSaving = ref(false)
const v1PreviewHtml = computed(() => renderMarkdown(promptText.value))
let promptSaveTimer: ReturnType<typeof setTimeout> | null = null
/** 待落库的修改：自带工作项 id，避免切换后把文本写到别的工作项上 */
let pendingPrompt: { id: string; text: string } | null = null
/** 切换工作项时由 watch 直接赋值 promptText，不应当作用户输入触发自动保存 */
let suppressPromptWatch = false

async function persistPrompt(id: string, text: string): Promise<void> {
  if (promptSaving.value) {
    // 已有写库在跑：最新内容暂存 pending，等它结束后补写，避免丢掉最后一次修改
    pendingPrompt = { id, text }
    return
  }
  promptSaving.value = true
  try {
    const res = await store.updateWorkItem(id, { prompt: text })
    if (res.ok) {
      // 只清「仍停留在该工作项且没有更新待写」的脏标记，避免覆盖切换后的状态
      if (selected.value?.id === id && !pendingPrompt) promptDirty.value = false
    } else notify(res.error ?? '自动保存失败', 'error')
  } finally {
    promptSaving.value = false
    if (pendingPrompt) flushPromptSave()
  }
}
function flushPromptSave(): void {
  if (promptSaveTimer) {
    clearTimeout(promptSaveTimer)
    promptSaveTimer = null
  }
  if (pendingPrompt) {
    const p = pendingPrompt
    pendingPrompt = null
    void persistPrompt(p.id, p.text)
  }
}
function schedulePromptSave(): void {
  const id = selected.value?.id
  if (!id) return
  pendingPrompt = { id, text: promptText.value }
  if (promptSaveTimer) clearTimeout(promptSaveTimer)
  promptSaveTimer = setTimeout(() => {
    promptSaveTimer = null
    if (!pendingPrompt) return
    const p = pendingPrompt
    pendingPrompt = null
    void persistPrompt(p.id, p.text)
  }, 800)
}
watch(
  () => selected.value?.id,
  () => {
    // 先把上一个工作项尚未落库的修改写入，再加载新工作项，避免串项 / 丢失
    flushPromptSave()
    suppressPromptWatch = true
    promptText.value = selected.value?.prompt ?? ''
    promptDirty.value = false
    void nextTick(() => {
      suppressPromptWatch = false
    })
  },
  { immediate: true }
)
watch(promptText, () => {
  if (suppressPromptWatch) return
  promptDirty.value = true
  schedulePromptSave()
})
/** 手动「保存」= 立即落库（自动保存已兜底，这里给一次明确反馈） */
async function savePrompt(): Promise<void> {
  const id = selected.value?.id
  if (!id) return
  if (promptSaveTimer) {
    clearTimeout(promptSaveTimer)
    promptSaveTimer = null
  }
  pendingPrompt = null
  await persistPrompt(id, promptText.value)
  notify('主提示词已保存')
}
async function copyPrompt(): Promise<void> {
  if (!selected.value) return
  // 复制当前所见原文（即 Markdown 源文），不受自动保存时序影响
  try {
    await navigator.clipboard.writeText(promptText.value)
    notify('主提示词已复制到剪贴板')
  } catch {
    notify('复制失败', 'error')
  }
}
async function copyText(text: string): Promise<void> {
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    notify('已复制到剪贴板')
  } catch {
    notify('复制失败', 'error')
  }
}

// ——— 快捷短语 + @ 资料库提及 ———

const promptRef = ref<HTMLTextAreaElement | null>(null)
const bridgeOpen = ref(false)
const bridgeMode = ref<'insert' | 'save'>('insert')
const selectedText = ref('')
function openBridge(mode: 'insert' | 'save'): void {
  const el = promptRef.value
  selectedText.value =
    el && el.selectionStart !== el.selectionEnd
      ? el.value.slice(el.selectionStart, el.selectionEnd)
      : promptText.value
  bridgeMode.value = mode
  bridgeOpen.value = true
}
function insertPhrase(text: string): void {
  const el = promptRef.value
  if (!el) {
    promptText.value += text
    return
  }
  const start = el.selectionStart ?? promptText.value.length
  const end = el.selectionEnd ?? start
  promptText.value = promptText.value.slice(0, start) + text + promptText.value.slice(end)
  nextTick(() => {
    el.focus()
    const caret = start + text.length
    el.setSelectionRange(caret, caret)
  })
}
interface PromptReplacement {
  start: number
  end: number
  text: string
  caret?: number
  focus?: boolean
}
function applyPromptReplacement(payload: PromptReplacement): void {
  const len = promptText.value.length
  const start = Math.max(0, Math.min(len, payload.start))
  const end = Math.max(start, Math.min(len, payload.end))
  promptText.value = promptText.value.slice(0, start) + payload.text + promptText.value.slice(end)
  const caret = Math.max(0, Math.min(promptText.value.length, payload.caret ?? start + payload.text.length))
  nextTick(() => {
    const el = promptRef.value
    if (!el) return
    el.setSelectionRange(caret, caret)
    if (payload.focus) el.focus()
  })
}

// ——— 工作项表单 ———

const itemOpen = ref(false)
const itemEditing = ref<WorkItem | null>(null)
const itemSaving = ref(false)
interface ItemForm {
  title: string
  description: string
  status: WorkStatus
  priority: Priority
  sortOrder: number
}
function blankItem(): ItemForm {
  return { title: '', description: '', status: 'pending', priority: 2, sortOrder: workItems.value.length }
}
const itemForm = reactive<ItemForm>(blankItem())
function startCreateItem(): void {
  itemEditing.value = null
  Object.assign(itemForm, blankItem())
  itemOpen.value = true
}
function startEditItem(w: WorkItem): void {
  itemEditing.value = w
  Object.assign(itemForm, {
    title: w.title,
    description: w.description,
    status: w.status,
    priority: w.priority,
    sortOrder: w.sortOrder
  })
  itemOpen.value = true
}
async function submitItem(): Promise<void> {
  if (!itemForm.title.trim() || !task.value || itemSaving.value) return
  itemSaving.value = true
  try {
    const draft: WorkItemDraft = {
      projectId: task.value.projectId,
      taskId: props.taskId,
      title: itemForm.title.trim(),
      description: itemForm.description,
      prompt: itemEditing.value?.prompt ?? '',
      status: itemForm.status,
      priority: itemForm.priority,
      progress: itemEditing.value?.progress ?? 0,
      startAt: itemEditing.value?.startAt ?? null,
      endAt: itemEditing.value?.endAt ?? null,
      actualStartAt: itemEditing.value?.actualStartAt ?? null,
      actualEndAt: itemEditing.value?.actualEndAt ?? null,
      sortOrder: Number(itemForm.sortOrder) || 0
    }
    const res = itemEditing.value
      ? await store.updateWorkItem(itemEditing.value.id, draft)
      : await store.createWorkItem(draft)
    if (res.ok) {
      notify(itemEditing.value ? '工作项已更新' : '工作项已创建')
      itemOpen.value = false
      if (!itemEditing.value) {
        const created = store.workItems.value.find((w) => w.taskId === props.taskId && w.title === draft.title)
        if (created) await store.selectWorkItem(created.id)
      }
    } else notify(res.error ?? '保存失败', 'error')
  } finally {
    itemSaving.value = false
  }
}

// ——— 任务表单（编辑任务） ———

const taskOpen = ref(false)
const taskSaving = ref(false)
const taskForm = reactive({
  title: '',
  description: '',
  status: 'pending' as WorkStatus,
  priority: 2 as Priority,
  endAt: ''
})
function startEditTask(): void {
  if (!task.value) return
  Object.assign(taskForm, {
    title: task.value.title,
    description: task.value.description,
    status: task.value.status,
    priority: task.value.priority,
    endAt: tsToDateInput(task.value.endAt)
  })
  taskOpen.value = true
}
async function submitTask(): Promise<void> {
  if (!taskForm.title.trim() || !task.value || taskSaving.value) return
  taskSaving.value = true
  try {
    const draft: ProjectTaskDraft = {
      projectId: task.value.projectId,
      title: taskForm.title.trim(),
      description: taskForm.description,
      status: taskForm.status,
      priority: taskForm.priority,
      progress: task.value.progress,
      startAt: task.value.startAt,
      endAt: dateInputToTs(taskForm.endAt),
      actualStartAt: task.value.actualStartAt,
      actualEndAt: task.value.actualEndAt,
      sortOrder: task.value.sortOrder
    }
    const res = await store.updateTask(task.value.id, draft)
    if (res.ok) {
      notify('任务已更新')
      taskOpen.value = false
    } else notify(res.error ?? '保存失败', 'error')
  } finally {
    taskSaving.value = false
  }
}

// ——— v2+ 重要迭代（变更） ———

/**
 * 时间线倒序：最新迭代在最上，v1 初始化提示词固定在最下面。
 * store.changes 已按 sort_order / id 正序返回，版本号按正序索引 +2 计算后再反转，
 * 保证最新一条仍显示最大的版本号。
 */
const orderedChanges = computed(() =>
  store.changes.value.map((c, i) => ({ change: c, version: i + 2 })).reverse()
)

/**
 * 记录迭代表单（两布局共用一份 DOM）：列表模式由时间线顶部 dashed 入口就地展开；
 * 聚焦模式编辑器常驻，不再需要入口按钮，记录成功后清空输入以便连续撰写。
 * 编辑仍走 ProjectModal。
 */
const createFormOpen = ref(false)
const createContentRef = ref<HTMLTextAreaElement | null>(null)
const changeOpen = ref(false)
const changeEditing = ref<WorkItemChange | null>(null)
const changeSaving = ref(false)
const changeForm = reactive<{ title: string; content: string; type: ChangeType; sortOrder: number }>({
  title: '',
  content: '',
  type: 'other',
  sortOrder: 0
})
const inlinePreviewHtml = computed(() => renderMarkdown(changeForm.content))

// ——— 迭代编辑器草稿：按工作项隔离存 localStorage，切换工作项 / 页面不丢失 ———

const DRAFT_KEY_PREFIX = 'xxdl-tools:prompt-draft:'
interface ChangeDraft {
  title: string
  content: string
  type: ChangeType
  sortOrder: number
}
function draftKey(id: string): string {
  return DRAFT_KEY_PREFIX + id
}
function readDraft(id: string): ChangeDraft | null {
  try {
    const raw = window.localStorage.getItem(draftKey(id))
    if (!raw) return null
    const p = JSON.parse(raw) as Partial<ChangeDraft>
    if (typeof p.title !== 'string' && typeof p.content !== 'string') return null
    return {
      title: typeof p.title === 'string' ? p.title : '',
      content: typeof p.content === 'string' ? p.content : '',
      type: (p.type ?? 'other') as ChangeType,
      sortOrder: Number(p.sortOrder) || 0
    }
  } catch {
    return null
  }
}
function writeDraft(id: string, data: ChangeDraft): void {
  try {
    window.localStorage.setItem(draftKey(id), JSON.stringify(data))
  } catch {
    // 忽略写入失败
  }
}
function clearDraft(id: string): void {
  try {
    window.localStorage.removeItem(draftKey(id))
  } catch {
    // 忽略
  }
}
let draftTimer: ReturnType<typeof setTimeout> | null = null
let pendingDraft: { id: string; data: ChangeDraft } | null = null
function snapshotDraft(): ChangeDraft {
  return {
    title: changeForm.title,
    content: changeForm.content,
    type: changeForm.type,
    sortOrder: changeForm.sortOrder
  }
}
function flushDraftSave(): void {
  if (draftTimer) {
    clearTimeout(draftTimer)
    draftTimer = null
  }
  if (pendingDraft) {
    writeDraft(pendingDraft.id, pendingDraft.data)
    pendingDraft = null
  }
}
function scheduleDraftSave(): void {
  const id = selected.value?.id
  // 编辑弹窗复用 changeForm，不要把它写进「新建草稿」
  if (!id || changeEditing.value) return
  const data = snapshotDraft()
  if (!data.title && !data.content) {
    // 空草稿不落盘，避免出现无意义的空记录
    if (draftTimer) {
      clearTimeout(draftTimer)
      draftTimer = null
    }
    pendingDraft = null
    clearDraft(id)
    return
  }
  pendingDraft = { id, data }
  if (draftTimer) clearTimeout(draftTimer)
  draftTimer = setTimeout(flushDraftSave, 400)
}
function restoreDraft(id: string): void {
  const d = readDraft(id)
  if (d) Object.assign(changeForm, d)
  else
    Object.assign(changeForm, {
      title: '',
      content: '',
      type: 'other',
      sortOrder: store.changes.value.length
    })
}
watch(
  () => [changeForm.title, changeForm.content, changeForm.type, changeForm.sortOrder],
  () => scheduleDraftSave()
)
/** 清空记录表单并移除当前工作项的草稿（记录成功 / 手动「清空」） */
function resetChangeForm(): void {
  if (draftTimer) {
    clearTimeout(draftTimer)
    draftTimer = null
  }
  pendingDraft = null
  const id = selected.value?.id
  if (id) clearDraft(id)
  Object.assign(changeForm, {
    title: '',
    content: '',
    type: 'other',
    sortOrder: store.changes.value.length
  })
}
function startCreateChange(): void {
  if (!selected.value) {
    notify('请先选中左侧工作项', 'info')
    return
  }
  // 再次点击同一个入口即收起表单（仅列表模式使用）
  if (createFormOpen.value) {
    createFormOpen.value = false
    return
  }
  changeEditing.value = null
  changeOpen.value = false
  restoreDraft(selected.value.id) // 有草稿则恢复，无草稿则清空
  createFormOpen.value = true
  void nextTick(() => createContentRef.value?.focus())
}
function startEditChange(c: WorkItemChange): void {
  createFormOpen.value = false
  changeEditing.value = c
  Object.assign(changeForm, {
    title: c.title,
    content: c.content,
    type: c.type,
    sortOrder: c.sortOrder
  })
  changeOpen.value = true
}
/** 关闭编辑弹窗：丢弃弹窗内复用 changeForm 的临时改动，恢复该工作项的独立草稿 */
function onChangeModalClose(): void {
  changeOpen.value = false
  changeEditing.value = null
  if (selected.value) restoreDraft(selected.value.id)
}
/** 切换工作项：先把旧工作项草稿落盘，再恢复新工作项草稿，两个编辑器都不丢内容 */
watch(
  () => selected.value?.id,
  (id) => {
    createFormOpen.value = false
    changeOpen.value = false
    changeEditing.value = null
    flushDraftSave() // pendingDraft 自带旧工作项 id，不会串项
    if (id) restoreDraft(id)
    inlinePreview.value = false
    v1Preview.value = false
  },
  { immediate: true }
)
async function submitChange(): Promise<void> {
  // 标题可留空：只记录内容也是一条有效的重要迭代
  if (!selected.value || changeSaving.value) return
  changeSaving.value = true
  try {
    const draft: WorkItemChangeDraft = {
      title: changeForm.title.trim(),
      content: changeForm.content,
      type: changeForm.type,
      sortOrder: Number(changeForm.sortOrder) || 0
    }
    const res = changeEditing.value
      ? await store.updateChange(changeEditing.value.id, draft)
      : await store.createChange(selected.value.id, draft)
    if (res.ok) {
      notify(changeEditing.value ? '迭代已更新' : '已记录重要迭代')
      if (changeEditing.value) {
        changeOpen.value = false
        changeEditing.value = null
      } else {
        // 记录成功：清掉该工作项草稿；列表模式收起表单，聚焦模式清空输入继续写下一条
        resetChangeForm()
        if (!isFocus.value) createFormOpen.value = false
      }
    } else notify(res.error ?? '保存失败', 'error')
  } finally {
    changeSaving.value = false
  }
}
const pendingRemove = ref<WorkItemChange | null>(null)
const removing = ref(false)
async function confirmRemoveChange(): Promise<void> {
  const c = pendingRemove.value
  if (!c || removing.value) return
  removing.value = true
  try {
    const res = await store.deleteChange(c.id)
    if (res.ok) {
      notify('迭代已删除')
      pendingRemove.value = null
    } else notify(res.error ?? '删除失败', 'error')
  } finally {
    removing.value = false
  }
}

// ——— 删除工作项 ———

const pendingItem = ref<WorkItem | null>(null)
const removingItem = ref(false)
async function confirmRemoveItem(): Promise<void> {
  const w = pendingItem.value
  if (!w || removingItem.value) return
  removingItem.value = true
  try {
    const res = await store.setWorkItemFlags(w.id, { deleted: true })
    if (res.ok) {
      notify('工作项已移入回收站')
      pendingItem.value = null
      if (selected.value?.id === w.id) await store.selectWorkItem(null)
    } else notify(res.error ?? '操作失败', 'error')
  } finally {
    removingItem.value = false
  }
}

/** 离开页面（路由切换 / 组件卸载）前把未落库的正文与草稿各刷一次，避免丢失 */
onBeforeUnmount(() => {
  flushPromptSave()
  flushDraftSave()
})
</script>

<template>
  <div v-if="!task" class="tk-empty" style="padding-top: 80px">
    任务不存在或已被移出当前视图。
    <div style="margin-top: 12px"><button class="tk-btn sm" @click="emit('back')">返回上一页</button></div>
  </div>

  <div v-else class="tk-detail">
    <!-- 任务信息头：返回改由顶栏面包屑 / 可点击项目名承担 -->
    <div class="tk-head">
      <div class="tk-head-icon">{{ task.title.slice(0, 2) }}</div>
      <div class="tk-head-main">
        <div class="tk-head-title-row">
          <h2>{{ task.title }}</h2>
          <span class="tk-badge" :class="'tk-s-' + task.status">{{ WORK_STATUS_LABELS[task.status] }}</span>
        </div>
        <div class="tk-head-meta">
          <button v-if="!unbound" class="tk-project-link" title="返回项目详情" @click="openProject">
            <UIcon name="i-heroicons-folder" :size="13" />{{ project?.name ?? '未知项目' }}
          </button>
          <span v-else><UIcon name="i-heroicons-folder" :size="13" />未绑定项目</span>
          <span><UIcon name="i-heroicons-flag" :size="13" />优先级 {{ PRIORITY_LABELS[task.priority] }}</span>
          <span><UIcon name="i-heroicons-clock" :size="13" />截止 {{ formatDate(task.endAt) }}</span>
          <span><UIcon name="i-heroicons-document-text" :size="13" />{{ taskStats.itemCount }} 工作项 · {{ taskStats.recordCount }} 提示词记录</span>
          <span v-if="task.description" class="tk-head-desc">{{ task.description }}</span>
        </div>
      </div>
      <div class="tk-head-actions">
        <!-- 布局模式切换：一键在「列表」与「聚焦编辑」间切换 -->
        <div class="tk-mode-switch" role="group" aria-label="布局模式">
          <button
            :class="{ active: !isFocus }"
            title="左工作项列表 + 右提示词记录，适合切换与对比"
            @click="setMode('list')"
          >
            <UIcon name="i-heroicons-squares-2x2" :size="14" />列表模式
          </button>
          <button
            :class="{ active: isFocus }"
            title="提示词编辑器占满主区域，适合专注撰写"
            @click="setMode('focus')"
          >
            <UIcon name="i-heroicons-pencil-square" :size="14" />聚焦编辑
          </button>
        </div>

        <!-- 列表模式：编辑任务 + 任务状态快捷切换（保持原样） -->
        <template v-if="!isFocus">
          <button class="tk-btn" @click="startEditTask">编辑任务</button>
          <div class="tk-status-switch">
            <label>状态</label>
            <select class="tk-select" :value="task.status" :disabled="statusSaving" @change="onTaskStatusChange">
              <option v-for="o in WORK_STATUS_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
          </div>
        </template>

        <!-- 聚焦模式：只保留当前工作项下拉（状态 / 记录提示词按钮已取消，编辑器常驻） -->
        <template v-else>
          <div class="tk-focus-item">
            <label>当前工作项</label>
            <select
              class="tk-select"
              :value="selected?.id ?? ''"
              :disabled="!focusItemOptions.length"
              @change="onFocusItemChange"
            >
              <option v-if="!focusItemOptions.length" value="">暂无工作项</option>
              <option v-for="o in focusItemOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
            <button
              v-if="!focusItemOptions.length"
              class="tk-btn primary sm"
              title="为该任务新建工作项"
              @click="startCreateItem"
            >
              <UIcon name="i-heroicons-plus" :size="12" />新建工作项
            </button>
          </div>
        </template>
      </div>
    </div>

    <!-- 列表模式：左工作项 / 右提示词记录；聚焦模式：左栏隐藏、提示词占满 -->
    <div class="tk-grid" :class="{ 'is-focus': isFocus }">
      <section v-if="!isFocus" class="tk-pane">
        <div class="tk-pane-head">
          <h3>工作项</h3>
          <div class="tk-pane-head-right">
            <span>按推进顺序管理 · {{ filteredWorkItems.length }} 项</span>
            <button class="tk-btn primary sm" @click="startCreateItem">
              <UIcon name="i-heroicons-plus" :size="12" />新建工作项
            </button>
          </div>
        </div>
        <div class="tk-pane-tools">
          <input v-model="itemSearch" class="tk-input" placeholder="搜索工作项名称 / 描述…" />
          <select v-model="itemSort" class="tk-select">
            <option v-for="o in ITEM_SORT_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
          </select>
        </div>
        <div ref="itemListRef" class="tk-wi-list" tabindex="0" @keydown="onItemListKeydown">
          <div
            v-for="w in filteredWorkItems"
            :key="w.id"
            class="tk-wi"
            :class="{ active: selected?.id === w.id, 'is-done': w.status === 'completed' }"
            :data-wid="w.id"
            @click="store.selectWorkItem(w.id)"
          >
            <div class="tk-wi-top">
              <UIcon
                v-if="w.status === 'completed'"
                name="i-heroicons-check-circle"
                :size="14"
                class="tk-wi-done-icon"
              />
              <span class="tk-wi-name">{{ w.title }}</span>
              <span class="tk-wi-status-wrap" :class="'tk-s-' + w.status" @click.stop>
                <select
                  class="tk-wi-status"
                  :value="w.status"
                  :aria-label="`工作项状态：${WORK_STATUS_LABELS[w.status]}`"
                  @click.stop
                  @keydown.stop
                  @change="onWorkItemStatusChange(w, $event)"
                >
                  <option v-for="o in WORK_STATUS_OPTIONS" :key="o.value" :value="o.value">
                    {{ o.label }}
                  </option>
                </select>
              </span>
            </div>
            <div class="tk-wi-desc" :class="{ 'is-empty': !w.description }">
              {{ w.description || '暂无描述' }}
            </div>
            <div class="tk-wi-meta">
              <span>{{ recordCountOf(w) }} 条提示词</span>
              <span>{{ formatDate(w.updatedAt) }}</span>
            </div>
            <div class="tk-wi-tools">
              <button class="tk-btn ghost xs" @click.stop="startEditItem(w)">编辑</button>
              <button class="tk-btn ghost xs danger" @click.stop="pendingItem = w">删除</button>
            </div>
          </div>
          <div v-if="!filteredWorkItems.length" class="tk-empty" style="padding: 30px 12px">
            暂无工作项
            <div class="sub">为该任务新建工作项，沉淀对应的提示词。</div>
          </div>
        </div>
        <div class="tk-pane-foot">↑↓ 键切换选中项 · 点击卡片查看右侧提示词记录</div>
      </section>

      <section class="tk-pane">
        <div class="tk-pane-head">
          <h3>{{ isFocus ? '提示词' : '提示词记录' }}</h3>
          <div class="tk-pane-head-tools">
            <span>{{ isFocus ? '编辑器 / 历史 均可折叠' : '仅保存首条与重要迭代' }}</span>
            <div v-if="selected" class="tk-font-ctrl" title="Ctrl / ⌘ + 滚轮可快速缩放字号">
              <span class="tk-font-label">字号</span>
              <button
                class="tk-font-btn"
                :disabled="editorFontSize <= EDITOR_FONT_MIN"
                title="缩小字号"
                @click="stepFontSize(-1)"
              >A-</button>
              <span class="tk-font-value">{{ editorFontSize }}px</span>
              <button
                class="tk-font-btn"
                :disabled="editorFontSize >= EDITOR_FONT_MAX"
                title="放大字号"
                @click="stepFontSize(1)"
              >A+</button>
              <button class="tk-font-reset" title="恢复默认字号" @click="resetFontSize">重置</button>
            </div>
          </div>
        </div>
        <div v-if="!selected" class="tk-empty" style="padding: 40px 12px">
          {{ isFocus ? '还没有工作项，创建后即可在此编辑提示词。' : '选中左侧工作项后，在此查看提示词版本记录。' }}
          <div v-if="isFocus" class="sub" style="margin-top: 10px">
            <button class="tk-btn primary sm" @click="startCreateItem">新建工作项</button>
          </div>
        </div>
        <div v-else class="tk-timeline" :class="{ 'is-focus': isFocus }">
          <!-- 列表模式新增入口：点击就地向下展开输入表单（非弹窗），下方列表不动；
               聚焦模式编辑器常驻，由下方折叠栏控制，不再需要入口按钮 -->
          <div
            v-if="!isFocus"
            class="tk-pv dashed"
            :class="{ 'is-open': createFormOpen }"
            @click="startCreateChange"
          >
            <UIcon :name="createFormOpen ? 'i-heroicons-chevron-up' : 'i-heroicons-plus'" :size="15" />
            {{ createFormOpen ? '收起输入表单' : '记录下一版重要迭代（普通试错不入库）' }}
          </div>

          <!-- 聚焦模式 · 区块一：提示词编辑器（可折叠，默认展开，占满主区域） -->
          <button
            v-if="isFocus"
            class="tk-history-toggle"
            :class="{ open: editorOpen }"
            @click="toggleEditor"
          >
            <UIcon
              :name="editorOpen ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-right'"
              :size="15"
            />
            <span class="tk-history-toggle-title">提示词编辑器</span>
            <span class="tk-history-toggle-sub">{{ selected?.title ?? '' }} · 写下这一版提示词</span>
            <span class="tk-history-toggle-action">{{ editorOpen ? '收起' : '展开' }}</span>
          </button>

          <!-- 记录表单（两布局共用一份 DOM）：列表模式点击入口就地展开，聚焦模式随编辑器区折叠 -->
          <div v-if="isFocus ? editorOpen : createFormOpen" class="tk-pv tk-inline-form">
            <div class="tk-form">
              <!-- 主输入区：强调（展开即聚焦，视觉重心） -->
              <div class="tk-field tk-inline-main">
                <label><UIcon name="i-heroicons-document-text" :size="13" />内容 / 优化记录</label>
                <div class="tk-md-switch" role="group" aria-label="编辑或预览">
                  <button :class="{ active: !inlinePreview }" @click="inlinePreview = false">编辑</button>
                  <button :class="{ active: inlinePreview }" @click="inlinePreview = true">预览</button>
                </div>
                <textarea
                  v-show="!inlinePreview"
                  ref="createContentRef"
                  v-model="changeForm.content"
                  class="tk-textarea"
                  :style="{ fontSize: editorFontSize + 'px' }"
                  rows="7"
                  placeholder="记录结论、原因或最终确认的方案……（支持 Markdown，Ctrl + 滚轮缩放字号）"
                  @wheel="onEditorWheel"
                />
                <div
                  v-if="inlinePreview"
                  class="tk-md-preview is-editor"
                  :style="{ fontSize: editorFontSize + 'px' }"
                  @wheel="onEditorWheel"
                  v-html="inlinePreviewHtml"
                />
                <span class="tk-inline-count">{{ changeForm.content.length }} 字符</span>
              </div>

              <!-- 聚焦模式：可选信息可折叠，默认收起，只突出上方内容输入框 -->
              <button
                v-if="isFocus"
                class="tk-meta-toggle"
                :class="{ open: metaOpen }"
                @click="toggleMeta"
              >
                <UIcon
                  :name="metaOpen ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-right'"
                  :size="13"
                />
                可选信息 · 标题 / 分类 / 排序
                <span>{{ metaOpen ? '收起' : '展开' }}</span>
              </button>

              <!-- 元信息：弱化（可留空，不影响主输入）；聚焦模式由上面开关控制 -->
              <div v-show="!isFocus || metaOpen" class="tk-inline-meta">
                <div v-if="!isFocus" class="tk-inline-meta-title">可选信息 · 均可留空</div>
                <div class="tk-field">
                  <label>标题</label>
                  <input
                    v-model="changeForm.title"
                    class="tk-input"
                    placeholder="可留空"
                    maxlength="200"
                    @keydown.enter.prevent="submitChange"
                  />
                </div>
                <div class="tk-field">
                  <label>分类</label>
                  <select v-model="changeForm.type" class="tk-select">
                    <option v-for="o in CHANGE_TYPE_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
                  </select>
                </div>
                <div class="tk-field">
                  <label>排序值</label>
                  <input v-model.number="changeForm.sortOrder" type="number" min="0" class="tk-input" />
                </div>
              </div>
            </div>
            <div class="tk-inline-form-actions">
              <span>工作项：{{ selected?.title }} · 草稿自动保留 · 支持 Markdown</span>
              <div class="tk-inline-form-btns">
                <button v-if="!isFocus" class="tk-btn sm" @click="createFormOpen = false">取消</button>
                <button v-else class="tk-btn sm" @click="resetChangeForm">清空</button>
                <button class="tk-btn primary sm" :disabled="changeSaving" @click="submitChange">记录迭代</button>
              </div>
            </div>
          </div>

          <!-- 聚焦模式 · 区域二：提示词历史可折叠，默认收起；v1 初始提示词也收在本区 -->
          <button
            v-if="isFocus"
            class="tk-history-toggle"
            :class="{ open: historyOpen }"
            @click="toggleHistory"
          >
            <UIcon
              :name="historyOpen ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-right'"
              :size="15"
            />
            <span class="tk-history-toggle-title">提示词历史 · {{ orderedChanges.length + 1 }} 条记录</span>
            <span class="tk-history-toggle-sub">含 v1 初始提示词与 {{ orderedChanges.length }} 条重要迭代</span>
            <span class="tk-history-toggle-action">{{ historyOpen ? '收起' : '展开' }}</span>
          </button>

          <!-- 提示词历史：v2+ 迭代倒序 + v1 初始提示词沉底（两布局共用同一份 DOM）。
               列表模式常显、v1 沉在时间线末尾；聚焦模式随折叠栏收起，展开时独立滚动。 -->
          <div v-show="!isFocus || historyOpen" class="tk-history-block">
            <div v-for="entry in orderedChanges" :key="entry.change.id" class="tk-pv">
              <div class="tk-pv-head">
                <span class="tk-pv-ver">v{{ entry.version }}</span>
                <span class="tk-pv-badge iter">重要迭代</span>
                <span class="tk-pv-time">{{ formatDateTime(entry.change.createdAt) }}</span>
              </div>
              <div class="tk-pv-title">
                <span :class="{ 'tk-pv-untitled': !entry.change.title }">
                  {{ entry.change.title || '未命名迭代' }}
                </span>
                <span class="tk-chip">{{ CHANGE_TYPE_LABELS[entry.change.type] }}</span>
              </div>
              <div v-if="entry.change.content" class="tk-pv-content">{{ entry.change.content }}</div>
              <div class="tk-pv-actions">
                <button class="tk-btn ghost sm" @click="copyText(entry.change.content)">复制内容</button>
                <button class="tk-btn ghost sm" @click="startEditChange(entry.change)">编辑</button>
                <button class="tk-btn ghost sm danger" @click="pendingRemove = entry.change">删除</button>
              </div>
            </div>
            <div v-if="isFocus && !orderedChanges.length" class="tk-history-empty">
              暂无重要迭代，下方仅初始提示词
            </div>

            <!-- v1：初始提示词收回历史区，作为最早一版（手写主提示词，可编辑 / 复制 / 短语 / @ 提及）。
                 列表模式下同一份 DOM 仍沉在时间线末尾，视觉与交互零回归。 -->
            <div class="tk-pv tk-pv-init">
              <div class="tk-pv-head">
                <span class="tk-pv-ver">v1</span>
                <span class="tk-pv-badge init">初始化提示词</span>
                <span class="tk-pv-time">{{ formatDateTime(selected.updatedAt) }}</span>
              </div>
              <div class="tk-pv-title">{{ selected.title }}</div>
              <div class="tk-prompt-wrap">
                <div class="tk-md-switch" role="group" aria-label="编辑或预览">
                  <button :class="{ active: !v1Preview }" @click="v1Preview = false">编辑</button>
                  <button :class="{ active: v1Preview }" @click="v1Preview = true">预览</button>
                </div>
                <textarea
                  v-show="!v1Preview"
                  ref="promptRef"
                  v-model="promptText"
                  class="tk-prompt"
                  :style="{ fontSize: editorFontSize + 'px' }"
                  placeholder="在这里手写本次工作的完整提示词：开发目标、项目上下文、技术约束、代码位置引用……（支持 Markdown）"
                  @wheel="onEditorWheel"
                />
                <div
                  v-if="v1Preview"
                  class="tk-md-preview"
                  :style="{ fontSize: editorFontSize + 'px' }"
                  @wheel="onEditorWheel"
                  v-html="v1PreviewHtml"
                />
                <span class="tk-prompt-count">{{ promptText.length }} 字符</span>
              </div>
              <PromptMention
                :key="selected.id"
                :textarea="promptRef"
                :assets="mentionAssets"
                :scope="unbound ? 'public' : 'project'"
                @replace="applyPromptReplacement"
              />
              <div class="tk-prompt-hint">
                输入 @ 检索{{ unbound ? '公共' : '本项目' }}资料 · 支持 Markdown · 自动保存，切换页面不丢失
                <span v-if="promptSaving" class="tk-dirty">保存中…</span>
                <span v-else-if="promptDirty" class="tk-dirty">有未保存修改</span>
                <span v-else class="tk-saved">已自动保存</span>
              </div>
              <div class="tk-pv-actions">
                <button class="tk-btn ghost sm" @click="copyPrompt">复制内容</button>
                <button class="tk-btn ghost sm" @click="openBridge('insert')">插入短语</button>
                <button class="tk-btn ghost sm" @click="openBridge('save')">存为短语</button>
                <button class="tk-btn primary sm" :disabled="promptSaving || !promptDirty" @click="savePrompt">保存</button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>

    <!-- 工作项表单 -->
    <ProjectModal :open="itemOpen" :title="itemEditing ? '编辑工作项' : '新建工作项'" :subtitle="scopeLabel" @close="itemOpen = false">
      <div class="tk-form">
        <div class="tk-field">
          <label>工作项名称 *</label>
          <input v-model="itemForm.title" class="tk-input" placeholder="例如：修复列表分页" maxlength="200" />
        </div>
        <div class="tk-field">
          <label>描述</label>
          <textarea v-model="itemForm.description" class="tk-textarea" rows="2" />
        </div>
        <div class="tk-form-row">
          <div class="tk-field">
            <label>状态</label>
            <select v-model="itemForm.status" class="tk-select">
              <option v-for="o in WORK_STATUS_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
          </div>
          <div class="tk-field">
            <label>优先级</label>
            <select v-model="itemForm.priority" class="tk-select">
              <option v-for="o in PRIORITY_OPTIONS" :key="o.value" :value="Number(o.value)">{{ o.label }}</option>
            </select>
          </div>
          <div class="tk-field">
            <label>排序值</label>
            <input v-model.number="itemForm.sortOrder" type="number" min="0" class="tk-input" />
          </div>
        </div>
      </div>
      <template #footer>
        <button class="tk-btn" @click="itemOpen = false">取消</button>
        <button class="tk-btn primary" :disabled="itemSaving || !itemForm.title.trim()" @click="submitItem">
          {{ itemEditing ? '保存修改' : '创建工作项' }}
        </button>
      </template>
    </ProjectModal>

    <!-- 任务表单 -->
    <ProjectModal :open="taskOpen" title="编辑任务" :subtitle="scopeLabel" @close="taskOpen = false">
      <div class="tk-form">
        <div class="tk-field">
          <label>任务名称 *</label>
          <input v-model="taskForm.title" class="tk-input" maxlength="200" />
        </div>
        <div class="tk-field">
          <label>描述</label>
          <textarea v-model="taskForm.description" class="tk-textarea" rows="2" />
        </div>
        <div class="tk-form-row">
          <div class="tk-field">
            <label>状态</label>
            <select v-model="taskForm.status" class="tk-select">
              <option v-for="o in WORK_STATUS_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
          </div>
          <div class="tk-field">
            <label>优先级</label>
            <select v-model="taskForm.priority" class="tk-select">
              <option v-for="o in PRIORITY_OPTIONS" :key="o.value" :value="Number(o.value)">{{ o.label }}</option>
            </select>
          </div>
          <div class="tk-field">
            <label>截止日期</label>
            <input v-model="taskForm.endAt" type="date" class="tk-input" />
          </div>
        </div>
      </div>
      <template #footer>
        <button class="tk-btn" @click="taskOpen = false">取消</button>
        <button class="tk-btn primary" :disabled="taskSaving || !taskForm.title.trim()" @click="submitTask">保存修改</button>
      </template>
    </ProjectModal>

    <!-- 编辑重要迭代（保留弹窗；新建已改为时间线顶部就地展开表单） -->
    <ProjectModal
      :open="changeOpen"
      title="编辑重要迭代"
      :subtitle="selected ? `工作项：${selected.title}` : ''"
      @close="onChangeModalClose"
    >
      <div class="tk-form">
        <div class="tk-field">
          <label>标题（可留空）</label>
          <input v-model="changeForm.title" class="tk-input" placeholder="可留空，例如：增加用户状态筛选" maxlength="200" />
        </div>
        <div class="tk-field">
          <label>分类</label>
          <select v-model="changeForm.type" class="tk-select">
            <option v-for="o in CHANGE_TYPE_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
          </select>
        </div>
        <div class="tk-field">
          <label>内容 / 优化记录</label>
          <textarea v-model="changeForm.content" class="tk-textarea" rows="5" placeholder="记录结论、原因或最终确认的方案" />
        </div>
        <div class="tk-field">
          <label>排序值</label>
          <input v-model.number="changeForm.sortOrder" type="number" min="0" class="tk-input" />
        </div>
      </div>
      <template #footer>
        <button class="tk-btn" @click="onChangeModalClose">取消</button>
        <button class="tk-btn primary" :disabled="changeSaving" @click="submitChange">保存修改</button>
      </template>
    </ProjectModal>

    <QuickPhraseBridge
      :open="bridgeOpen"
      :mode="bridgeMode"
      :source-text="selectedText"
      @close="bridgeOpen = false"
      @insert="insertPhrase"
    />
    <ProjectConfirmDialog
      :open="!!pendingRemove"
      title="删除提示词记录"
      :message="`「${pendingRemove?.title || '未命名迭代'}」是核心提示词资产，删除后会永久移除、不可恢复。确定继续吗？`"
      confirm-text="确认删除"
      danger
      :loading="removing"
      @close="pendingRemove = null"
      @confirm="confirmRemoveChange"
    />
    <ProjectConfirmDialog
      :open="!!pendingItem"
      title="删除工作项"
      :message="`确定删除工作项「${pendingItem?.title ?? ''}」吗？主提示词是核心资产，此操作会连同全部提示词记录一起移入回收站，可在回收站恢复。`"
      confirm-text="移入回收站"
      :loading="removingItem"
      @close="pendingItem = null"
      @confirm="confirmRemoveItem"
    />
  </div>
</template>
