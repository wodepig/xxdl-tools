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
 * 「记录下一版重要迭代」入口点击后就地向下展开输入表单（非弹窗），下方列表保持不动；
 * 从历史卡片点「编辑」也回填到同一份表单（按钮变「更新迭代」），不再另开弹窗。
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
 * 两个提示词编辑器统一使用 CodeMirror 6（PromptEditor）：行号 / Markdown 与代码块高亮 / 折叠 /
 * 搜索替换 / 多光标 / 撤销栈，@ 资料走原生补全。Ctrl/⌘ + 滚轮缩放字号（localStorage 记忆）、
 * Markdown 编辑/预览切换（零依赖安全渲染，落库内容仍是纯文本）。v1 主提示词防抖自动写库、
 * 迭代表单草稿按工作项存 localStorage，切换工作项 / 页面均不丢失。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useProjectStore } from '../../stores/projectStore'
import { useToast } from '../../composables/useToast'
import ProjectModal from './ProjectModal.vue'
import ProjectConfirmDialog from './ProjectConfirmDialog.vue'
import QuickPhraseBridge from './QuickPhraseBridge.vue'
import PromptEditor from './PromptEditor.vue'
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

const promptEditorRef = ref<InstanceType<typeof PromptEditor> | null>(null)
const bridgeOpen = ref(false)
const bridgeMode = ref<'insert' | 'save'>('insert')
/** 快捷短语插入目标：记录条 / v1 初始提示词 / 迭代行内编辑 */
type PhraseTarget = 'record' | 'v1' | 'edit'
const phraseTarget = ref<PhraseTarget>('record')
const selectedText = ref('')
function editorOfTarget(target: PhraseTarget): { value: InstanceType<typeof PromptEditor> | null } {
  if (target === 'record') return recordEditorRef
  if (target === 'v1') return promptEditorRef
  return editEditorRef
}
function openBridge(mode: 'insert' | 'save', target: PhraseTarget = 'record'): void {
  phraseTarget.value = target
  selectedText.value = editorOfTarget(target).value?.getSelectionText() || ''
  bridgeMode.value = mode
  bridgeOpen.value = true
}
function insertPhrase(text: string): void {
  const ed = editorOfTarget(phraseTarget.value).value
  if (ed) {
    ed.insertText(text)
    return
  }
  // 编辑器还没渲染出来时退化为直接写入目标表单
  if (phraseTarget.value === 'record') record.content += text
  else if (phraseTarget.value === 'v1') promptText.value += text
  else editForm.content += text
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

// ——— 提示词记录：数据合并（v1 主提示词 + 重要迭代） ———

/**
 * 一条「提示词记录」。本页面的定位是提示词流水账：
 *   - 高频动作是「记录一条」与「翻找 / 复制某一条（或其片段）」
 *   - v1 = WorkItem.prompt（工作项本体，最早一条），v2+ = project_change
 * 列表只渲染预截断摘要，正文长度不影响 DOM 体积。
 */
interface PromptEntry {
  id: string
  kind: 'initial' | 'change'
  version: number
  title: string
  content: string
  type: ChangeType
  createdAt: number
  /** 字符数（行尾标记，帮助判断能否直接贴给 AI） */
  length: number
  /** 摘要：预截断 200 字符 */
  summary: string
  /** 小写搜索索引（标题 + 正文 + 分类 + 版本号），只在数据变化时重建 */
  hay: string
}

const V1_ID = 'v1'
const SUMMARY_MAX = 200

/** 去掉行首 Markdown 标记并压平换行，截断到 200 字符（避免长文本进 DOM） */
function summaryOf(text: string): string {
  if (!text) return ''
  const flat = text
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/\r?\n+/g, ' ⏎ ')
    .trim()
  return flat.length > SUMMARY_MAX ? flat.slice(0, SUMMARY_MAX) + '…' : flat
}
/** 自动标题：首个 # 标题或首行，最多 40 字 */
function deriveTitle(text: string): string {
  const first =
    text
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find((s) => s.length > 0) ?? ''
  const cleaned = first
    .replace(/^#{1,6}\s+/, '')
    .replace(/^[-*+]\s+/, '')
    .trim()
  return cleaned.length > 40 ? cleaned.slice(0, 40) : cleaned
}
function entryOf(
  id: string,
  kind: 'initial' | 'change',
  version: number,
  title: string,
  content: string,
  type: ChangeType,
  createdAt: number
): PromptEntry {
  return {
    id,
    kind,
    version,
    title,
    content,
    type,
    createdAt,
    length: content.length,
    summary: summaryOf(content),
    hay: `${title} ${content} ${CHANGE_TYPE_LABELS[type]} v${version}`.toLowerCase()
  }
}

const entries = computed<PromptEntry[]>(() => {
  const w = selected.value
  if (!w) return []
  const list: PromptEntry[] = [
    entryOf(V1_ID, 'initial', 1, w.title, w.prompt, 'other', w.updatedAt)
  ]
  store.changes.value.forEach((c, i) => {
    list.push(entryOf(c.id, 'change', i + 2, c.title, c.content, c.type, c.createdAt))
  })
  return list
})

// ——— 列表：搜索 / 排序 / 展开 / 键盘 ———

const query = ref('')
/** 防抖后的关键词：长文本上不要每次按键都跑 includes */
const debouncedQuery = ref('')
let queryTimer: ReturnType<typeof setTimeout> | null = null
watch(query, (v) => {
  if (queryTimer) clearTimeout(queryTimer)
  queryTimer = setTimeout(() => {
    debouncedQuery.value = v
  }, 120)
})

type EntrySort = 'newest' | 'oldest' | 'type'
const ENTRY_SORT_OPTIONS: { value: EntrySort; label: string }[] = [
  { value: 'newest', label: '最新在前' },
  { value: 'oldest', label: '最早在前' },
  { value: 'type', label: '按分类' }
]
const sortBy = ref<EntrySort>('newest')

const visibleEntries = computed<PromptEntry[]>(() => {
  const kw = debouncedQuery.value.trim().toLowerCase()
  const arr = kw ? entries.value.filter((e) => e.hay.includes(kw)) : [...entries.value]
  if (sortBy.value === 'oldest') arr.sort((a, b) => a.createdAt - b.createdAt || a.version - b.version)
  else if (sortBy.value === 'type')
    arr.sort((a, b) => a.type.localeCompare(b.type) || b.createdAt - a.createdAt)
  else arr.sort((a, b) => b.createdAt - a.createdAt || b.version - a.version)
  return arr
})

/** 键盘选中的行 */
const activeId = ref<string>(V1_ID)
/** 展开全文的行：同时只展开一条，避免列表跳动与跨条选区 */
const expandedId = ref<string | null>(null)
/** 正在行内编辑的行 */
const editingId = ref<string | null>(null)

watch(
  () => visibleEntries.value.map((e) => e.id).join(','),
  () => {
    if (!visibleEntries.value.some((e) => e.id === activeId.value)) {
      activeId.value = visibleEntries.value[0]?.id ?? V1_ID
    }
  },
  { immediate: true }
)

function toggleExpand(e: PromptEntry): void {
  expandedId.value = expandedId.value === e.id ? null : e.id
  activeId.value = e.id
}
function formatLength(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n)
}

