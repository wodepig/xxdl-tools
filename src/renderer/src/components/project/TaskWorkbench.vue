<script setup lang="ts">
/**
 * 任务详情（工作项层已扁平化；2026-12-08 第二版）。
 *
 * 结构：任务 → 提示词（一对多），任务可选归属「模块」。
 * 页面只做两件事：记录一条提示词、快速翻找/复制/插入历史提示词。
 *
 * 本版相对上一版的改动（见 docs/plans/12）：
 *   - 头部去重：状态只留分段控件（不再有 badge），「编辑任务」收进 ⋯ 菜单，模块下拉移入 meta 行；
 *   - 行操作：展开全文 / 复制 / 编辑 / 更多常驻；插入 / 另存为新记录 / 删除收进 ⋯；
 *   - 记录条吸顶，编辑器高度可拖拽，支持一键全屏（取消原来的「列表/聚焦」双模式）；
 *   - 进度由任务状态推导（待开始 0 / 进行中 50 / 已完成 100 / 已取消 0），不手工填写。
 *
 * 提示词交互：
 *   - 列表行摘要即可划选，选中后浮出「插入 ↑ N」按钮（在选区上方），插入到记录条光标处；
 *   - 键盘 ↑↓ 选择、Enter 复制、I 插入片段、E 编辑、Del 删除。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useProjectStore } from '../../stores/projectStore'
import { useToast } from '../../composables/useToast'
import { usePageLifecycle } from '../../composables/layout/usePageLifecycle'
import { ipcClient } from '../../ipc/client'
import ProjectModal from './ProjectModal.vue'
import ProjectConfirmDialog from './ProjectConfirmDialog.vue'
import QuickPhraseBridge from './QuickPhraseBridge.vue'
import PromptEditor from './PromptEditor.vue'
import PromptContent from './PromptContent.vue'
import TaskChips from './TaskChips.vue'
import {
  WORK_STATUS_OPTIONS,
  TASK_KIND_OPTIONS,
  PRIORITY_CHIP_OPTIONS,
  CHANGE_TYPE_OPTIONS,
  ASSET_CATEGORY_OPTIONS,
  tsToDateInput,
  dateInputToTs,
  formatDate,
  formatDateTime,
  shortId,
  taskKindTone
} from './form-utils'
import {
  WORK_STATUS_LABELS,
  PRIORITY_LABELS,
  TASK_KIND_LABELS,
  TASK_KIND_ICONS,
  CHANGE_TYPE_LABELS
} from '../../../../shared/types/project'
import type {
  ProjectTask,
  ProjectPrompt,
  ProjectTaskDraft,
  ProjectPromptDraft,
  ProjectPromptPatch,
  WorkStatus,
  Priority,
  TaskKind,
  ChangeType,
  AssetCategory
} from '../../../../shared/types/project'
import {
  sortTaskPrompts,
  type TaskPromptSortMode
} from '../../../../shared/promptOrder'
import {
  collectPromptAssetRefIds,
  freezePromptText,
  resolvePromptText,
  type PromptAssetLookup
} from '../../../../shared/promptAssetRefs'
import { resolvedPromptRangeText } from '../../composables/promptAssetDom'

const emit = defineEmits<{ back: [] }>()
const props = defineProps<{ taskId: string }>()

const store = useProjectStore()
const { notify } = useToast()
const router = useRouter()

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
/** @ 候选：本项目资料 + 公共资料库（公共片段跨项目可用） */
const mentionAssets = computed(() => {
  const projectId = task.value?.projectId ?? null
  return store.assets.value.filter((a) => a.projectId === null || (projectId !== null && a.projectId === projectId))
})

// ——— 进度：由任务状态推导（不手工填写） ———

const STATUS_PROGRESS: Record<WorkStatus, number> = {
  pending: 0,
  in_progress: 50,
  completed: 100,
  cancelled: 0
}
const derivedProgress = computed(() => STATUS_PROGRESS[task.value?.status ?? 'pending'])

// ——— 模块 ———

const projectModules = computed(() => store.projectModules.value)
const moduleOptions = computed(() => {
  const list: { value: string; label: string }[] = [
    { value: '', label: '未归属模块' },
    ...projectModules.value.map((m) => ({ value: m.id, label: m.name }))
  ]
  const cur = task.value?.moduleId
  // 模块被删或不属于当前项目：补一项占位，避免下拉显示成「请选择」
  if (cur && !projectModules.value.some((m) => m.id === cur)) {
    list.push({ value: cur, label: store.modules.value.find((m) => m.id === cur)?.name ?? '模块已失效' })
  }
  return list
})
const currentModule = computed(() =>
  task.value?.moduleId ? store.modules.value.find((m) => m.id === task.value?.moduleId) ?? null : null
)
const moduleSaving = ref(false)
async function setModule(value: string | number): Promise<void> {
  const t = task.value
  if (!t || moduleSaving.value) return
  const next = String(value) || null
  if ((t.moduleId ?? null) === next) return
  moduleSaving.value = true
  try {
    const res = await store.updateTask(t.id, { moduleId: next })
    notify(
      res.ok
        ? `模块已切换为「${next ? currentModule.value?.name ?? '未知模块' : '未归属'}」`
        : res.error ?? '操作失败',
      res.ok ? 'success' : 'error'
    )
  } finally {
    moduleSaving.value = false
  }
}

// ——— 编辑器高度（拖拽 + localStorage） ———

const EDITOR_PREF_KEY = 'xxdl-tools:task-workbench-editor'
const EDITOR_MIN = 160
const EDITOR_MAX = 760
const EDITOR_DEFAULT = 340
function readEditorHeight(): number {
  try {
    const raw = window.localStorage.getItem(EDITOR_PREF_KEY)
    if (raw) {
      const n = Number(JSON.parse(raw)?.height)
      if (Number.isFinite(n)) return Math.min(EDITOR_MAX, Math.max(EDITOR_MIN, n))
    }
  } catch {
    // 忽略
  }
  return EDITOR_DEFAULT
}
const editorHeight = ref(readEditorHeight())
const recordFull = ref(false)
function persistEditorHeight(): void {
  try {
    window.localStorage.setItem(EDITOR_PREF_KEY, JSON.stringify({ height: editorHeight.value }))
  } catch {
    // 忽略
  }
}

