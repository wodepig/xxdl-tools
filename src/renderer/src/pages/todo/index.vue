<script setup lang="ts">
/**
 * 工作台「待办」页（2026-12-09 第二版）。
 *
 * 列表 + 看板双视图：
 *  - 列表按截止状态分组（逾期/今天/本周/以后/待定/已完成）；
 *  - 看板同六列，支持拖拽改期、拖到已完成；
 *  - 截止支持“仅日期”和“日期 + 时间”，时间可选。
 *
 * 数据仍来自独立 todo_item 表；所有日期/逾期/分组口径统一走 shared/todo-time，
 * 与主进程提醒保持一致。
 */
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useTodoStore } from '../../stores/todoStore'
import { useProjectStore } from '../../stores/projectStore'
import { useToast } from '../../composables/useToast'
import { ipcClient } from '../../ipc/client'
import ProjectModal from '../../components/project/ProjectModal.vue'
import TodoCard from '../../components/todo/TodoCard.vue'
import TodoBoard from '../../components/todo/TodoBoard.vue'
import TodoEditForm from '../../components/todo/TodoEditForm.vue'
import { TODO_PRIORITY_LABELS } from '../../../../shared/types/todo'
import type { TodoItem, TodoPriority, TodoPatch, Project } from '../../../../shared/index'
import type { ProjectTaskDraft, Priority } from '../../../../shared/types/project'
import {
  DAY_MS,
  TODO_BUCKET_LABELS,
  TODO_BUCKET_ORDER,
  dueDateForBucket,
  endOfLocalWeek,
  formatTodoDue,
  formatTodoDueFull,
  isTodoOverdue,
  todoBucketOf,
  todoDueFromParts,
  todoDueSortKey,
  todoDueToParts
} from '../../../../shared/todo-time'
import type { TodoBucket } from '../../../../shared/todo-time'
import '../../assets/desk.css'
import '../../assets/todo.css'

type FilterKey = 'all' | 'pending' | 'done' | 'high' | 'today' | 'overdue' | 'week' | 'trash'
type SortKey = 'due' | 'priority' | 'created'
type ViewMode = 'list' | 'board'

const store = useTodoStore()
const projectStore = useProjectStore()
const route = useRoute()
const { notify } = useToast()
const projects = ref<Project[]>([])

const VIEW_KEY = 'xxdl-tools:todo-view'
const SORT_KEY = 'xxdl-tools:todo-sort'

const filter = ref<FilterKey>('all')
const search = ref('')
const projectFilter = ref('')
const focusId = ref<string | null>(null)
const saving = ref(false)
const editingId = ref<string | null>(null)
const viewMode = ref<ViewMode>('list')
const sortBy = ref<SortKey>('due')
const quickMore = ref(false)
const quickInput = ref<HTMLInputElement | null>(null)

const collapsed = reactive<Record<TodoBucket, boolean>>({
  overdue: false,
  today: false,
  week: false,
  later: false,
  undated: false,
  done: true
})

const TODO_PRIORITY_OPTIONS = [
  { value: 'high', label: '高优先级' },
  { value: 'mid', label: '中优先级' },
  { value: 'low', label: '低优先级' }
]

const todoProjectOptions = computed(() => [
  { value: '', label: '独立待办' },
  ...projects.value.map((p) => ({ value: p.id, label: p.name }))
])

const projectFilterOptions = computed(() => [
  { value: '', label: '全部项目' },
  { value: '__none__', label: '独立待办' },
  ...projects.value.map((p) => ({ value: p.id, label: p.name }))
])

const filters: { key: FilterKey; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'pending', label: '未完成' },
  { key: 'done', label: '已完成' },
  { key: 'high', label: '高优先级' },
  { key: 'today', label: '今天到期' },
  { key: 'overdue', label: '已逾期' },
  { key: 'week', label: '本周到期' },
  { key: 'trash', label: '回收站' }
]

