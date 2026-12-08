<script setup lang="ts">
/**
 * 任务详情（工作项层已扁平化，2026-12-08）。
 *
 * 结构：任务 → 提示词（一对多），任务可选归属「模块」。
 * 页面只做两件事：记录一条提示词、快速翻找/复制/插入历史提示词。
 *
 * 两种布局（偏好存 localStorage）：
 *   - 列表模式：记录条（折叠一行 / 展开编辑器）+ 搜索排序 + 提示词列表。
 *   - 聚焦编辑：记录条撑满主区域，提示词列表收成折叠栏（默认收起）。
 *
 * 提示词交互（沿用 v2.2）：
 *   - 列表行摘要即可划选，选中后浮出「插入 ↑ N」按钮（按钮在选区上方），插入到记录条光标处；
 *   - 行内「编辑」就地展开编辑器；「展开全文」看完整内容；「删除」二次确认；
 *   - 键盘 ↑↓ 选择、Enter 复制、I 插入片段、E 编辑、Del 删除。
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
  PRIORITY_SELECT_OPTIONS,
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
  ProjectPrompt,
  ProjectTaskDraft,
  ProjectPromptDraft,
  ProjectPromptPatch,
  WorkStatus,
  Priority,
  ChangeType
} from '../../../../shared/types/project'

const emit = defineEmits<{ back: [] }>()
const props = defineProps<{ taskId: string }>()

const store = useProjectStore()
const { notify } = useToast()
const router = useRouter()

/** 点击项目名 → 返回该项目详情界面 */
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
/** @ 候选：绑定项目取该项目资料；未绑定取公共资料 */
const mentionAssets = computed(() =>
  unbound.value
    ? store.publicAssets.value
    : store.assets.value.filter((a) => a.projectId === task.value?.projectId)
)

// ——— 模块 ———

const projectModules = computed(() => store.projectModules.value)
const moduleOptions = computed(() => [
  { value: '', label: '未归属模块' },
  ...projectModules.value.map((m) => ({ value: m.id, label: m.name }))
])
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
    notify(res.ok ? `模块已切换为「${next ? currentModule.value?.name ?? '未知模块' : '未归属'}」` : res.error ?? '操作失败', res.ok ? 'success' : 'error')
  } finally {
    moduleSaving.value = false
  }
}

// ——— 布局：列表模式 ↔ 聚焦编辑 ———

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
      return { mode: p.mode === 'focus' ? 'focus' : 'list', listOpen: p.listOpen === true }
    }
  } catch {
    // 忽略
  }
  return { mode: 'list', listOpen: false }
}
const initialLayout = readLayoutPref()
const layoutMode = ref<LayoutMode>(initialLayout.mode)
const listOpen = ref(initialLayout.listOpen)
const isFocus = computed(() => layoutMode.value === 'focus')
function persistLayoutPref(): void {
  try {
    window.localStorage.setItem(
      LAYOUT_PREF_KEY,
      JSON.stringify({ mode: layoutMode.value, listOpen: listOpen.value })
    )
  } catch {
    // 忽略
  }
}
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

// ——— 提示词编辑器字号（Ctrl / ⌘ + 滚轮，localStorage 记忆） ———

const EDITOR_FONT_KEY = 'xxdl-tools:prompt-editor-font'
const EDITOR_FONT_MIN = 11
const EDITOR_FONT_MAX = 22
const EDITOR_FONT_DEFAULT = 13
function readEditorFont(): number {
  try {
    const n = Number(window.localStorage.getItem(EDITOR_FONT_KEY))
    if (Number.isFinite(n) && n >= EDITOR_FONT_MIN && n <= EDITOR_FONT_MAX) return n
  } catch {
    // 忽略
  }
  return EDITOR_FONT_DEFAULT
}
const editorFontSize = ref(readEditorFont())
function persistEditorFont(): void {
  try {
    window.localStorage.setItem(EDITOR_FONT_KEY, String(editorFontSize.value))
  } catch {
    // 忽略
  }
}
function stepFontSize(delta: number): void {
  const next = Math.min(EDITOR_FONT_MAX, Math.max(EDITOR_FONT_MIN, editorFontSize.value + delta))
  if (next === editorFontSize.value) return
  editorFontSize.value = next
  persistEditorFont()
}