let resizing = false
let resizeStartY = 0
let resizeStartH = 0
function startResize(e: MouseEvent): void {
  resizing = true
  resizeStartY = e.clientY
  resizeStartH = editorHeight.value
  document.body.style.cursor = 'ns-resize'
  document.body.style.userSelect = 'none'
  window.addEventListener('mousemove', onResizeMove)
  window.addEventListener('mouseup', stopResize)
}
function onResizeMove(e: MouseEvent): void {
  if (!resizing) return
  const next = Math.min(EDITOR_MAX, Math.max(EDITOR_MIN, resizeStartH + (e.clientY - resizeStartY)))
  editorHeight.value = next
}
function stopResize(): void {
  if (!resizing) return
  resizing = false
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
  window.removeEventListener('mousemove', onResizeMove)
  window.removeEventListener('mouseup', stopResize)
  persistEditorHeight()
}

function toggleFull(): void {
  recordFull.value = !recordFull.value
  if (recordFull.value && !recordOpen.value) openRecord(false)
}

// ——— 提示词编辑器字号（Ctrl / ⌘ + 滚轮，localStorage 记忆） ———

const FONT_KEY = 'xxdl-tools:prompt-editor-font'
const FONT_MIN = 11
const FONT_MAX = 22
const FONT_DEFAULT = 13
function readEditorFont(): number {
  try {
    const n = Number(window.localStorage.getItem(FONT_KEY))
    if (Number.isFinite(n) && n >= FONT_MIN && n <= FONT_MAX) return n
  } catch {
    // 忽略
  }
  return FONT_DEFAULT
}
const editorFontSize = ref(readEditorFont())
function persistEditorFont(): void {
  try {
    window.localStorage.setItem(FONT_KEY, String(editorFontSize.value))
  } catch {
    // 忽略
  }
}
function stepFontSize(delta: number): void {
  const next = Math.min(FONT_MAX, Math.max(FONT_MIN, editorFontSize.value + delta))
  if (next === editorFontSize.value) return
  editorFontSize.value = next
  persistEditorFont()
}

// ——— 提示词数据 ———

interface PromptEntry {
  id: string
  /** 展示序号：按创建时间正序编号，列表里显示 #N */
  index: number
  title: string
  content: string
  type: ChangeType
  isCompleted: boolean
  createdAt: number
  length: number
  hay: string
}

const TITLE_DISPLAY_MAX = 30