const sortOptions: { value: SortKey; label: string }[] = [
  { value: 'due', label: '按截止时间' },
  { value: 'priority', label: '按优先级' },
  { value: 'created', label: '按创建时间' }
]

// ——— 表单 ———

interface FormState {
  title: string
  note: string
  priority: TodoPriority
  date: string
  time: string
  projectId: string
}
function blank(): FormState {
  return { title: '', note: '', priority: 'mid', date: '', time: '', projectId: '' }
}
const quick = reactive<FormState>(blank())

const PRIO_RANK: Record<TodoPriority, number> = { high: 0, mid: 1, low: 2 }

const todayStart = computed(() => {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
})
const tomorrowStart = computed(() => todayStart.value + DAY_MS)
const weekEnd = computed(() => endOfLocalWeek(todayStart.value))

/** 本地过滤：状态/截止/项目/关键词全部在前端完成，服务端只负责 active/trash 视图 */
const rows = computed<TodoItem[]>(() => {
  const kw = search.value.trim().toLowerCase()
  return store.items.value.filter((t) => {
    if (filter.value === 'pending' && t.status !== 'pending') return false
    if (filter.value === 'done' && t.status !== 'done') return false
    if (filter.value === 'high' && !(t.status === 'pending' && t.priority === 'high')) return false
    if (filter.value === 'today') {
      if (!(t.status === 'pending' && t.dueAt !== null && t.dueAt >= todayStart.value && t.dueAt < tomorrowStart.value)) {
        return false
      }
    }
    if (filter.value === 'overdue') {
      if (!isTodoOverdue(t)) return false
    }
    if (filter.value === 'week') {
      if (!(t.status === 'pending' && t.dueAt !== null && t.dueAt >= todayStart.value && t.dueAt < weekEnd.value)) {
        return false
      }
    }
    if (projectFilter.value === '__none__' && t.projectId !== null) return false
    if (projectFilter.value && projectFilter.value !== '__none__' && t.projectId !== projectFilter.value) {
      return false
    }
    if (!kw) return true
    return t.title.toLowerCase().includes(kw) || t.note.toLowerCase().includes(kw)
  })
})

const stats = computed(() => {
  const list = store.items.value
  return {
    total: list.length,
    pending: list.filter((t) => t.status === 'pending').length,
    done: list.filter((t) => t.status === 'done').length,
    dueToday: list.filter(
      (t) => t.status === 'pending' && t.dueAt !== null && t.dueAt >= todayStart.value && t.dueAt < tomorrowStart.value
    ).length,
    overdue: list.filter((t) => isTodoOverdue(t)).length
  }
})

function compareTodos(a: TodoItem, b: TodoItem): number {
  if (sortBy.value === 'priority') {
    return PRIO_RANK[a.priority] - PRIO_RANK[b.priority] || todoDueSortKey(a) - todoDueSortKey(b) || b.createdAt - a.createdAt
  }
  if (sortBy.value === 'created') return b.createdAt - a.createdAt
  return todoDueSortKey(a) - todoDueSortKey(b) || PRIO_RANK[a.priority] - PRIO_RANK[b.priority] || b.createdAt - a.createdAt
}

/** 六桶：列表只显示非空组；看板始终显示全部列 */
const buckets = computed<Record<TodoBucket, TodoItem[]>>(() => {
  const out: Record<TodoBucket, TodoItem[]> = {
    overdue: [],
    today: [],
    week: [],
    later: [],
    undated: [],
    done: []
  }
  for (const t of rows.value) out[todoBucketOf(t)].push(t)
  for (const key of TODO_BUCKET_ORDER) out[key].sort(compareTodos)
  return out
})

const listGroups = computed(() =>
  TODO_BUCKET_ORDER.filter((b) => buckets.value[b].length > 0).map((b) => ({
    bucket: b,
    label: TODO_BUCKET_LABELS[b],
    count: buckets.value[b].length,
    items: buckets.value[b]
  }))
)