// ——— 布局：列表模式 ↔ 聚焦编辑（编辑器撑满主区域，记录列表折叠） ———

type LayoutMode = 'list' | 'focus'
const LAYOUT_PREF_KEY = 'xxdl-tools:task-workbench-layout'
interface LayoutPref {
  mode: LayoutMode
  /** 聚焦模式下提示词列表是否展开 */
  listOpen: boolean
}
function readLayoutPref(): LayoutPref {
  try {
    const raw = window.localStorage.getItem(LAYOUT_PREF_KEY)
    if (raw) {
      const p = JSON.parse(raw) as Partial<LayoutPref>
      // 兼容旧版偏好（当时还有 editorOpen / historyOpen / metaOpen，这里只取 mode）
      return { mode: p.mode === 'focus' ? 'focus' : 'list', listOpen: p.listOpen === true }
    }
  } catch {
    // 存储不可用或内容损坏时回退默认
  }
  return { mode: 'list', listOpen: false }
}
const initialLayout = readLayoutPref()
const layoutMode = ref<LayoutMode>(initialLayout.mode)
/** 聚焦模式下提示词列表是否展开（默认收起，把面积让给编辑器） */
const listOpen = ref(initialLayout.listOpen)
const isFocus = computed(() => layoutMode.value === 'focus')
function persistLayoutPref(): void {
  try {
    window.localStorage.setItem(
      LAYOUT_PREF_KEY,
      JSON.stringify({ mode: layoutMode.value, listOpen: listOpen.value })
    )
  } catch {
    // 忽略写入失败
  }
}
/** 切到聚焦模式：自动展开记录条并收起列表；切回列表模式不动已输入内容 */
function setMode(mode: LayoutMode): void {
  if (layoutMode.value === mode) return
  layoutMode.value = mode
  if (mode === 'focus') {
    listOpen.value = false
    openRecord(false)
  }
  persistLayoutPref()
}
function toggleList(): void {
  listOpen.value = !listOpen.value
  persistLayoutPref()
}