function shortTitle(title: string): string {
  const text = title || '未命名提示词'
  const chars = Array.from(text)
  return chars.length > TITLE_DISPLAY_MAX
    ? `${chars.slice(0, TITLE_DISPLAY_MAX).join('')}…`
    : text
}
function deriveTitle(raw: string): string {
  // 自动标题取读者看到的正文（引用解析成当前原文），不能把紧凑引用源码当标题。
  const text = resolvePromptText(raw, store.assetLookup.value)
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
function entryOf(p: ProjectPrompt, index: number, lookup: PromptAssetLookup): PromptEntry {
  const labels = collectPromptAssetRefIds(p.content)
    .map((id) => lookup.get(id)?.label ?? '')
    .filter(Boolean)
    .join(' ')
  const resolved = resolvePromptText(p.content, lookup)
  return {
    id: p.id,
    index,
    title: p.title,
    content: p.content,
    type: p.type,
    isCompleted: p.isCompleted,
    createdAt: p.createdAt,
    length: p.content.length,
    hay: `${p.title} ${p.content} ${labels} ${resolved} ${CHANGE_TYPE_LABELS[p.type]} #${index}`.toLowerCase()
  }
}

/**
 * 序号 #N 只按创建时间正序编号（时间即真相）。
 * 不参与 sortOrder：历史数据里 sortOrder 可能重复（早期列表未加载时按 length 赋值），
 * 一旦参与排序，就会出现「#2 比 #3 新」这种与时间矛盾的情况。
 */
const entries = computed<PromptEntry[]>(() => {
  const lookup = store.assetLookup.value
  const sorted = [...store.prompts.value].sort(
    (a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)
  )
  return sorted.map((p, i) => entryOf(p, i + 1, lookup))
})
const assetLookup = computed<PromptAssetLookup>(() => store.assetLookup.value)

const query = ref('')
const debouncedQuery = ref('')
let queryTimer: ReturnType<typeof setTimeout> | null = null
watch(query, (v) => {
  if (queryTimer) clearTimeout(queryTimer)
  queryTimer = setTimeout(() => {
    debouncedQuery.value = v
  }, 120)
})

const ENTRY_SORT_OPTIONS: { value: TaskPromptSortMode; label: string }[] = [
  { value: 'newest', label: '最新在前' },
  { value: 'oldest', label: '最早在前' },
  { value: 'type', label: '按分类' }
]
const sortBy = ref<TaskPromptSortMode>('newest')

const visibleEntries = computed<PromptEntry[]>(() => {
  const kw = debouncedQuery.value.trim().toLowerCase()
  const arr = kw ? entries.value.filter((e) => e.hay.includes(kw)) : [...entries.value]
  return sortTaskPrompts(arr, sortBy.value)
})

const activeId = ref<string>('')
const expandedId = ref<string | null>(null)
const editingId = ref<string | null>(null)

watch(
  () => visibleEntries.value.map((e) => e.id).join(','),
  () => {
    if (!visibleEntries.value.some((e) => e.id === activeId.value)) {
      activeId.value = visibleEntries.value[0]?.id ?? ''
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

/** 选中某条提示词的「展开全文」只读内容，避免页面级 Ctrl+A 选中整页 */
function selectFullEntry(id: string): void {
  const el = document.querySelector<HTMLElement>(`.tk-full[data-entry="${CSS.escape(id)}"]`)
  if (!el) return
  const range = document.createRange()
  range.selectNodeContents(el)
  const sel = window.getSelection()
  sel?.removeAllRanges()
  sel?.addRange(range)
  el.focus()
}

/** 行内「全选」：编辑中选编辑器，否则先展开再选中全文 */
function selectEntry(e: PromptEntry): void {
  if (editingId.value === e.id) {
    editEditorRef.value?.selectAll()
    return
  }
  if (expandedId.value !== e.id) {
    expandedId.value = e.id
    activeId.value = e.id
  }
  void nextTick(() => selectFullEntry(e.id))
}

// ——— 菜单（头部 ⋯ 与行内 ⋯ 共用一个开关） ———

const openMenu = ref<'head' | string | null>(null)
/** 行内菜单的目标行与固定定位坐标（菜单 Teleport 到 body，避免被列表 overflow 裁剪） */
const menuEntry = ref<PromptEntry | null>(null)
const menuPos = reactive({ left: 0, top: 0 })
function toggleMenu(key: 'head' | string): void {
  openMenu.value = openMenu.value === key ? null : key
}
function toggleRowMenu(e: PromptEntry, ev: MouseEvent): void {
  if (openMenu.value === e.id) {
    closeMenu()
    return
  }
  const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect()
  const w = 184
  const h = 5 * 30 + 10
  menuPos.left = Math.min(Math.max(8, rect.right - w), Math.max(8, window.innerWidth - w - 8))
  menuPos.top = rect.bottom + 6 + h > window.innerHeight ? Math.max(8, rect.top - h - 6) : rect.bottom + 6
  menuEntry.value = e
  openMenu.value = e.id
}
function closeMenu(): void {
  openMenu.value = null
  menuEntry.value = null
}
function onDocClick(e: MouseEvent): void {
  if (!openMenu.value) return
  const t = e.target as HTMLElement | null
  if (t?.closest('.tk-menu') || t?.closest('.tk-menu-trigger')) return
  closeMenu()
}
onMounted(() => document.addEventListener('click', onDocClick))
onBeforeUnmount(() => document.removeEventListener('click', onDocClick))

// ——— 记录条 ———

const recordOpen = ref(false)
const recordSaving = ref(false)
/** 刚展开的短暂窗口内禁用保存，避免「双击记录一条」的第二下落点误触保存 */
const recordJustOpened = ref(false)
let recordOpenTimer: ReturnType<typeof setTimeout> | null = null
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

const DRAFT_KEY_PREFIX = 'xxdl-tools:prompt-draft:'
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
    // 忽略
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
  const id = task.value?.id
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
  const id = task.value?.id
  if (id) clearDraft(id)
  Object.assign(record, { title: '', content: '', type: 'other' as ChangeType })
}
function openRecord(focus = true): void {
  const t = task.value
  if (!t) return
  if (!recordOpen.value) restoreDraft(t.id)
  // 互斥：任何时刻只允许一个编辑器在界面上
  editingId.value = null
  recordOpen.value = true
  recordJustOpened.value = true
  if (recordOpenTimer) clearTimeout(recordOpenTimer)
  recordOpenTimer = setTimeout(() => {
    recordJustOpened.value = false
  }, 320)
  if (focus) void nextTick(() => recordEditorRef.value?.focus())
}
function closeRecord(): void {
  flushDraftSave()
  recordOpen.value = false
  recordFull.value = false
  recordJustOpened.value = false
  if (recordOpenTimer) {
    clearTimeout(recordOpenTimer)
    recordOpenTimer = null
  }
}

async function submitRecord(): Promise<void> {
  const t = task.value
  if (!t || recordSaving.value || recordJustOpened.value) return
  const content = record.content
  if (!content.trim()) {
    notify('正文为空，无法记录', 'info')
    return
  }
  recordSaving.value = true
  try {
    const draft: ProjectPromptDraft = {
      taskId: t.id,
      title: autoTitle.value.slice(0, 200),
      content,
      type: record.type,
      sortOrder: entries.value.length
    }
    const res = await store.createPrompt(t.id, draft)
    if (res.ok) {
      notify('已记录一条提示词')
      clearRecord()
      recordOpen.value = false
      recordFull.value = false
      void nextTick(() => {
        const first = visibleEntries.value[0]
        if (first) activeId.value = first.id
      })
    } else notify(res.error ?? '保存失败', 'error')
  } finally {
    recordSaving.value = false
  }
}

// ——— 行内编辑 ———

const editSaving = ref(false)
const editEditorRef = ref<InstanceType<typeof PromptEditor> | null>(null)
const editForm = reactive<{ title: string; content: string; type: ChangeType }>({
  title: '',
  content: '',
  type: 'other'
})
function promptOf(id: string): ProjectPrompt | null {
  return store.prompts.value.find((p) => p.id === id) ?? null
}
function setEditEditorRef(el: unknown): void {
  editEditorRef.value = (el as InstanceType<typeof PromptEditor> | null) ?? null
}
function startEditEntry(e: PromptEntry): void {
  closeMenu()
  // 互斥：收起记录条（草稿先落盘），避免两个编辑器同时出现
  if (recordOpen.value) {
    flushDraftSave()
    recordOpen.value = false
    recordFull.value = false
    recordJustOpened.value = false
  }
  editingId.value = e.id
  expandedId.value = null
  activeId.value = e.id
  Object.assign(editForm, { title: e.title, content: e.content, type: e.type })
  void nextTick(() => {
    const ed = editEditorRef.value
    ed?.focus()
    // 行内编辑器在收起记录条后的同一帧挂载，补一次测量，避免空行 gutter 行号首次测量异常
    ed?.refresh()
  })
}
function cancelEditEntry(): void {
  editingId.value = null
}
async function submitEntryEdit(): Promise<void> {
  const id = editingId.value
  if (!id || editSaving.value) return
  editSaving.value = true
  try {
    const current = promptOf(id)
    const patch: ProjectPromptPatch = {
      title: editForm.title.trim(),
      content: editForm.content,
      type: editForm.type,
      sortOrder: current?.sortOrder ?? 0
    }
    const res = await store.updatePrompt(id, patch)
    if (res.ok) {
      notify('提示词已更新')
      editingId.value = null
    } else notify(res.error ?? '保存失败', 'error')
  } finally {
    editSaving.value = false
  }
}

// ——— 完成状态（列表快捷勾选） ———

const completionPending = reactive(new Set<string>())
async function toggleEntryCompleted(e: PromptEntry): Promise<void> {
  if (completionPending.has(e.id)) return
  const next = !e.isCompleted
  completionPending.add(e.id)
  try {
    const res = await store.updatePrompt(e.id, { isCompleted: next })
    if (res.ok) notify(next ? '已标记完成' : '已恢复为未完成')
    else notify(res.error ?? '更新完成状态失败', 'error')
  } catch (error) {
    notify(error instanceof Error ? error.message : '更新完成状态失败', 'error')
  } finally {
    completionPending.delete(e.id)
  }
}

// ——— 另存为新记录（基于已有内容复制一条，改完保存即新条目） ———

function duplicateEntry(e: PromptEntry): void {
  closeMenu()
  const t = task.value
  if (!t) return
  flushDraftSave()
  editingId.value = null
  recordOpen.value = true
  recordFull.value = false
  Object.assign(record, {
    title: (e.title || `#${e.index}`) + '（副本）',
    content: e.content,
    type: e.type
  })
  notify(`已复制 #${e.index} 到记录条，修改后点「保存并记录」`)
  void nextTick(() => recordEditorRef.value?.focus())
}

// ——— 删除 ———

const pendingRemove = ref<ProjectPrompt | null>(null)
const removing = ref(false)
function requestRemove(e: PromptEntry): void {
  closeMenu()
  pendingRemove.value = promptOf(e.id)
}
async function confirmRemovePrompt(): Promise<void> {
  const p = pendingRemove.value
  if (!p || removing.value) return
  removing.value = true
  try {
    const res = await store.deletePrompt(p.id)
    if (res.ok) {
      notify('提示词已移入回收站')
      if (editingId.value === p.id) editingId.value = null
      if (expandedId.value === p.id) expandedId.value = null
      pendingRemove.value = null
      if (promptTrashView.value) await loadTrashEntries()
    } else notify(res.error ?? '删除失败', 'error')
  } finally {
    removing.value = false
  }
}

// ——— 提示词回收站 ——

const promptTrashView = ref(false)
const trashedEntries = ref<ProjectPrompt[]>([])
const trashLoading = ref(false)
const pendingPurgePrompt = ref<ProjectPrompt | null>(null)
const purgingPrompt = ref(false)

async function loadTrashEntries(): Promise<void> {
  const id = task.value?.id
  if (!id) {
    trashedEntries.value = []
    return
  }
  trashLoading.value = true
  try {
    trashedEntries.value = await ipcClient.project.listPrompts({ taskId: id, view: 'trash' })
  } finally {
    trashLoading.value = false
  }
}
async function togglePromptTrash(): Promise<void> {
  promptTrashView.value = !promptTrashView.value
  closeMenu()
  if (promptTrashView.value) await loadTrashEntries()
}
async function restoreTrashPrompt(p: ProjectPrompt): Promise<void> {
  const res = await store.setPromptFlags(p.id, { deleted: false })
  if (res.ok) {
    notify('提示词已恢复')
    await loadTrashEntries()
  } else notify(res.error ?? '恢复失败', 'error')
}
function askPurgePrompt(p: ProjectPrompt): void {
  pendingPurgePrompt.value = p
}
async function confirmPurgePrompt(): Promise<void> {
  const p = pendingPurgePrompt.value
  if (!p || purgingPrompt.value) return
  purgingPrompt.value = true
  try {
    const res = await store.setPromptFlags(p.id, { purge: true })
    if (res.ok) {
      notify('提示词已彻底删除')
      pendingPurgePrompt.value = null
      await loadTrashEntries()
    } else notify(res.error ?? '删除失败', 'error')
  } finally {
    purgingPrompt.value = false
  }
}

// ——— 删除任务（软删除进项目回收站） ———

const taskDeleteOpen = ref(false)
const taskDeleting = ref(false)
function requestDeleteTask(): void {
  closeMenu()
  taskDeleteOpen.value = true
}
async function confirmDeleteTask(): Promise<void> {
  const t = task.value
  if (!t || taskDeleting.value) return
  taskDeleting.value = true
  try {
    flushDraftSave()
    const res = await store.setTaskFlags(t.id, { deleted: true })
    if (!res.ok) {
      notify(res.error ?? '删除失败', 'error')
      return
    }
    clearDraft(t.id)
    notify('任务已移入回收站')
    taskDeleteOpen.value = false
    emit('back')
  } finally {
    taskDeleting.value = false
  }
}

// ——— 选中片段 → 插入到记录条 ———

const selVisible = ref(false)
const selText = ref('')
const selCount = ref(0)
const selVer = ref('')
const selPos = reactive({ x: 0, y: 0 })

function resolvedTextFromRange(range: Range): string {
  return resolvedPromptRangeText(range, store.assetLookup.value)
}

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
    const host = el.closest('[data-entry]') as HTMLElement | null
    const label = host?.querySelector('.tk-rec-ver')?.textContent?.trim() ?? ''
    // 划线引用不保留可点击引用：展开成当时的资料原文，插入/保存时再冻结成普通文本。
    selText.value = resolvedTextFromRange(range)
    selCount.value = text.length
    selVer.value = label
    const rect = range.getBoundingClientRect()
    const btnW = 170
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
function onDocMouseUp(): void {
  readSelection()
}
function onDocKeyUp(e: KeyboardEvent): void {
  if (e.key === 'Shift' || e.key.startsWith('Arrow')) readSelection()
}
function onGlobalKeydown(e: KeyboardEvent): void {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
    const target = e.target as HTMLElement | null
    // 输入框 / CodeMirror 内部保留原生全选
    if (target?.closest('input, textarea, select, [contenteditable="true"], .cm-editor')) return
    if (editingId.value) {
      e.preventDefault()
      editEditorRef.value?.selectAll()
      return
    }
    if (expandedId.value) {
      e.preventDefault()
      selectFullEntry(expandedId.value)
      return
    }
    if (recordOpen.value) {
      e.preventDefault()
      recordEditorRef.value?.selectAll()
      return
    }
  }
  if (e.key === 'Escape') {
    if (openMenu.value) closeMenu()
    else if (recordFull.value) recordFull.value = false
  }
}
onMounted(() => {
  document.addEventListener('selectionchange', onSelectionChange)
  document.addEventListener('mouseup', onDocMouseUp)
  document.addEventListener('keyup', onDocKeyUp)
  document.addEventListener('keydown', onGlobalKeydown)
})
onBeforeUnmount(() => {
  document.removeEventListener('selectionchange', onSelectionChange)
  document.removeEventListener('mouseup', onDocMouseUp)
  document.removeEventListener('keyup', onDocKeyUp)
  document.removeEventListener('keydown', onGlobalKeydown)
  stopResize()
})

function insertSnippet(raw: string, label = ''): void {
  const text = raw.replace(/^\s+|\s+$/g, '')
  if (!text) return
  openRecord(true)
  void nextTick(() => {
    const ed = recordEditorRef.value
    if (ed) ed.insertText(text)
    else record.content += text
    notify(`已插入 ${text.length} 字符${label ? ` · ${label}` : ''}`)
  })
}
function insertSelection(): void {
  // 引用片段冻结为普通文本：即使原文里有形似引用的内容，也不会变成可点击引用。
  insertSnippet(freezePromptText(selText.value), selVer.value ? `来自 ${selVer.value}` : '片段')
  selVisible.value = false
}

// ——— 加入资料库（把选中的提示词片段存成可 @ 引入的资料） ———

const ASSET_CATEGORY_KEY = 'xxdl-tools:asset-category'
const saveAssetOpen = ref(false)
const assetSaving = ref(false)
const assetForm = reactive<{ label: string; category: AssetCategory; content: string }>({
  label: '',
  category: 'other',
  content: ''
})

function openSaveAsset(): void {
  const text = selText.value
  const first = text.split(/\r?\n/).map((s) => s.trim()).find((s) => s.length > 0) ?? ''
  const remembered = window.localStorage.getItem(ASSET_CATEGORY_KEY) as AssetCategory | null
  assetForm.label = first.slice(0, 40)
  assetForm.category = remembered ?? 'other'
  assetForm.content = text
  saveAssetOpen.value = true
  selVisible.value = false
}

async function submitAsset(): Promise<void> {
  const t = task.value
  if (!t || assetSaving.value) return
  const label = assetForm.label.trim()
  const content = assetForm.content.trim()
  if (!label || !content) {
    notify('名称与正文都不能为空', 'info')
    return
  }
  assetSaving.value = true
  try {
    const res = await store.createAsset({
      projectId: t.projectId,
      label: label.slice(0, 200),
      category: assetForm.category,
      content,
      note: '',
      sortOrder: 0
    })
    if (res.ok) {
      notify(`已加入资料库 · ${label}`)
      window.localStorage.setItem(ASSET_CATEGORY_KEY, assetForm.category)
      saveAssetOpen.value = false
    } else notify(res.error ?? '保存失败', 'error')
  } finally {
    assetSaving.value = false
  }
}
function insertEntry(e: PromptEntry): void {
  closeMenu()
  activeId.value = e.id
  insertSnippet(e.content, `来自 #${e.index}`)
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

async function writeClipboard(text: string): Promise<boolean> {
  // Electron preload 直写系统剪贴板：不依赖页面焦点 / user activation / 权限
  try {
    if (window.api?.copyText) return window.api.copyText(text)
  } catch {
    // 继续走浏览器 API / execCommand 兜底
  }
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // 某些 Electron/权限环境 navigator.clipboard 不可用，走下面的 execCommand 兜底
  }
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  ta.style.position = 'fixed'
  ta.style.top = '-9999px'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.select()
  try {
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    document.body.removeChild(ta)
  }
}

async function copyText(text: string): Promise<void> {
  if (!text) return
  // 只有复制出口把引用源码展开为资料当前原文，存储内容与编辑器源码保持不变。
  const ok = await writeClipboard(resolvePromptText(text, store.assetLookup.value))
  notify(ok ? '已复制到剪贴板' : '复制失败', ok ? 'success' : 'error')
}

/** 行内「更多 → 复制全文」：先捕获当前行再关菜单，避免 computed/ref 被清空后取不到内容 */
function copyMenuEntry(entry: PromptEntry | null): void {
  if (!entry) return
  closeMenu()
  void copyText(entry.content)
}

// ——— 快捷短语桥 ———

const bridgeOpen = ref(false)
const bridgeMode = ref<'insert' | 'save'>('insert')
type PhraseTarget = 'record' | 'edit'
const phraseTarget = ref<PhraseTarget>('record')
const selectedText = ref('')
function editorOfTarget(target: PhraseTarget): { value: InstanceType<typeof PromptEditor> | null } {
  return target === 'record' ? recordEditorRef : editEditorRef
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
  if (phraseTarget.value === 'record') record.content += text
  else editForm.content += text
}

// ——— 任务编辑（弹层） ———

const taskOpen = ref(false)
const taskSaving = ref(false)
const statusSaving = ref(false)
const taskForm = reactive({
  title: '',
  description: '',
  kind: 'task' as TaskKind,
  moduleId: '',
  status: 'pending' as WorkStatus,
  priority: 2 as Priority,
  endAt: ''
})
function startEditTask(): void {
  closeMenu()
  const t = task.value
  if (!t) return
  Object.assign(taskForm, {
    title: t.title,
    description: t.description,
    kind: t.kind,
    moduleId: t.moduleId ?? '',
    status: t.status,
    priority: t.priority,
    endAt: tsToDateInput(t.endAt)
  })
  taskOpen.value = true
}
function setTaskKind(value: string | number): void {
  taskForm.kind = String(value) as TaskKind
}
function setTaskPriority(value: string | number): void {
  taskForm.priority = Number(value) as Priority
}
function setTaskModule(value: string | number): void {
  taskForm.moduleId = String(value)
}
function taskDraftOf(t: ProjectTask, overrides: Partial<ProjectTaskDraft> = {}): ProjectTaskDraft {
  return {
    projectId: t.projectId,
    moduleId: t.moduleId,
    title: t.title,
    description: t.description,
    kind: t.kind,
    status: t.status,
    priority: t.priority,
    progress: t.progress,
    startAt: t.startAt,
    endAt: t.endAt,
    actualStartAt: t.actualStartAt,
    actualEndAt: t.actualEndAt,
    sortOrder: t.sortOrder,
    ...overrides
  }
}
async function submitTask(): Promise<void> {
  const t = task.value
  if (!t || taskSaving.value) return
  taskSaving.value = true
  try {
    const draft = taskDraftOf(t, {
      title: taskForm.title.trim(),
      description: taskForm.description,
      kind: taskForm.kind,
      moduleId: taskForm.moduleId || null,
      status: taskForm.status,
      priority: taskForm.priority,
      endAt: dateInputToTs(taskForm.endAt)
    })
    const res = await store.updateTask(t.id, draft)
    if (res.ok) {
      notify('任务已保存')
      taskOpen.value = false
    } else notify(res.error ?? '保存失败', 'error')
  } finally {
    taskSaving.value = false
  }
}
async function changeTaskStatus(next: WorkStatus): Promise<void> {
  const t = task.value
  if (!t || next === t.status || statusSaving.value) return
  statusSaving.value = true
  try {
    const res = await store.updateTask(t.id, taskDraftOf(t, { status: next }))
    if (!res.ok) notify(res.error ?? '状态更新失败', 'error')
  } finally {
    statusSaving.value = false
  }
}

watch(
  () => task.value?.id,
  async (id) => {
    editingId.value = null
    expandedId.value = null
    recordOpen.value = false
    recordFull.value = false
    openMenu.value = null
    promptTrashView.value = false
    trashedEntries.value = []
    flushDraftSave()
    // 关键：切换/进入任务时把提示词载入 store（否则列表恒为空，首次保存后才“冒出来”）
    await store.selectTask(id ?? null)
    if (id) restoreDraft(id)
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  flushDraftSave()
})
usePageLifecycle({
  onActivate: async () => {
    if (props.taskId) await store.selectTask(props.taskId)
  },
  onDeactivate: () => flushDraftSave()
})
</script>

<template>
  <div v-if="!task" class="tk-empty" style="padding-top: 80px">
    任务不存在或已被移出当前视图。
    <div style="margin-top: 12px"><button class="tk-btn sm" @click="emit('back')">返回上一页</button></div>
  </div>

  <div v-else class="tk-detail">
    <!-- 任务信息头：标题 + 进度（推导）+ 状态；meta 行放项目 / 模块 / 优先级 / 截止 / 计数 -->
    <div class="tk-head">
      <div class="tk-head-icon">{{ task.title.slice(0, 2) }}</div>
      <div class="tk-head-main">
        <div class="tk-head-title-row">
          <h2><span class="tk-seq" :title="`本项目的第 ${task.seq} 个任务`">#{{ task.seq }}</span>{{ task.title }}</h2>
          <span class="tk-progress" :title="`进度由任务状态推导（${WORK_STATUS_LABELS[task.status]}）`">
            <i :style="{ width: derivedProgress + '%' }" />
          </span>
          <span class="tk-progress-num">{{ derivedProgress }}%</span>
        </div>
        <div class="tk-head-meta">
          <button v-if="!unbound" class="tk-project-link" title="返回项目详情" @click="openProject">
            <UIcon name="i-heroicons-folder" :size="13" />{{ project?.name ?? '未知项目' }}
          </button>
          <span v-else><UIcon name="i-heroicons-folder" :size="13" />未绑定项目</span>
          <AppSelect
            v-if="!unbound"
            :model-value="task.moduleId ?? ''"
            :options="moduleOptions"
            size="sm"
            class="tk-module-select !w-[128px] shrink-0"
            :disabled="moduleSaving"
            aria-label="归属模块"
            @update:model-value="setModule"
          />
          <span class="pd-badge sm" :class="taskKindTone(task.kind)">
            <UIcon :name="TASK_KIND_ICONS[task.kind]" :size="11" />{{ TASK_KIND_LABELS[task.kind] }}
          </span>
          <span><UIcon name="i-heroicons-flag" :size="13" />优先级 {{ PRIORITY_LABELS[task.priority] }}</span>
          <span><UIcon name="i-heroicons-clock" :size="13" />截止 {{ formatDate(task.endAt) }}</span>
          <span><UIcon name="i-heroicons-document-text" :size="13" />{{ entries.length }} 条提示词</span>
          <span class="tk-short-id" :title="`任务 ID：${task.id}`">{{ shortId(task.id) }}</span>
          <span v-if="task.description" class="tk-head-desc">{{ task.description }}</span>
        </div>
      </div>
      <div class="tk-head-actions">
        <div class="tk-seg" role="group" aria-label="任务状态">
          <button
            v-for="o in WORK_STATUS_OPTIONS"
            :key="o.value"
            :class="{ active: task.status === o.value }"
            :aria-pressed="task.status === o.value"
            @click="changeTaskStatus(o.value)"
          >
            {{ o.label }}
          </button>
        </div>
        <div class="tk-menu-wrap">
          <button
            class="tk-icon-btn tk-menu-trigger"
            :class="{ active: openMenu === 'head' }"
            title="更多操作"
            aria-haspopup="menu"
            @click.stop="toggleMenu('head')"
          >
            <UIcon name="i-heroicons-ellipsis-horizontal" :size="16" />
          </button>
          <div v-if="openMenu === 'head'" class="tk-menu" role="menu">
            <button class="tk-menu-item" role="menuitem" @click="startEditTask">
              <UIcon name="i-heroicons-pencil-square" :size="13" />编辑任务
            </button>
            <button class="tk-menu-item" role="menuitem" @click="closeMenu(); toggleFull()">
              <UIcon :name="recordFull ? 'i-heroicons-arrows-pointing-in' : 'i-heroicons-arrows-pointing-out'" :size="13" />
              {{ recordFull ? '退出全屏' : '编辑器全屏' }}
            </button>
            <button class="tk-menu-item danger" role="menuitem" @click="requestDeleteTask">
              <UIcon name="i-heroicons-trash" :size="13" />删除任务
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- 提示词：吸顶记录条 + 搜索排序 + 列表 -->
    <section class="tk-pane tk-rec-pane">
      <div class="tk-pane-head">
        <h3>提示词</h3>
        <div class="tk-pane-head-right">
          <span v-if="!promptTrashView">{{ visibleEntries.length }} / {{ entries.length }} 条</span>
          <span v-else>{{ trashedEntries.length }} 条</span>
          <button class="tk-btn sm" type="button" @click="togglePromptTrash">
            <UIcon :name="promptTrashView ? 'i-heroicons-arrow-uturn-left' : 'i-heroicons-trash'" :size="12" />
            {{ promptTrashView ? '返回列表' : '回收站' }}
          </button>
          <button v-if="!promptTrashView" class="tk-btn primary sm" type="button" @click="openRecord()">
            <UIcon name="i-heroicons-plus" :size="12" />记录一条
          </button>
        </div>
      </div>

      <template v-if="!promptTrashView">

      <!-- 记录条：折叠一行占位，展开才是编辑器；高度可拖拽，支持全屏 -->
      <div
        class="tk-rec"
        :class="{ 'is-open': recordOpen, 'is-full': recordFull }"
        :style="recordOpen && !recordFull ? { height: editorHeight + 'px' } : undefined"
      >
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
            :asset-lookup="assetLookup"
            :scope="unbound ? 'public' : 'project'"
            placeholder="粘贴一段提示词，或直接输入。首行会自动成为标题（可改）。"
            :status="recordSaving ? '保存中…' : '草稿自动保留'"
            :show-save="false"
            @save="submitRecord"
            @asset-used="(id) => store.bumpAssetUse(id)"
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
            <AppSelect v-model="record.type" :options="CHANGE_TYPE_OPTIONS" size="sm" class="tk-rec-type !w-[104px] shrink-0" />
            <span class="tk-rec-hint">{{ recordTitleHint }}</span>
            <div class="tk-rec-btns">
              <button class="tk-btn sm" type="button" title="全屏编辑（Esc 退出）" @click="toggleFull">
                {{ recordFull ? '退出全屏' : '全屏' }}
              </button>
              <button class="tk-btn sm" @click="closeRecord">收起</button>
              <button
                class="tk-btn primary sm"
                type="button"
                :disabled="recordSaving || recordJustOpened || !record.content.trim()"
                @click="submitRecord"
              >
                保存并记录
              </button>
            </div>
          </div>
        </div>
      </div>
      <div
        v-if="recordOpen && !recordFull"
        class="tk-rec-resizer"
        title="拖动调整编辑器高度"
        @mousedown.prevent="startResize"
      >
        <i />
      </div>

      <div class="tk-rec-tools">
        <input v-model="query" class="tk-input" placeholder="搜索内容 / 标题 / 分类 / 序号…" />
        <div class="tk-seg" role="group" aria-label="排序方式">
          <button
            v-for="o in ENTRY_SORT_OPTIONS"
            :key="o.value"
            :class="{ active: sortBy === o.value }"
            :aria-pressed="sortBy === o.value"
            @click="sortBy = o.value"
          >
            {{ o.label }}
          </button>
        </div>
      </div>

      <div class="tk-rec-list" tabindex="0" @keydown="onRecordKeydown">
        <div
          v-for="e in visibleEntries"
          :key="e.id"
          class="tk-rec-row"
          :class="{
            'is-active': activeId === e.id,
            'is-expanded': expandedId === e.id,
            'is-editing': editingId === e.id,
            'is-completed': e.isCompleted,
            'is-menu': openMenu === e.id
          }"
          :data-entry="e.id"
          @click="activeId = e.id"
        >
          <div class="tk-rec-head" @dblclick.stop="toggleExpand(e)">
            <input
              class="tk-rec-check"
              type="checkbox"
              :checked="e.isCompleted"
              :disabled="completionPending.has(e.id)"
              :aria-label="`${e.isCompleted ? '取消完成' : '标记完成'}：${e.title || '未命名提示词'}`"
              :title="e.isCompleted ? '取消完成' : '标记为已完成'"
              @click.prevent.stop="toggleEntryCompleted(e)"
              @dblclick.stop
              @keydown.stop
            />
            <span class="tk-rec-ver">#{{ e.index }}</span>
            <span
              class="tk-rec-title tk-rec-title-short"
              :class="{ 'is-untitled': !e.title }"
              :title="e.title || '未命名提示词'"
            >{{ shortTitle(e.title) }}</span>
            <div class="tk-rec-acts">
              <button class="tk-btn ghost xs" @click.stop="toggleExpand(e)">
                {{ expandedId === e.id ? '收起' : '展开全文' }}
              </button>
              <button
                v-if="expandedId === e.id || editingId === e.id"
                class="tk-btn ghost xs"
                title="全选当前提示词"
                @click.stop="selectEntry(e)"
              >
                全选
              </button>
              <button class="tk-btn ghost xs" title="复制全文" @click.stop="copyText(e.content)">
                <UIcon name="i-heroicons-clipboard" :size="12" />复制
              </button>
              <button class="tk-btn ghost xs" title="编辑当前提示词" @click.stop="startEditEntry(e)">
                <UIcon name="i-heroicons-pencil" :size="12" />编辑
              </button>
              <button
                class="tk-icon-btn sm tk-menu-trigger"
                :class="{ active: openMenu === e.id }"
                title="更多操作"
                aria-haspopup="menu"
                @click.stop="toggleRowMenu(e, $event)"
              >
                <UIcon name="i-heroicons-ellipsis-horizontal" :size="15" />
              </button>
            </div>
            <div class="tk-rec-info">
              <span v-if="e.isCompleted" class="tk-rec-done">已完成</span>
              <span class="tk-rec-cat">{{ CHANGE_TYPE_LABELS[e.type] }}</span>
              <span class="tk-rec-len" :class="{ 'is-long': e.length > 20000 }">{{ formatLength(e.length) }}</span>
              <span class="tk-rec-time">{{ formatDateTime(e.createdAt) }}</span>
            </div>
          </div>

          <div v-if="expandedId !== e.id && editingId !== e.id" class="tk-rec-sum">
            <PromptContent v-if="e.content" :text="e.content" :lookup="assetLookup" mode="summary" />
            <template v-else>（空内容）</template>
          </div>

          <div
            v-if="expandedId === e.id && editingId !== e.id"
            class="tk-full"
            :data-entry="e.id"
            tabindex="0"
            :data-ver="'#' + e.index"
          >
            <PromptContent v-if="e.content" :text="e.content" :lookup="assetLookup" />
            <template v-else>（空内容）</template>
          </div>

          <div v-if="editingId === e.id" class="tk-rec-edit">
            <PromptEditor
              :ref="setEditEditorRef"
              v-model="editForm.content"
              :font-size="editorFontSize"
              :assets="mentionAssets"
              :asset-lookup="assetLookup"
              :scope="unbound ? 'public' : 'project'"
              placeholder="记录结论、原因或最终确认的方案…"
              :status="editSaving ? '保存中…' : '编辑中'"
              :show-save="false"
              @save="submitEntryEdit"
              @asset-used="(id) => store.bumpAssetUse(id)"
              @font-resize="stepFontSize"
              @open-phrases="openBridge('insert', 'edit')"
            />
            <div class="tk-rec-meta">
              <input v-model="editForm.title" class="tk-input" placeholder="标题（可留空）" maxlength="200" />
              <AppSelect v-model="editForm.type" :options="CHANGE_TYPE_OPTIONS" size="sm" class="tk-rec-type !w-[104px] shrink-0" />
              <span class="tk-rec-hint">编辑中 · 修改后点右侧保存</span>
              <div class="tk-rec-btns">
                <button class="tk-btn sm" type="button" @click="cancelEditEntry">取消</button>
                <button class="tk-btn primary sm" type="button" :disabled="editSaving" @click="submitEntryEdit">
                  保存
                </button>
              </div>
            </div>
          </div>
        </div>

        <div v-if="!visibleEntries.length" class="tk-empty" style="padding: 34px 12px">
          {{ query ? '没有匹配的提示词' : '还没有提示词，点上方「记录一条」开始。' }}
        </div>
      </div>

      <div class="tk-pane-foot">
        划选任意文字即浮出「插入 ↑」 · 双击行头或「展开全文」看全 · ↑↓ 选择 · Enter 复制 · I 插入片段 · E 编辑 · 拖动记录条下沿改高度
      </div>
      </template>

      <div v-else class="tk-rec-list">
        <div
          v-for="p in trashedEntries"
          :key="p.id"
          class="tk-rec-row"
          :class="{ 'is-completed': p.isCompleted }"
        >
          <div class="tk-rec-head">
            <span
              class="tk-rec-title tk-rec-title-short"
              :class="{ 'is-untitled': !p.title }"
              :title="p.title || '未命名提示词'"
            >{{ shortTitle(p.title) }}</span>
            <span v-if="p.isCompleted" class="tk-rec-done">已完成</span>
            <span class="tk-rec-cat">{{ p.taskTitle || '任务' }}</span>
            <span class="tk-rec-time">{{ p.deletedAt ? formatDateTime(p.deletedAt) : '' }}</span>
            <div class="tk-rec-acts">
              <button class="tk-btn ghost xs" @click="restoreTrashPrompt(p)">恢复</button>
              <button
                class="tk-btn ghost xs"
                :style="{ color: 'var(--ds-rose)' }"
                @click="askPurgePrompt(p)"
              >
                彻底删除
              </button>
            </div>
          </div>
        </div>
        <div v-if="trashLoading" class="tk-empty" style="padding: 34px 12px">正在读取回收站…</div>
        <div v-else-if="!trashedEntries.length" class="tk-empty" style="padding: 34px 12px">
          提示词回收站为空；删除的提示词会先到这里，可恢复。
        </div>
      </div>
    </section>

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
        <div class="tk-field">
          <label>任务类型</label>
          <TaskChips
            :model-value="taskForm.kind"
            :options="TASK_KIND_OPTIONS"
            aria-label="任务类型"
            @update:model-value="setTaskKind"
          />
        </div>
        <div class="tk-form-row">
          <div class="tk-field">
            <label>状态</label>
            <AppSelect v-model="taskForm.status" :options="WORK_STATUS_OPTIONS" />
          </div>
          <div class="tk-field">
            <label>截止日期</label>
            <input v-model="taskForm.endAt" type="date" class="tk-input" />
          </div>
        </div>
        <div class="tk-field">
          <label>优先级</label>
          <TaskChips
            :model-value="taskForm.priority"
            :options="PRIORITY_CHIP_OPTIONS"
            aria-label="优先级"
            @update:model-value="setTaskPriority"
          />
        </div>
        <div class="tk-field">
          <label>归属模块</label>
          <TaskChips
            :model-value="taskForm.moduleId"
            :options="moduleOptions"
            aria-label="归属模块"
            @update:model-value="setTaskModule"
          />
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
      title="删除提示词"
      :message="`「${pendingRemove?.title || '未命名提示词'}」会移入提示词回收站，可在回收站恢复。确定继续吗？`"
      confirm-text="移入回收站"
      danger
      :loading="removing"
      @close="pendingRemove = null"
      @confirm="confirmRemovePrompt"
    />
    <ProjectConfirmDialog
      :open="!!pendingPurgePrompt"
      title="彻底删除提示词"
      :message="`「${pendingPurgePrompt?.title || '未命名提示词'}」将从数据库永久移除，不可恢复。确定继续吗？`"
      confirm-text="彻底删除"
      danger
      :loading="purgingPrompt"
      @close="pendingPurgePrompt = null"
      @confirm="confirmPurgePrompt"
    />
    <ProjectConfirmDialog
      :open="taskDeleteOpen"
      title="删除任务"
      :message="`「${task?.title ?? ''}」会移入项目回收站，任务下的提示词一并隐藏，可在回收站恢复。确定继续吗？`"
      confirm-text="移入回收站"
      danger
      :loading="taskDeleting"
      @close="taskDeleteOpen = false"
      @confirm="confirmDeleteTask"
    />

    <!-- 行内菜单：Teleport 到 body + fixed，避免被列表滚动容器裁剪 -->
    <Teleport to="body">
      <div
        v-if="openMenu && openMenu !== 'head' && menuEntry"
        class="tk-menu tk-menu-fixed"
        :style="{ left: menuPos.left + 'px', top: menuPos.top + 'px' }"
        role="menu"
      >
        <button class="tk-menu-item" role="menuitem" @click.stop="insertEntry(menuEntry)">
          <UIcon name="i-heroicons-arrow-up-tray" :size="13" />插入到记录条
        </button>
        <button class="tk-menu-item" role="menuitem" @click.stop="copyMenuEntry(menuEntry)">
          <UIcon name="i-heroicons-clipboard" :size="13" />复制全文
        </button>
        <button class="tk-menu-item" role="menuitem" @click.stop="startEditEntry(menuEntry)">
          <UIcon name="i-heroicons-pencil" :size="13" />编辑
        </button>
        <button class="tk-menu-item" role="menuitem" @click.stop="duplicateEntry(menuEntry)">
          <UIcon name="i-heroicons-document-duplicate" :size="13" />另存为新记录
        </button>
        <button class="tk-menu-item danger" role="menuitem" @click.stop="requestRemove(menuEntry)">
          <UIcon name="i-heroicons-trash" :size="13" />删除
        </button>
      </div>
    </Teleport>

    <!-- 加入资料：内联气泡，不跳转页面 -->
    <Teleport to="body">
      <div v-if="saveAssetOpen" class="tk-asset-pop">
        <div class="tk-asset-pop-head">
          <UIcon name="i-heroicons-document-plus" :size="14" />
          <b>加入资料库</b>
          <button class="tk-icon-btn sm" title="关闭" @click="saveAssetOpen = false">
            <UIcon name="i-heroicons-x-mark" :size="14" />
          </button>
        </div>
        <div class="tk-asset-pop-body">
          <label>名称</label>
          <input v-model="assetForm.label" class="tk-input" maxlength="200" />
          <label>分类</label>
          <AppSelect v-model="assetForm.category" :options="ASSET_CATEGORY_OPTIONS" size="sm" />
          <label>正文</label>
          <textarea v-model="assetForm.content" class="tk-textarea" rows="5" />
        </div>
        <div class="tk-asset-pop-foot">
          <button class="tk-btn sm" type="button" @click="saveAssetOpen = false">取消</button>
          <button
            class="tk-btn primary sm"
            type="button"
            :disabled="assetSaving || !assetForm.label.trim() || !assetForm.content.trim()"
            @click="submitAsset"
          >
            保存
          </button>
        </div>
      </div>
    </Teleport>

    <!-- 选中片段后浮出的插入按钮 -->
    <Teleport to="body">
      <div
        v-if="selVisible"
        class="tk-sel-actions"
        :style="{ left: selPos.x + 'px', top: selPos.y + 'px' }"
      >
        <button
          class="tk-sel-btn"
          title="插入到上方记录条的光标处"
          @mousedown.prevent
          @click="insertSelection"
        >
           插入 ↑ {{ selCount }}
        </button>
        <button
          class="tk-sel-btn is-ghost"
          title="把这段文字存成资料，之后在编辑器输入 @ 就能引入"
          @mousedown.prevent
          @click="openSaveAsset"
        >
          加入资料库
        </button>
      </div>
    </Teleport>
  </div>
</template>