const boardColumns = computed(() =>
  TODO_BUCKET_ORDER.map((b) => ({
    bucket: b,
    label: TODO_BUCKET_LABELS[b],
    items: buckets.value[b]
  }))
)

const effectiveView = computed<ViewMode>(() => (filter.value === 'trash' ? 'list' : viewMode.value))

const quickDueHint = computed(() => {
  const due = todoDueFromParts(quick.date, quick.time)
  if (due.dueAt === null) return '未设置截止'
  return formatTodoDue({ dueAt: due.dueAt, dueHasTime: due.dueHasTime, status: 'pending' })
})

function isCollapsed(bucket: TodoBucket): boolean {
  if (filter.value === 'done' && bucket === 'done') return false
  return collapsed[bucket]
}

function toggleGroup(bucket: TodoBucket): void {
  collapsed[bucket] = !collapsed[bucket]
}

// ——— 视图/排序偏好 ———

function loadPrefs(): void {
  try {
    const v = window.localStorage.getItem(VIEW_KEY)
    if (v === 'board' || v === 'list') viewMode.value = v
    const s = window.localStorage.getItem(SORT_KEY)
    if (s === 'due' || s === 'priority' || s === 'created') sortBy.value = s
  } catch {
    // 忽略
  }
}
function setViewMode(mode: ViewMode): void {
  viewMode.value = mode
}
function setSortMode(value: string | number): void {
  const v = String(value)
  if (v === 'due' || v === 'priority' || v === 'created') sortBy.value = v
}
watch(viewMode, (v) => {
  try {
    window.localStorage.setItem(VIEW_KEY, v)
  } catch {
    // 忽略
  }
})
watch(sortBy, (v) => {
  try {
    window.localStorage.setItem(SORT_KEY, v)
  } catch {
    // 忽略
  }
})

// ——— 筛选/快捷创建 ———

async function setFilter(key: FilterKey): Promise<void> {
  filter.value = key
  editingId.value = null
  if (key === 'done') collapsed.done = false
  await store.setView(key === 'trash' ? 'trash' : 'active')
}

async function focusQuick(): Promise<void> {
  if (filter.value === 'trash') await setFilter('all')
  quickMore.value = true
  await nextTick()
  quickInput.value?.focus()
}

function onQuickTimeChange(): void {
  if (quick.time && !quick.date) {
    quick.date = todoDueToParts(Date.now(), false).date
  }
}

function clearQuickDue(): void {
  quick.date = ''
  quick.time = ''
}

async function submitQuick(): Promise<void> {
  if (!quick.title.trim() || saving.value) return
  saving.value = true
  const createdPriority = quick.priority
  const due = todoDueFromParts(quick.date, quick.time)
  const res = await store.create({
    title: quick.title.trim(),
    note: quick.note,
    priority: quick.priority,
    dueAt: due.dueAt,
    dueHasTime: due.dueHasTime,
    projectId: quick.projectId || null
  })
  saving.value = false
  if (!res.ok) {
    notify(res.error ?? '添加失败', 'error')
    return
  }
  notify('待办已添加')
  // 当前筛选若会隐藏这条新待办，切回「全部」，避免被误认为添加失败
  if (filter.value === 'done' || (filter.value === 'high' && createdPriority !== 'high')) {
    await setFilter('all')
  } else if (res.data && ['today', 'overdue', 'week'].includes(filter.value)) {
    if (todoBucketOf(res.data) !== filter.value) await setFilter('all')
  }
  Object.assign(quick, blank())
  void nextTick(() => quickInput.value?.focus())
}

async function openQuickForBucket(bucket: TodoBucket): Promise<void> {
  if (filter.value === 'trash') await setFilter('all')
  const base = dueDateForBucket(bucket)
  if (base === null) {
    quick.date = ''
    quick.time = ''
  } else {
    quick.date = todoDueToParts(base, false).date
    quick.time = ''
  }
  quickMore.value = true
  await nextTick()
  quickInput.value?.focus()
}

// ——— 编辑 ———