/** 聚焦模式左栏隐藏，头部用它切换工作项（按推进顺序列出） */
const focusItemOptions = computed(() =>
  [...workItems.value]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt)
    .map((w) => ({ value: w.id, label: w.title }))
)
function onFocusItemChange(e: Event): void {
  const id = (e.target as HTMLSelectElement).value
  if (id) void store.selectWorkItem(id)
}

// ——— 记录条：输入 → 保存（标题自动取首行） ———

const recordOpen = ref(false)
const recordSaving = ref(false)
const recordEditorRef = ref<InstanceType<typeof PromptEditor> | null>(null)
const record = reactive<{ title: string; content: string; type: ChangeType }>({
  title: '',
  content: '',
  type: 'other'
})
const autoTitle = computed(() => record.title.trim() || deriveTitle(record.content))
const recordTitleHint = computed(() => {
  if (record.title.trim()) return '标题已填写'
  const t = deriveTitle(record.content)
  return t ? `标题将自动取：${t}` : '正文留空时无法记录'
})

const DRAFT_KEY_PREFIX = 'xxdl-tools:record-draft:'
interface RecordDraft {
  title: string
  content: string
  type: ChangeType
}
function draftKey(id: string): string {
  return DRAFT_KEY_PREFIX + id
}
function readDraft(id: string): RecordDraft | null {
  try {
    const raw = window.localStorage.getItem(draftKey(id))
    if (!raw) return null
    const p = JSON.parse(raw) as Partial<RecordDraft>
    if (typeof p.title !== 'string' && typeof p.content !== 'string') return null
    return {
      title: typeof p.title === 'string' ? p.title : '',
      content: typeof p.content === 'string' ? p.content : '',
      type: (p.type ?? 'other') as ChangeType
    }
  } catch {
    return null
  }
}
function writeDraft(id: string, data: RecordDraft): void {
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
let pendingDraft: { id: string; data: RecordDraft } | null = null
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
  if (!id) return
  const data: RecordDraft = { title: record.title, content: record.content, type: record.type }
  if (!data.title && !data.content) {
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
watch(
  () => [record.title, record.content, record.type],
  () => scheduleDraftSave()
)

function restoreDraft(id: string): void {
  const d = readDraft(id)
  Object.assign(record, d ?? { title: '', content: '', type: 'other' as ChangeType })
}
function clearRecord(): void {
  if (draftTimer) {
    clearTimeout(draftTimer)
    draftTimer = null
  }
  pendingDraft = null
  const id = selected.value?.id
  if (id) clearDraft(id)
  Object.assign(record, { title: '', content: '', type: 'other' as ChangeType })
}
function openRecord(focus = true): void {
  if (!selected.value) {
    notify('请先选中左侧工作项', 'info')
    return
  }
  if (!recordOpen.value) restoreDraft(selected.value.id)
  recordOpen.value = true
  if (focus) void nextTick(() => recordEditorRef.value?.focus())
}
function closeRecord(): void {
  flushDraftSave()
  recordOpen.value = false
  // 聚焦模式的全部意义就是这块编辑器，收起即回列表模式，避免出现空白主区
  if (isFocus.value) {
    layoutMode.value = 'list'
    persistLayoutPref()
  }
}

async function submitRecord(): Promise<void> {
  const w = selected.value
  if (!w || recordSaving.value) return
  const content = record.content
  if (!content.trim()) {
    notify('正文为空，无法记录', 'info')
    return
  }
  recordSaving.value = true
  try {
    const draft: WorkItemChangeDraft = {
      title: autoTitle.value.slice(0, 200),
      content,
      type: record.type,
      sortOrder: store.changes.value.length
    }
    const res = await store.createChange(w.id, draft)
    if (res.ok) {
      notify('已记录一条提示词')
      clearRecord()
      recordOpen.value = false
      void nextTick(() => {
        const first = visibleEntries.value[0]
        if (first) activeId.value = first.id
      })
    } else notify(res.error ?? '保存失败', 'error')
  } finally {
    recordSaving.value = false
  }
}

// ——— 行内编辑（v1 走 promptText 自动保存；v2+ 走 editForm） ———

const editSaving = ref(false)
const editEditorRef = ref<InstanceType<typeof PromptEditor> | null>(null)
const editForm = reactive<{ title: string; content: string; type: ChangeType }>({
  title: '',
  content: '',
  type: 'other'
})
/** v-for 内的编辑器用函数式 ref 取实例：字符串 ref 在列表中会被数组化 */
function setPromptEditorRef(el: unknown): void {
  promptEditorRef.value = (el as InstanceType<typeof PromptEditor> | null) ?? null
}
function setEditEditorRef(el: unknown): void {
  editEditorRef.value = (el as InstanceType<typeof PromptEditor> | null) ?? null
}
function changeOf(id: string): WorkItemChange | null {
  return store.changes.value.find((c) => c.id === id) ?? null
}
function startEditEntry(e: PromptEntry): void {
  editingId.value = e.id
  expandedId.value = null
  activeId.value = e.id
  if (e.kind === 'initial') {
    suppressPromptWatch = true
    promptText.value = selected.value?.prompt ?? ''
    void nextTick(() => {
      suppressPromptWatch = false
      promptEditorRef.value?.focus()
    })
    return
  }
  Object.assign(editForm, { title: e.title, content: e.content, type: e.type })
  void nextTick(() => editEditorRef.value?.focus())
}
function cancelEditEntry(): void {
  editingId.value = null
}
async function submitEntryEdit(): Promise<void> {
  const id = editingId.value
  if (!id || editSaving.value) return
  if (id === V1_ID) {
    await savePrompt()
    editingId.value = null
    return
  }
  editSaving.value = true
  try {
    const draft: WorkItemChangeDraft = {
      title: editForm.title.trim(),
      content: editForm.content,
      type: editForm.type,
      sortOrder: changeOf(id)?.sortOrder ?? 0
    }
    const res = await store.updateChange(id, draft)
    if (res.ok) {
      notify('迭代已更新')
      editingId.value = null
    } else notify(res.error ?? '保存失败', 'error')
  } finally {
    editSaving.value = false
  }
}

// ——— 删除 ———

const pendingRemove = ref<WorkItemChange | null>(null)
const removing = ref(false)
function requestRemove(e: PromptEntry): void {
  if (e.kind === 'initial') {
    notify('初始提示词属于工作项本体，不能单独删除', 'info')
    return
  }
  pendingRemove.value = changeOf(e.id)
}
async function confirmRemoveChange(): Promise<void> {
  const c = pendingRemove.value
  if (!c || removing.value) return
  removing.value = true
  try {
    const res = await store.deleteChange(c.id)
    if (res.ok) {
      notify('迭代已删除')
      if (editingId.value === c.id) editingId.value = null
      if (expandedId.value === c.id) expandedId.value = null
      pendingRemove.value = null
    } else notify(res.error ?? '删除失败', 'error')
  } finally {
    removing.value = false
  }
}

// ——— 选中片段 → 插入到记录条（选完即浮出按钮，不依赖展开或拖拽） ———

const selVisible = ref(false)
const selText = ref('')
const selVer = ref('')
const selPos = reactive({ x: 0, y: 0 })

/**
 * 读取当前选区：只认提示词列表内的选区（编辑器 / 记录条里选区不算）。
 * 版本号优先取 data-ver，兜底取行首的 vN 文本，避免结构微调后按钮不再出现。
 */
/**
 * 读取当前选区：只认提示词列表内的选区（编辑器 / 记录条里选区不算）。
 * 版本号优先取 data-ver，兜底取行首的 vN 文本。
 */
function readSelection(): void {
  try {
    const s = window.getSelection()
    const text = s?.toString() ?? ''
    if (!text.trim() || !s || !s.rangeCount) {
      selVisible.value = false
      return
    }
    const range = s.getRangeAt(0)
    const node = range.commonAncestorContainer
    const el = (node.nodeType === Node.TEXT_NODE ? node.parentElement : node) as HTMLElement | null
    if (!el || !el.closest('.tk-rec-list') || el.closest('.tk-rec-edit') || el.closest('.tk-rec-bar')) {
      selVisible.value = false
      return
    }
    const verEl =
      (el.closest('[data-ver]') as HTMLElement | null) ??
      (el.closest('.tk-rec-row')?.querySelector('.tk-rec-ver') as HTMLElement | null)
    selText.value = text
    selVer.value = (verEl?.dataset.ver ?? verEl?.textContent ?? '').trim()
    // 按钮固定在选区上方；顶部放不下时翻到选区下方
    const rect = range.getBoundingClientRect()
    const btnW = 104
    const btnH = 26
    const gap = 8
    let y = rect.top - btnH - gap
    if (y < gap) y = Math.min(window.innerHeight - btnH - gap, rect.bottom + gap)
    const centerX = rect.left + rect.width / 2
    selPos.x = Math.min(window.innerWidth - btnW - gap, Math.max(gap, centerX - btnW / 2))
    selPos.y = y
    selVisible.value = true
  } catch {
    selVisible.value = false
  }
}
function onSelectionChange(): void {
  readSelection()
}
/** 鼠标松开兜底：某些情况下 selectionchange 不触发（例如同一位置重复划选） */
function onDocMouseUp(): void {
  readSelection()
}
/** 键盘划选兜底（Shift + 方向键） */
function onDocKeyUp(e: KeyboardEvent): void {
  if (e.key === 'Shift' || e.key.startsWith('Arrow')) readSelection()
}
onMounted(() => {
  document.addEventListener('selectionchange', onSelectionChange)
  document.addEventListener('mouseup', onDocMouseUp)
  document.addEventListener('keyup', onDocKeyUp)
})
onBeforeUnmount(() => {
  document.removeEventListener('selectionchange', onSelectionChange)
  document.removeEventListener('mouseup', onDocMouseUp)
  document.removeEventListener('keyup', onDocKeyUp)
})

/** 插入片段：浮动「插入 ↑」按钮与快捷键 I 共用 */
function insertSnippet(raw: string, label = ''): void {
  const text = raw.replace(/^\s+|\s+$/g, '')
  if (!text) return
  openRecord(true)
  void nextTick(() => {
    const ed = recordEditorRef.value
    // 原样插入，不额外补换行（用户要求）；光标处直接拼接
    if (ed) ed.insertText(text)
    else record.content += text
    notify(`已插入 ${text.length} 字符${label ? ` · ${label}` : ''}`)
  })
}
function insertSelection(): void {
  insertSnippet(selText.value, selVer.value ? `来自 ${selVer.value}` : '片段')
  selVisible.value = false
}
/** 点行选中后直接把整条插入记录条（鼠标不划选时的入口） */
function insertEntry(e: PromptEntry): void {
  activeId.value = e.id
  insertSnippet(e.content, `来自 v${e.version}`)
}

function onRecordKeydown(e: KeyboardEvent): void {
  const list = visibleEntries.value
  if (!list.length) return
  const idx = list.findIndex((x) => x.id === activeId.value)
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    const next = Math.min(list.length - 1, Math.max(0, idx + (e.key === 'ArrowDown' ? 1 : -1)))
    activeId.value = list[next].id
    void nextTick(() => {
      document.querySelector(`[data-entry="${list[next].id}"]`)?.scrollIntoView({ block: 'nearest' })
    })
    return
  }
  if (e.key === 'Enter') {
    e.preventDefault()
    const cur = list.find((x) => x.id === activeId.value)
    if (cur) void copyText(cur.content)
    return
  }
  if (e.key === 'i' || e.key === 'I') {
    if (selText.value) insertSelection()
    return
  }
  if (e.key === 'e' || e.key === 'E') {
    const cur = list.find((x) => x.id === activeId.value)
    if (cur) startEditEntry(cur)
    return
  }
  if (e.key === 'Delete') {
    const cur = list.find((x) => x.id === activeId.value)
    if (cur) requestRemove(cur)
  }
}

/** 切换工作项：收起展开/编辑态，草稿按工作项落盘与恢复 */
watch(
  () => selected.value?.id,
  (id) => {
    editingId.value = null
    expandedId.value = null
    recordOpen.value = false
    flushDraftSave()
    if (id) restoreDraft(id)
    // 聚焦模式下切工作项要立刻回到编辑态，否则主区域会空出来
    if (isFocus.value) void nextTick(() => openRecord(false))
  },
  { immediate: true }
)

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
        <div class="tk-mode-switch" role="group" aria-label="布局模式">
          <button
            :class="{ active: !isFocus }"
            title="左工作项 + 右侧记录条与提示词列表，适合翻找"
            @click="setMode('list')"
          >
            <UIcon name="i-heroicons-squares-2x2" :size="14" />列表模式
          </button>
          <button
            :class="{ active: isFocus }"
            title="记录编辑器撑满主区域，适合写长提示词"
            @click="setMode('focus')"
          >
            <UIcon name="i-heroicons-pencil-square" :size="14" />聚焦编辑
          </button>
        </div>
        <template v-if="!isFocus">
          <button class="tk-btn" @click="startEditTask">编辑任务</button>
          <div class="tk-status-switch">
            <label>状态</label>
            <select class="tk-select" :value="task.status" :disabled="statusSaving" @change="onTaskStatusChange">
              <option v-for="o in WORK_STATUS_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
          </div>
        </template>
        <div v-else class="tk-focus-item">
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
        </div>
      </div>
    </div>

    <!-- 列表模式：左工作项 / 右提示词记录；聚焦模式：左栏隐藏、编辑器撑满 -->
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

      <section class="tk-pane tk-rec-pane" :class="{ 'is-focus': isFocus }">
        <div class="tk-pane-head">
          <h3>提示词记录</h3>
          <div class="tk-pane-head-right">
            <span>{{ visibleEntries.length }} / {{ entries.length }} 条</span>
            <button class="tk-btn primary sm" @click="openRecord()">
              <UIcon name="i-heroicons-plus" :size="12" />记录一条
            </button>
          </div>
        </div>

        <!-- 记录条：折叠成一行占位，展开才是编辑器 -->
        <div class="tk-rec" :class="{ 'is-open': recordOpen }">
          <div v-if="!recordOpen" class="tk-rec-bar" @click="openRecord()">
            <UIcon name="i-heroicons-clipboard-document" :size="14" />
            <span>粘贴或输入提示词，Enter 保存…（选中下方文字可插入到这里）</span>
            <span class="tk-kbd">Ctrl V · Enter</span>
          </div>
          <div v-else class="tk-rec-body">
            <PromptEditor
              ref="recordEditorRef"
              v-model="record.content"
              :font-size="editorFontSize"
              :assets="mentionAssets"
              :scope="unbound ? 'public' : 'project'"
              placeholder="粘贴一段提示词，或直接输入。首行会自动成为标题（可改）。"
              :status="recordSaving ? '保存中…' : '草稿自动保留'"
              @save="submitRecord"
              @font-resize="stepFontSize"
              @open-phrases="openBridge('insert', 'record')"
            />
            <div class="tk-rec-meta">
              <input
                v-model="record.title"
                class="tk-input"
                placeholder="标题（自动取首行，可留空）"
                maxlength="200"
                @keydown.enter.prevent="submitRecord"
              />
              <select v-model="record.type" class="tk-select">
                <option v-for="o in CHANGE_TYPE_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
              </select>
              <span class="tk-rec-hint">{{ recordTitleHint }}</span>
              <div class="tk-rec-btns">
                <button class="tk-btn sm" @click="closeRecord">收起</button>
                <button class="tk-btn primary sm" :disabled="recordSaving" @click="submitRecord">保存并记录</button>
              </div>
            </div>
          </div>
        </div>

        <!-- 聚焦模式：记录列表收成一条折叠栏，把面积留给编辑器 -->
        <button
          v-if="isFocus"
          class="tk-rec-toggle"
          :class="{ open: listOpen }"
          @click="toggleList"
        >
          <UIcon
            :name="listOpen ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-right'"
            :size="14"
          />
          <span class="tk-rec-toggle-title">提示词记录 · {{ visibleEntries.length }} 条</span>
          <span class="tk-rec-toggle-action">{{ listOpen ? '收起' : '展开' }}</span>
        </button>

        <div v-show="!isFocus || listOpen" class="tk-rec-list-wrap">
        <div class="tk-rec-tools">
          <input v-model="query" class="tk-input" placeholder="搜索内容 / 标题 / 分类…" />
          <select v-model="sortBy" class="tk-select">
            <option v-for="o in ENTRY_SORT_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
          </select>
        </div>

        <div v-if="!selected" class="tk-empty" style="padding: 40px 12px">
          选中左侧工作项后，在此记录与翻找提示词。
        </div>

        <div v-else class="tk-rec-list" tabindex="0" @keydown="onRecordKeydown">
          <div
            v-for="e in visibleEntries"
            :key="e.id"
            class="tk-rec-row"
            :class="{
              'is-active': activeId === e.id,
              'is-expanded': expandedId === e.id,
              'is-editing': editingId === e.id
            }"
            :data-entry="e.id"
            @click="activeId = e.id"
          >
            <div class="tk-rec-head" @dblclick.stop="toggleExpand(e)">
              <span class="tk-rec-ver">v{{ e.version }}</span>
              <span class="tk-rec-title" :class="{ 'is-untitled': !e.title }">{{ e.title || '未命名迭代' }}</span>
              <span class="tk-rec-cat">{{ CHANGE_TYPE_LABELS[e.type] }}</span>
              <span class="tk-rec-len" :class="{ 'is-long': e.length > 20000 }">{{ formatLength(e.length) }}</span>
              <span class="tk-rec-time">{{ formatDateTime(e.createdAt) }}</span>
              <div class="tk-rec-acts">
                <button class="tk-btn ghost xs" @click.stop="copyText(e.content)">复制</button>
                <button class="tk-btn ghost xs" @click.stop="insertEntry(e)">插入</button>
                <button class="tk-btn ghost xs" @click.stop="toggleExpand(e)">
                  {{ expandedId === e.id ? '收起' : '展开全文' }}
                </button>
                <button class="tk-btn ghost xs" @click.stop="startEditEntry(e)">编辑</button>
                <button
                  v-if="e.kind === 'change'"
                  class="tk-btn ghost xs danger"
                  @click.stop="requestRemove(e)"
                >删除</button>
              </div>
            </div>

            <!-- 摘要：预截断 200 字符；本身即可划选（不必先展开），划选后直接浮出「插入 ↑」 -->
            <div
              v-if="expandedId !== e.id && editingId !== e.id"
              class="tk-rec-sum"
              :data-ver="'v' + e.version"
            >
              {{ e.summary || '（空内容）' }}
            </div>

            <!-- 展开全文：只读、可选中（摘要被截断时看全用） -->
            <div
              v-if="expandedId === e.id && editingId !== e.id"
              class="tk-full"
              :data-ver="'v' + e.version"
            >{{ e.content || '（空内容）' }}</div>

            <!-- 行内编辑 -->
            <div v-if="editingId === e.id" class="tk-rec-edit">
              <template v-if="e.kind === 'initial'">
                <PromptEditor
                  :ref="setPromptEditorRef"
                  v-model="promptText"
                  :font-size="editorFontSize"
                  :assets="mentionAssets"
                  :scope="unbound ? 'public' : 'project'"
                  placeholder="工作项的初始提示词（自动保存）"
                  :status="promptSaving ? '保存中…' : promptDirty ? '有未保存修改' : '已自动保存'"
                  @save="submitEntryEdit"
                  @font-resize="stepFontSize"
                  @open-phrases="openBridge('insert', 'v1')"
                />
              </template>
              <template v-else>
                <div class="tk-rec-edit-meta">
                  <input v-model="editForm.title" class="tk-input" placeholder="标题（可留空）" maxlength="200" />
                  <select v-model="editForm.type" class="tk-select">
                    <option v-for="o in CHANGE_TYPE_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
                  </select>
                </div>
                <PromptEditor
                  :ref="setEditEditorRef"
                  v-model="editForm.content"
                  :font-size="editorFontSize"
                  :assets="mentionAssets"
                  :scope="unbound ? 'public' : 'project'"
                  placeholder="记录结论、原因或最终确认的方案…"
                  :status="editSaving ? '保存中…' : '编辑中'"
                  @save="submitEntryEdit"
                  @font-resize="stepFontSize"
                  @open-phrases="openBridge('insert', 'edit')"
                />
              </template>
              <div class="tk-rec-edit-acts">
                <button class="tk-btn sm" @click="cancelEditEntry">取消</button>
                <button
                  class="tk-btn primary sm"
                  :disabled="editSaving || promptSaving"
                  @click="submitEntryEdit"
                >保存</button>
              </div>
            </div>
          </div>

          <div v-if="!visibleEntries.length" class="tk-empty" style="padding: 34px 12px">
            {{ query ? '没有匹配的记录' : '还没有记录，点上方「记录一条」开始。' }}
          </div>
        </div>
        </div>

        <div class="tk-pane-foot">
          直接划选任意文字即浮出「插入 ↑」 · 双击行头或点「展开全文」看全 · ↑↓ 选择 · Enter 复制 · I 插入片段 · E 编辑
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
    <!-- 选中片段后浮出的插入按钮：固定定位在选区上方，顶部放不下时翻到下方 -->
    <Teleport to="body">
      <button
        v-if="selVisible"
        class="tk-sel-btn"
        :style="{ left: selPos.x + 'px', top: selPos.y + 'px' }"
        title="插入到上方记录条的光标处"
        @mousedown.prevent
        @click="insertSelection"
      >
        插入 ↑ {{ selText.length }}
      </button>
    </Teleport>

  </div>
</template>