// ——— 提示词数据 ———

interface PromptEntry {
  id: string
  /** 展示序号：按时间正序编号，列表里显示 #N */
  index: number
  title: string
  content: string
  type: ChangeType
  createdAt: number
  length: number
  summary: string
  hay: string
}

const SUMMARY_MAX = 200

function summaryOf(text: string): string {
  if (!text) return ''
  const flat = text
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/\r?\n+/g, ' ⏎ ')
    .trim()
  return flat.length > SUMMARY_MAX ? flat.slice(0, SUMMARY_MAX) + '…' : flat
}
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
function entryOf(p: ProjectPrompt, index: number): PromptEntry {
  return {
    id: p.id,
    index,
    title: p.title,
    content: p.content,
    type: p.type,
    createdAt: p.createdAt,
    length: p.content.length,
    summary: summaryOf(p.content),
    hay: `${p.title} ${p.content} ${CHANGE_TYPE_LABELS[p.type]} #${index}`.toLowerCase()
  }
}

/** 按创建时间正序编号，列表默认按最新在前展示 */
const entries = computed<PromptEntry[]>(() => {
  const sorted = [...store.prompts.value].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt || a.id.localeCompare(b.id)
  )
  return sorted.map((p, i) => entryOf(p, i + 1))
})

const query = ref('')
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
  if (sortBy.value === 'oldest') arr.sort((a, b) => a.createdAt - b.createdAt || a.index - b.index)
  else if (sortBy.value === 'type')
    arr.sort((a, b) => a.type.localeCompare(b.type) || b.createdAt - a.createdAt)
  else arr.sort((a, b) => b.createdAt - a.createdAt || b.index - a.index)
  return arr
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

// ——— 记录条 ———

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
  recordOpen.value = true
  if (focus) void nextTick(() => recordEditorRef.value?.focus())
}
function closeRecord(): void {
  flushDraftSave()
  recordOpen.value = false
  if (isFocus.value) {
    layoutMode.value = 'list'
    persistLayoutPref()
  }
}