function startEdit(t: TodoItem): void {
  editingId.value = t.id
}
function cancelEdit(): void {
  editingId.value = null
}
async function saveEdit(patch: TodoPatch): Promise<void> {
  const id = editingId.value
  if (!id || saving.value) return
  saving.value = true
  try {
    const res = await store.update(id, patch)
    if (res.ok) {
      notify('待办已更新')
      editingId.value = null
    } else {
      notify(res.error ?? '保存失败', 'error')
    }
  } finally {
    saving.value = false
  }
}

// ——— 完成/删除/回收站 ———

async function toggle(t: TodoItem): Promise<void> {
  const res = await store.toggle(t.id, t.status !== 'done')
  if (!res.ok) notify(res.error ?? '操作失败', 'error')
}
async function remove(t: TodoItem): Promise<void> {
  const res = await store.remove(t.id)
  notify(res.ok ? '已移入回收站' : res.error ?? '删除失败', res.ok ? 'success' : 'error')
}
async function restore(t: TodoItem): Promise<void> {
  const res = await store.restore(t.id)
  notify(res.ok ? '已恢复' : res.error ?? '恢复失败', res.ok ? 'success' : 'error')
}
async function purge(t: TodoItem): Promise<void> {
  const res = await store.purge(t.id)
  notify(res.ok ? '已彻底删除' : res.error ?? '删除失败', res.ok ? 'success' : 'error')
}

// ——— 看板拖拽 ———

function targetDueForBucket(todo: TodoItem, bucket: TodoBucket): { dueAt: number | null; dueHasTime: boolean } {
  const base = dueDateForBucket(bucket)
  if (base === null) return { dueAt: null, dueHasTime: false }
  const d = new Date(base)
  if (todo.dueAt !== null && todo.dueHasTime) {
    const old = new Date(todo.dueAt)
    d.setHours(old.getHours(), old.getMinutes(), 0, 0)
  }
  return { dueAt: d.getTime(), dueHasTime: todo.dueAt !== null && todo.dueHasTime }
}

async function onBoardDrop(todo: TodoItem, bucket: TodoBucket): Promise<void> {
  if (bucket === 'overdue') {
    notify('逾期由截止时间自动判定，请直接改时间', 'info')
    return
  }
  if (bucket === 'week' && new Date().getDay() === 0) {
    notify('今天是周日，本周只剩今天；请拖到「今天」或直接改日期', 'info')
    return
  }
  if (bucket === 'done') {
    if (todo.status !== 'done') {
      const res = await store.toggle(todo.id, true)
      notify(res.ok ? '已标记完成' : res.error ?? '操作失败', res.ok ? 'success' : 'error')
    }
    return
  }
  if (todoBucketOf(todo) === bucket) return
  const due = targetDueForBucket(todo, bucket)
  const res = await store.update(todo.id, {
    status: todo.status === 'done' ? 'pending' : todo.status,
    dueAt: due.dueAt,
    dueHasTime: due.dueHasTime
  })
  notify(
    res.ok ? `已移到「${TODO_BUCKET_LABELS[bucket]}」` : res.error ?? '移动失败',
    res.ok ? 'success' : 'error'
  )
}

// ——— 转任务 ———

const convertOpen = ref(false)
const convertTarget = ref<TodoItem | null>(null)
const convertForm = reactive({ title: '', description: '', projectId: '' })
const converting = ref(false)
const projectOptions = computed(() => [
  { value: '', label: '未绑定项目' },
  ...projects.value.map((p) => ({ value: p.id, label: p.name }))
])

function openConvert(t: TodoItem): void {
  editingId.value = null
  convertTarget.value = t
  const boundProjectId = t.projectId && projects.value.some((p) => p.id === t.projectId) ? t.projectId : ''
  Object.assign(convertForm, {
    title: t.title,
    description: t.note,
    projectId: boundProjectId
  })
  convertOpen.value = true
}

async function submitConvert(): Promise<void> {
  const t = convertTarget.value
  if (!t || !convertForm.title.trim() || converting.value) return
  converting.value = true
  try {
    const priority: Priority = t.priority === 'high' ? 3 : t.priority === 'mid' ? 2 : 1
    const draft: ProjectTaskDraft = {
      projectId: convertForm.projectId || null,
      moduleId: null,
      title: convertForm.title.trim(),
      description: convertForm.description,
      kind: 'task',
      status: 'pending',
      priority,
      progress: 0,
      startAt: null,
      endAt: t.dueAt,
      actualStartAt: null,
      actualEndAt: null,
      sortOrder: projectStore.tasks.value.length
    }
    const res = await projectStore.createTask(draft)
    if (!res.ok) {
      notify(res.error ?? '转任务失败', 'error')
      return
    }
    const archived = await store.remove(t.id)
    if (!archived.ok) {
      notify('任务已创建，但待办归档失败', 'error')
      return
    }
    notify(`已转为任务「${draft.title}」，原待办已移入回收站`)
    convertOpen.value = false
    convertTarget.value = null
  } finally {
    converting.value = false
  }
}

// ——— 深链定位 ———

async function scrollToTodo(id: string): Promise<void> {
  if (!id) return
  const target = store.items.value.find((t) => t.id === id)
  if (target && todoBucketOf(target) === 'done') collapsed.done = false
  focusId.value = id
  await nextTick()
  document.querySelector(`[data-todo="${id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  setTimeout(() => {
    focusId.value = null
  }, 2400)
}

function applyDueFilter(value: unknown): void {
  if (value !== 'overdue' && value !== 'today') return
  if (store.view.value === 'trash') {
    void setFilter(value)
    return
  }
  filter.value = value
}

watch(
  () => route.query.due,
  (v) => applyDueFilter(v)
)
watch(
  () => route.query.focus,
  (v) => {
    if (typeof v === 'string' && v) void scrollToTodo(v)
  }
)

onMounted(async () => {
  loadPrefs()
  await store.setView('active')
  await store.refresh()
  if (store.error.value) notify(store.error.value, 'error')
  try {
    projects.value = await ipcClient.project.getProjects('active')
  } catch {
    projects.value = []
  }

  applyDueFilter(route.query.due)
  if (typeof route.query.focus === 'string' && route.query.focus) {
    await scrollToTodo(route.query.focus)
  }
})
</script>

<template>
  <div class="ds-content todo-page">
    <div class="ds-page-head">
      <div>
        <h1 class="ds-page-title">待办</h1>
        <p class="ds-page-desc">随手记录的碎片提醒，可关联到项目；支持仅日期或精确到分钟。</p>
      </div>
      <div class="ds-page-actions">
        <button class="ds-btn primary" @click="focusQuick">
          <UIcon name="i-heroicons-plus" :size="15" /> 快速添加
        </button>
        <div v-if="filter !== 'trash'" class="todo-view-toggle" role="group" aria-label="视图切换">
          <button :class="{ active: viewMode === 'list' }" @click="setViewMode('list')">
            <UIcon name="i-heroicons-list-bullet" :size="14" />列表
          </button>
          <button :class="{ active: viewMode === 'board' }" @click="setViewMode('board')">
            <UIcon name="i-heroicons-view-columns" :size="14" />看板
          </button>
        </div>
      </div>
    </div>

    <!-- 统计卡：点击直接筛选 -->
    <div v-if="filter !== 'trash'" class="todo-stats">
      <button class="todo-stat" :class="{ active: filter === 'pending' }" @click="setFilter('pending')">
        <span class="todo-stat-num">{{ stats.pending }}</span>
        <span class="todo-stat-label">未完成</span>
      </button>
      <button class="todo-stat tone-today" :class="{ active: filter === 'today' }" @click="setFilter('today')">
        <span class="todo-stat-num">{{ stats.dueToday }}</span>
        <span class="todo-stat-label">今天到期</span>
      </button>
      <button class="todo-stat tone-overdue" :class="{ active: filter === 'overdue' }" @click="setFilter('overdue')">
        <span class="todo-stat-num">{{ stats.overdue }}</span>
        <span class="todo-stat-label">已逾期</span>
      </button>
      <button class="todo-stat tone-done" :class="{ active: filter === 'done' }" @click="setFilter('done')">
        <span class="todo-stat-num">{{ stats.done }}</span>
        <span class="todo-stat-label">已完成</span>
      </button>
    </div>

    <div class="ds-chip-row todo-filter-chips">
      <button
        v-for="f in filters"
        :key="f.key"
        class="ds-chip"
        :class="{ active: filter === f.key, accent: filter === f.key && f.key === 'high' }"
        @click="setFilter(f.key)"
      >
        {{ f.label }}
      </button>
      <span class="ml-auto self-center text-[12px] ds-muted">
        {{ filter === 'trash' ? '回收站' : `共 ${rows.length} 项` }}
      </span>
    </div>

    <div v-if="filter !== 'trash'" class="todo-toolbar">
      <input v-model="search" class="ds-input todo-search" placeholder="搜索待办标题 / 备注…" maxlength="100" />
      <AppSelect
        v-model="projectFilter"
        :options="projectFilterOptions"
        size="sm"
        class="!w-48"
        title="按关联项目筛选"
        searchable
      />
      <AppSelect
        :model-value="sortBy"
        :options="sortOptions"
        size="sm"
        class="!w-40"
        title="排序"
        @update:model-value="setSortMode"
      />
      <span class="text-[12px] ds-muted">{{ rows.length }} 项</span>
      <button
        v-if="search || projectFilter || filter !== 'all'"
        class="ds-btn ghost sm ml-auto"
        @click="search = ''; projectFilter = ''; setFilter('all')"
      >
        清空筛选
      </button>
    </div>

    <!-- 快捷添加：时间可选；只选时间会自动补今天 -->
    <div v-if="filter !== 'trash'" class="todo-quick">
      <div class="todo-quick-main">
        <input
          ref="quickInput"
          v-model="quick.title"
          class="ds-input"
          placeholder="要做什么？回车即可快速添加…"
          maxlength="200"
          @keydown.enter="submitQuick"
        />
        <AppSelect v-model="quick.priority" :options="TODO_PRIORITY_OPTIONS" size="sm" class="todo-quick-select !w-[132px] shrink-0" title="优先级" />
        <AppSelect v-model="quick.projectId" :options="todoProjectOptions" size="sm" class="todo-quick-select !w-[132px] shrink-0" title="关联项目（可选）" />
        <button class="ds-btn ghost sm" @click="quickMore = !quickMore">
          <UIcon name="i-heroicons-ellipsis-horizontal" :size="14" />{{ quickMore ? '收起' : '更多' }}
        </button>
        <button class="ds-btn primary" :disabled="!quick.title.trim() || saving" @click="submitQuick">添加</button>
      </div>
      <div v-if="quickMore" class="todo-quick-more">
        <div class="todo-quick-due">
          <label class="todo-quick-field">
            截止日期
            <input v-model="quick.date" type="date" class="ds-input" />
          </label>
          <label class="todo-quick-field">
            时间
            <input
              v-model="quick.time"
              type="time"
              step="60"
              class="ds-input todo-time-input"
              title="可选；不填则只记日期"
              @change="onQuickTimeChange"
            />
          </label>
          <button v-if="quick.date || quick.time" class="ds-btn ghost sm" @click="clearQuickDue">清空</button>
          <span class="todo-due-hint">{{ quickDueHint }}</span>
        </div>
        <textarea v-model="quick.note" class="ds-textarea" rows="2" placeholder="备注（可选）" maxlength="20000" />
        <div class="todo-quick-hint">回车提交，提交后输入框保持焦点，可连续添加</div>
      </div>
    </div>

    <!-- 回收站：强制列表 -->
    <div v-if="filter === 'trash'" class="todo-list">
      <div class="todo-group-head is-static">
        <span class="todo-group-dot done" />
        <span class="todo-group-title">回收站</span>
        <span class="todo-group-count">{{ rows.length }}</span>
      </div>
      <TodoCard
        v-for="t in rows"
        :key="t.id"
        :todo="t"
        mode="trash"
        variant="list"
        @restore="restore"
        @purge="purge"
      />
      <div v-if="!rows.length" class="todo-empty">回收站是空的。</div>
    </div>

    <template v-else>
      <!-- 看板 -->
      <TodoBoard
        v-if="effectiveView === 'board'"
        :columns="boardColumns"
        :editing-id="editingId"
        :focused-id="focusId"
        :projects="projects"
        :saving="saving"
        @toggle="toggle"
        @edit="startEdit"
        @convert="openConvert"
        @remove="remove"
        @drop="onBoardDrop"
        @add="openQuickForBucket"
        @save="saveEdit"
        @cancel="cancelEdit"
      />

      <!-- 分组列表 -->
      <div v-else class="todo-list">
        <section v-for="g in listGroups" :key="g.bucket" class="todo-group" :class="`is-${g.bucket}`">
          <button class="todo-group-head" type="button" @click="toggleGroup(g.bucket)">
            <span class="todo-group-dot" :class="g.bucket" />
            <span class="todo-group-title">{{ g.label }}</span>
            <span class="todo-group-count">{{ g.count }}</span>
            <UIcon
              :name="isCollapsed(g.bucket) ? 'i-heroicons-chevron-right' : 'i-heroicons-chevron-down'"
              :size="14"
              class="todo-group-chevron"
            />
          </button>
          <div v-if="!isCollapsed(g.bucket)" class="todo-group-body">
            <template v-for="t in g.items" :key="t.id">
              <TodoEditForm
                v-if="editingId === t.id"
                :todo="t"
                :projects="projects"
                :saving="saving"
                @save="saveEdit"
                @cancel="cancelEdit"
              />
              <TodoCard
                v-else
                :todo="t"
                :focused="focusId === t.id"
                variant="list"
                @toggle="toggle"
                @edit="startEdit"
                @convert="openConvert"
                @remove="remove"
              />
            </template>
          </div>
        </section>
        <div v-if="!listGroups.length" class="todo-empty">
          {{ search || projectFilter ? '没有匹配的待办，换个关键词或项目试试。' : '这里还没有待办，在上方输入框敲一行回车即可添加。' }}
        </div>
      </div>
    </template>

    <!-- 转任务 -->
    <ProjectModal
      :open="convertOpen"
      title="转为任务"
      subtitle="把这条待办转成可跟踪的项目任务；成功后原待办移入回收站，可随时恢复。"
      @close="convertOpen = false"
    >
      <div class="ds-field">
        <label>任务名称 *</label>
        <input v-model="convertForm.title" class="ds-input" maxlength="200" placeholder="任务名称" />
      </div>
      <div class="ds-field">
        <label>任务描述</label>
        <textarea
          v-model="convertForm.description"
          class="ds-textarea"
          rows="3"
          placeholder="由待办备注带入，可继续补充"
          maxlength="20000"
        />
      </div>
      <div class="ds-field">
        <label>目标项目</label>
        <AppSelect v-model="convertForm.projectId" :options="projectOptions" />
      </div>
      <div v-if="convertTarget" class="ds-convert-meta">
        {{ TODO_PRIORITY_LABELS[convertTarget.priority] }}、截止时间 {{ formatTodoDueFull(convertTarget) }} 会一并带入任务；
        原待办关联的项目默认作为目标项目，可在此改选或设为未绑定项目。
      </div>
      <template #footer>
        <button class="ds-btn" @click="convertOpen = false">取消</button>
        <button class="ds-btn primary" :disabled="converting || !convertForm.title.trim()" @click="submitConvert">
          确认转为任务
        </button>
      </template>
    </ProjectModal>
  </div>
</template>