async function submitRecord(): Promise<void> {
  const t = task.value
  if (!t || recordSaving.value) return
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
  editingId.value = e.id
  expandedId.value = null
  activeId.value = e.id
  Object.assign(editForm, { title: e.title, content: e.content, type: e.type })
  void nextTick(() => editEditorRef.value?.focus())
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

// ——— 删除 ———

const pendingRemove = ref<ProjectPrompt | null>(null)
const removing = ref(false)
function requestRemove(e: PromptEntry): void {
  pendingRemove.value = promptOf(e.id)
}
async function confirmRemovePrompt(): Promise<void> {
  const p = pendingRemove.value
  if (!p || removing.value) return
  removing.value = true
  try {
    const res = await store.deletePrompt(p.id)
    if (res.ok) {
      notify('提示词已删除')
      if (editingId.value === p.id) editingId.value = null
      if (expandedId.value === p.id) expandedId.value = null
      pendingRemove.value = null
    } else notify(res.error ?? '删除失败', 'error')
  } finally {
    removing.value = false
  }
}

// ——— 选中片段 → 插入到记录条 ———

const selVisible = ref(false)
const selText = ref('')
const selVer = ref('')
const selPos = reactive({ x: 0, y: 0 })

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
    selText.value = text
    selVer.value = label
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
function onDocMouseUp(): void {
  readSelection()
}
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

function insertSnippet(raw: string, label = ''): void {
  const text = raw.replace(/^\s+|\s+$/g, '')
  if (!text) return
  openRecord(true)
  void nextTick(() => {
    const ed = recordEditorRef.value
    // 原样插入，不额外补换行
    if (ed) ed.insertText(text)
    else record.content += text
    notify(`已插入 ${text.length} 字符${label ? ` · ${label}` : ''}`)
  })
}
function insertSelection(): void {
  insertSnippet(selText.value, selVer.value ? `来自 ${selVer.value}` : '片段')
  selVisible.value = false
}
function insertEntry(e: PromptEntry): void {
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

async function copyText(text: string): Promise<void> {
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    notify('已复制到剪贴板')
  } catch {
    notify('复制失败', 'error')
  }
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
  status: 'pending' as WorkStatus,
  priority: 2 as Priority,
  endAt: ''
})
function startEditTask(): void {
  const t = task.value
  if (!t) return
  Object.assign(taskForm, {
    title: t.title,
    description: t.description,
    status: t.status,
    priority: t.priority,
    endAt: tsToDateInput(t.endAt)
  })
  taskOpen.value = true
}
async function submitTask(): Promise<void> {
  const t = task.value
  if (!t || taskSaving.value) return
  taskSaving.value = true
  try {
    const draft: ProjectTaskDraft = {
      projectId: t.projectId,
      moduleId: t.moduleId,
      title: taskForm.title.trim(),
      description: taskForm.description,
      status: taskForm.status,
      priority: taskForm.priority,
      progress: t.progress,
      startAt: t.startAt,
      endAt: dateInputToTs(taskForm.endAt),
      actualStartAt: t.actualStartAt,
      actualEndAt: t.actualEndAt,
      sortOrder: t.sortOrder
    }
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
    const draft: ProjectTaskDraft = {
      projectId: t.projectId,
      moduleId: t.moduleId,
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
    if (!res.ok) notify(res.error ?? '状态更新失败', 'error')
  } finally {
    statusSaving.value = false
  }
}

/** 切换任务时收起展开/编辑态，草稿按任务落盘与恢复 */
watch(
  () => task.value?.id,
  (id) => {
    editingId.value = null
    expandedId.value = null
    recordOpen.value = false
    flushDraftSave()
    if (id) restoreDraft(id)
    if (isFocus.value) void nextTick(() => openRecord(false))
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  flushDraftSave()
})
</script>

<template>
  <div v-if="!task" class="tk-empty" style="padding-top: 80px">
    任务不存在或已被移出当前视图。
    <div style="margin-top: 12px"><button class="tk-btn sm" @click="emit('back')">返回上一页</button></div>
  </div>

  <div v-else class="tk-detail">
    <!-- 任务信息头：项目 / 模块 / 状态 / 提示词计数 -->
    <div class="tk-head">
      <div class="tk-head-icon">{{ task.title.slice(0, 2) }}</div>
      <div class="tk-head-main">
        <div class="tk-head-title-row">
          <h2>{{ task.title }}</h2>
          <span class="tk-badge" :class="'tk-s-' + task.status">{{ WORK_STATUS_LABELS[task.status] }}</span>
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
        </div>
        <div class="tk-head-meta">
          <button v-if="!unbound" class="tk-project-link" title="返回项目详情" @click="openProject">
            <UIcon name="i-heroicons-folder" :size="13" />{{ project?.name ?? '未知项目' }}
          </button>
          <span v-else><UIcon name="i-heroicons-folder" :size="13" />未绑定项目</span>
          <span><UIcon name="i-heroicons-flag" :size="13" />优先级 {{ PRIORITY_LABELS[task.priority] }}</span>
          <span><UIcon name="i-heroicons-clock" :size="13" />截止 {{ formatDate(task.endAt) }}</span>
          <span><UIcon name="i-heroicons-document-text" :size="13" />{{ entries.length }} 条提示词</span>
          <span v-if="task.description" class="tk-head-desc">{{ task.description }}</span>
        </div>
      </div>
      <div class="tk-head-actions">
        <div class="tk-mode-switch" role="group" aria-label="布局模式">
          <button
            :class="{ active: !isFocus }"
            title="记录条 + 提示词列表，适合翻找"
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
          <div class="tk-seg" role="group" aria-label="任务状态">
            <button
              v-for="o in WORK_STATUS_OPTIONS"
              :key="o.value"
              :class="{ active: task.status === o.value }"
              :aria-pressed="task.status === o.value"
              :disabled="statusSaving"
              @click="changeTaskStatus(o.value)"
            >
              {{ o.label }}
            </button>
          </div>
        </template>
      </div>
    </div>

    <!-- 提示词：记录条 + 搜索 + 列表（单栏） -->
    <div class="tk-grid" :class="{ 'is-focus': isFocus }">
      <section class="tk-pane tk-rec-pane" :class="{ 'is-focus': isFocus }">
        <div class="tk-pane-head">
          <h3>提示词</h3>
          <div class="tk-pane-head-right">
            <span>{{ visibleEntries.length }} / {{ entries.length }} 条</span>
            <button class="tk-btn primary sm" @click="openRecord()">
              <UIcon name="i-heroicons-plus" :size="12" />记录一条
            </button>
          </div>
        </div>

        <!-- 记录条：折叠一行占位，展开才是编辑器 -->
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
              <AppSelect v-model="record.type" :options="CHANGE_TYPE_OPTIONS" size="sm" class="tk-rec-type" />
              <span class="tk-rec-hint">{{ recordTitleHint }}</span>
              <div class="tk-rec-btns">
                <button class="tk-btn sm" @click="closeRecord">收起</button>
                <button class="tk-btn primary sm" :disabled="recordSaving" @click="submitRecord">保存并记录</button>
              </div>
            </div>
          </div>
        </div>

        <button v-if="isFocus" class="tk-rec-toggle" :class="{ open: listOpen }" @click="toggleList">
          <UIcon :name="listOpen ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-right'" :size="14" />
          <span class="tk-rec-toggle-title">提示词列表 · {{ visibleEntries.length }} 条</span>
          <span class="tk-rec-toggle-action">{{ listOpen ? '收起' : '展开' }}</span>
        </button>

        <div v-show="!isFocus || listOpen" class="tk-rec-list-wrap">
          <div class="tk-rec-tools">
            <input v-model="query" class="tk-input" placeholder="搜索内容 / 标题 / 分类…" />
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
                'is-editing': editingId === e.id
              }"
              :data-entry="e.id"
              @click="activeId = e.id"
            >
              <div class="tk-rec-head" @dblclick.stop="toggleExpand(e)">
                <span class="tk-rec-ver">#{{ e.index }}</span>
                <span class="tk-rec-title" :class="{ 'is-untitled': !e.title }">{{ e.title || '未命名提示词' }}</span>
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
                  <button class="tk-btn ghost xs danger" @click.stop="requestRemove(e)">删除</button>
                </div>
              </div>

              <div v-if="expandedId !== e.id && editingId !== e.id" class="tk-rec-sum">
                {{ e.summary || '（空内容）' }}
              </div>

              <div
                v-if="expandedId === e.id && editingId !== e.id"
                class="tk-full"
                :data-ver="'#' + e.index"
              >{{ e.content || '（空内容）' }}</div>

              <div v-if="editingId === e.id" class="tk-rec-edit">
                <div class="tk-rec-edit-meta">
                  <input v-model="editForm.title" class="tk-input" placeholder="标题（可留空）" maxlength="200" />
                  <AppSelect v-model="editForm.type" :options="CHANGE_TYPE_OPTIONS" size="sm" class="tk-rec-edit-type" />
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
                <div class="tk-rec-edit-acts">
                  <button class="tk-btn sm" @click="cancelEditEntry">取消</button>
                  <button class="tk-btn primary sm" :disabled="editSaving" @click="submitEntryEdit">保存</button>
                </div>
              </div>
            </div>

            <div v-if="!visibleEntries.length" class="tk-empty" style="padding: 34px 12px">
              {{ query ? '没有匹配的提示词' : '还没有提示词，点上方「记录一条」开始。' }}
            </div>
          </div>
        </div>

        <div class="tk-pane-foot">
          直接划选任意文字即浮出「插入 ↑」 · 双击行头或点「展开全文」看全 · ↑↓ 选择 · Enter 复制 · I 插入片段 · E 编辑
        </div>
      </section>
    </div>

    <!-- 任务编辑弹层 -->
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
            <AppSelect v-model="taskForm.status" :options="WORK_STATUS_OPTIONS" />
          </div>
          <div class="tk-field">
            <label>优先级</label>
            <AppSelect v-model="taskForm.priority" :options="PRIORITY_SELECT_OPTIONS" />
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
      title="删除提示词"
      :message="`「${pendingRemove?.title || '未命名提示词'}」是核心提示词资产，删除后会永久移除、不可恢复。确定继续吗？`"
      confirm-text="确认删除"
      danger
      :loading="removing"
      @close="pendingRemove = null"
      @confirm="confirmRemovePrompt"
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
