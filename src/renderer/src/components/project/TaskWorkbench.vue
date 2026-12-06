<script setup lang="ts">
/**
 * 任务工作台（项目详情页「看板 / 列表」点击任务后的下钻）。
 * 沿用原来的三栏：左侧任务列表、中间工作项、右侧手写主提示词编辑器。
 * 主提示词是用户手写的长文本，支持编辑保存与原样复制，不做任何自动组装。
 * 从参考页 6 Tab 重构后，本组件负责保留全部任务 / 工作项 / 提示词编辑能力。
 */
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { useProjectStore } from '../../stores/projectStore'
import { useToast } from '../../composables/useToast'
import ProjectModal from './ProjectModal.vue'
import ProjectConfirmDialog from './ProjectConfirmDialog.vue'
import ChangeList from './ChangeList.vue'
import QuickPhraseBridge from './QuickPhraseBridge.vue'
import PromptMention from './PromptMention.vue'
import {
  WORK_STATUS_OPTIONS,
  PRIORITY_OPTIONS,
  tsToDateInput,
  dateInputToTs,
  formatDate,
  workStatusTone,
  projectStatusTone
} from './form-utils'
import {
  WORK_STATUS_LABELS,
  PROJECT_STATUS_LABELS
} from '../../../../shared/types/project'
import type {
  Project,
  ProjectStatus,
  ProjectTask,
  WorkItem,
  ProjectTaskDraft,
  WorkItemDraft,
  WorkStatus,
  Priority
} from '../../../../shared/types/project'

const emit = defineEmits<{ back: [] }>()
/**
 * projectId：
 *  - undefined（默认）= 项目页，沿用 store 当前项目；
 *  - string = 指定项目；
 *  - null = 「任务」页的未绑定项目模式，只呈现 projectId 为空的任务 / 工作项。
 */
const props = withDefaults(defineProps<{ projectId?: string | null }>(), {
  projectId: undefined
})
const store = useProjectStore()
const { notify } = useToast()

const unbound = computed(() => props.projectId === null)
const project = computed<Project | null>(() => {
  if (unbound.value) return null
  if (props.projectId) return store.projects.value.find((p) => p.id === props.projectId) ?? null
  return store.currentProject.value
})
const tasks = computed<ProjectTask[]>(() =>
  unbound.value
    ? store.tasks.value.filter((t) => t.projectId === null)
    : props.projectId
      ? store.tasks.value.filter((t) => t.projectId === props.projectId)
      : store.projectTasks.value
)
const workItems = computed<WorkItem[]>(() =>
  unbound.value
    ? store.workItems.value.filter((w) => w.projectId === null)
    : props.projectId
      ? store.workItems.value.filter((w) => w.projectId === props.projectId)
      : store.projectWorkItems.value
)
/** @ 候选：项目模式只展示本项目资料；未绑定项目模式展示公共资料 */
const mentionAssets = computed(() =>
  unbound.value
    ? store.publicAssets.value
    : props.projectId
      ? store.assets.value.filter((a) => a.projectId === props.projectId)
      : store.projectAssets.value
)
/** 未绑定项目模式没有项目对象，页头用一份非空的展示快照，避免模板取 null 字段 */
const header = computed(() => ({
  name: project.value?.name ?? '',
  description: project.value?.description ?? '',
  status: (project.value?.status ?? 'planning') as ProjectStatus,
  startAt: project.value?.startAt ?? null,
  endAt: project.value?.endAt ?? null
}))
const scopeLabel = computed(() =>
  unbound.value ? '未绑定项目（独立任务 / 工作项）' : `所属项目：${header.value.name}`
)
const activeTaskId = ref<string | null>(null)

// ——— 左栏任务：搜索 + 状态筛选 ———

const taskSearch = ref('')
const taskStatusFilter = ref<'all' | WorkStatus>('all')

const filteredTasks = computed(() => {
  const kw = taskSearch.value.trim().toLowerCase()
  return tasks.value.filter((t) => {
    if (taskStatusFilter.value !== 'all' && t.status !== taskStatusFilter.value) return false
    if (!kw) return true
    return t.title.toLowerCase().includes(kw) || t.description.toLowerCase().includes(kw)
  })
})

// ——— 中栏工作项：搜索 + 排序 ———

type ItemSort = 'updated' | 'sort' | 'status'
const itemSearch = ref('')
const itemSort = ref<ItemSort>('updated')
const ITEM_SORT_OPTIONS: { value: ItemSort; label: string }[] = [
  { value: 'updated', label: '按更新时间' },
  { value: 'sort', label: '按排序值' },
  { value: 'status', label: '按状态' }
]
const STATUS_ORDER: Record<WorkStatus, number> = {
  pending: 0,
  in_progress: 1,
  completed: 2,
  cancelled: 3
}

const filteredWorkItems = computed(() => {
  const kw = itemSearch.value.trim().toLowerCase()
  const base = activeTaskId.value
    ? workItems.value.filter((w) => w.taskId === activeTaskId.value)
    : workItems.value
  const hit = base.filter(
    (w) =>
      !kw ||
      w.title.toLowerCase().includes(kw) ||
      (w.description ?? '').toLowerCase().includes(kw)
  )
  const arr = [...hit]
  if (itemSort.value === 'updated') {
    arr.sort((a, b) => b.updatedAt - a.updatedAt)
  } else if (itemSort.value === 'sort') {
    arr.sort((a, b) => a.sortOrder - b.sortOrder || b.updatedAt - a.updatedAt)
  } else {
    arr.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.updatedAt - a.updatedAt)
  }
  return arr
})

// 键盘 ↑↓ 在工作项列表移动选中，选中项自动滚入视野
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

// ——— 任务弹层 ———

const taskOpen = ref(false)
const taskEditing = ref<ProjectTask | null>(null)
const taskSaving = ref(false)

interface TaskForm {
  title: string
  description: string
  status: WorkStatus
  priority: Priority
  progress: number
  startAt: string
  endAt: string
  actualStartAt: string
  actualEndAt: string
  sortOrder: number
}

function blankTask(): TaskForm {
  return {
    title: '',
    description: '',
    status: 'pending',
    priority: 0,
    progress: 0,
    startAt: '',
    endAt: '',
    actualStartAt: '',
    actualEndAt: '',
    sortOrder: 0
  }
}
const taskForm = reactive<TaskForm>(blankTask())

function startCreateTask(): void {
  taskEditing.value = null
  Object.assign(taskForm, blankTask())
  taskOpen.value = true
}
function startEditTask(t: ProjectTask): void {
  taskEditing.value = t
  Object.assign(taskForm, {
    title: t.title,
    description: t.description,
    status: t.status,
    priority: t.priority,
    progress: t.progress,
    startAt: tsToDateInput(t.startAt),
    endAt: tsToDateInput(t.endAt),
    actualStartAt: tsToDateInput(t.actualStartAt),
    actualEndAt: tsToDateInput(t.actualEndAt),
    sortOrder: t.sortOrder
  })
  taskOpen.value = true
}

function taskDraft(): ProjectTaskDraft {
  return {
    projectId: unbound.value ? null : (project.value?.id ?? null),
    title: taskForm.title.trim(),
    description: taskForm.description,
    status: taskForm.status,
    priority: taskForm.priority,
    progress: Math.max(0, Math.min(100, Number(taskForm.progress) || 0)),
    startAt: dateInputToTs(taskForm.startAt),
    endAt: dateInputToTs(taskForm.endAt),
    actualStartAt: dateInputToTs(taskForm.actualStartAt),
    actualEndAt: dateInputToTs(taskForm.actualEndAt),
    sortOrder: Number(taskForm.sortOrder) || 0
  }
}

async function submitTask(): Promise<void> {
  if (!taskForm.title.trim() || (!unbound.value && !project.value) || taskSaving.value) return
  taskSaving.value = true
  try {
    const draft = taskDraft()
    const res = taskEditing.value
      ? await store.updateTask(taskEditing.value.id, draft)
      : await store.createTask(draft)
    if (res.ok) {
      notify(taskEditing.value ? '任务已更新' : '任务已创建')
      taskOpen.value = false
    } else notify(res.error ?? '保存失败', 'error')
  } finally {
    taskSaving.value = false
  }
}

/** 删除确认状态（任务 / 工作项共用一个弹层） */
type DeleteTarget = { kind: 'task'; item: ProjectTask } | { kind: 'item'; item: WorkItem }
const pendingDelete = ref<DeleteTarget | null>(null)
const deleting = ref(false)

function askRemoveTask(t: ProjectTask): void {
  pendingDelete.value = { kind: 'task', item: t }
}
function askRemoveItem(w: WorkItem): void {
  pendingDelete.value = { kind: 'item', item: w }
}

const deleteDialogTitle = computed(() =>
  pendingDelete.value?.kind === 'task' ? '删除任务' : '删除工作项'
)
const deleteDialogMessage = computed(() => {
  const t = pendingDelete.value
  if (!t) return ''
  return t.kind === 'task'
    ? `确定删除任务「${t.item.title}」吗？任务及其工作项会移入回收站，可恢复。`
    : `确定删除工作项「${t.item.title}」吗？含其主提示词，会移入回收站，可恢复。`
})

async function confirmDelete(): Promise<void> {
  const target = pendingDelete.value
  if (!target || deleting.value) return
  deleting.value = true
  try {
    if (target.kind === 'task') {
      const res = await store.setTaskFlags(target.item.id, { deleted: true })
      notify(res.ok ? '任务已移入回收站' : res.error ?? '操作失败', res.ok ? 'success' : 'error')
      if (res.ok && activeTaskId.value === target.item.id) activeTaskId.value = null
      if (res.ok) pendingDelete.value = null
    } else {
      const res = await store.setWorkItemFlags(target.item.id, { deleted: true })
      notify(res.ok ? '工作项已移入回收站' : res.error ?? '操作失败', res.ok ? 'success' : 'error')
      if (res.ok && store.currentWorkItemId.value === target.item.id) await store.selectWorkItem(null)
      if (res.ok) pendingDelete.value = null
    }
  } finally {
    deleting.value = false
  }
}

// ——— 工作项弹层 ———

const itemOpen = ref(false)
const itemEditing = ref<WorkItem | null>(null)
const itemSaving = ref(false)

interface ItemForm {
  title: string
  description: string
  taskId: string
  status: WorkStatus
  priority: Priority
  progress: number
  startAt: string
  endAt: string
  actualStartAt: string
  actualEndAt: string
  sortOrder: number
}

function blankItem(): ItemForm {
  return {
    title: '',
    description: '',
    taskId: activeTaskId.value ?? '',
    status: 'pending',
    priority: 0,
    progress: 0,
    startAt: '',
    endAt: '',
    actualStartAt: '',
    actualEndAt: '',
    sortOrder: 0
  }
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
    taskId: w.taskId ?? '',
    status: w.status,
    priority: w.priority,
    progress: w.progress,
    startAt: tsToDateInput(w.startAt),
    endAt: tsToDateInput(w.endAt),
    actualStartAt: tsToDateInput(w.actualStartAt),
    actualEndAt: tsToDateInput(w.actualEndAt),
    sortOrder: w.sortOrder
  })
  itemOpen.value = true
}

function itemDraft(): WorkItemDraft {
  return {
    projectId: unbound.value ? null : (project.value?.id ?? null),
    taskId: itemForm.taskId || null,
    title: itemForm.title.trim(),
    description: itemForm.description,
    prompt: itemEditing.value?.prompt ?? '',
    status: itemForm.status,
    priority: itemForm.priority,
    progress: Math.max(0, Math.min(100, Number(itemForm.progress) || 0)),
    startAt: dateInputToTs(itemForm.startAt),
    endAt: dateInputToTs(itemForm.endAt),
    actualStartAt: dateInputToTs(itemForm.actualStartAt),
    actualEndAt: dateInputToTs(itemForm.actualEndAt),
    sortOrder: Number(itemForm.sortOrder) || 0
  }
}

async function submitItem(): Promise<void> {
  if (!itemForm.title.trim() || (!unbound.value && !project.value) || itemSaving.value) return
  itemSaving.value = true
  try {
    const draft = itemDraft()
    const res = itemEditing.value
      ? await store.updateWorkItem(itemEditing.value.id, draft)
      : await store.createWorkItem(draft)
    if (res.ok) {
      notify(itemEditing.value ? '工作项已更新' : '工作项已创建')
      itemOpen.value = false
    } else notify(res.error ?? '保存失败', 'error')
  } finally {
    itemSaving.value = false
  }
}

// ——— 主提示词编辑 ———

/** 选中项必须属于当前作用域：避免任务页 / 项目页之间切换时串到别的项目 */
const selected = computed<WorkItem | null>(() => {
  const w = store.currentWorkItem.value
  if (!w) return null
  if (unbound.value) return w.projectId === null ? w : null
  const pid = props.projectId ?? project.value?.id ?? null
  return pid !== null && w.projectId === pid ? w : null
})
const promptText = ref('')
const promptDirty = ref(false)
const promptSaving = ref(false)

watch(
  () => selected.value?.id,
  () => {
    promptText.value = selected.value?.prompt ?? ''
    promptDirty.value = false
  },
  { immediate: true }
)
watch(promptText, () => {
  promptDirty.value = true
})

async function savePrompt(): Promise<void> {
  if (!selected.value || promptSaving.value) return
  promptSaving.value = true
  try {
    const res = await store.updateWorkItem(selected.value.id, { prompt: promptText.value })
    if (res.ok) {
      promptDirty.value = false
      notify('主提示词已保存')
    } else notify(res.error ?? '保存失败', 'error')
  } finally {
    promptSaving.value = false
  }
}

async function copyPrompt(): Promise<void> {
  if (!selected.value) return
  if (promptDirty.value) {
    notify('请先保存修改再复制', 'info')
    return
  }
  const res = await store.copyWorkItemPrompt(selected.value.id)
  notify(res.ok ? '主提示词已复制到剪贴板' : '复制失败', res.ok ? 'success' : 'error')
}

// ——— 快捷短语双向打通（工具栏按钮形式）；@ 资料库候选由 PromptMention 负责 ———

const promptRef = ref<HTMLTextAreaElement | null>(null)
const bridgeOpen = ref(false)
const bridgeMode = ref<'insert' | 'save'>('insert')
const selectedText = ref('')

function openBridge(mode: 'insert' | 'save'): void {
  const el = promptRef.value
  selectedText.value = el && el.selectionStart !== el.selectionEnd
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

// ——— @ 资料库提及：替换 textarea 中的 `@搜索词`，并保持光标位置 ———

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

const taskOptions = computed(() => [
  { value: '', label: '不关联任务（独立工作项）' },
  ...tasks.value.map((t) => ({ value: t.id, label: t.title }))
])

function taskTitle(id: string | null): string {
  if (!id) return '独立工作项'
  return tasks.value.find((t) => t.id === id)?.title ?? '未知任务'
}
</script>

<template>
  <div v-if="!unbound && !project" class="pf-empty">项目不存在或已被移出当前视图。</div>

  <div v-else class="flex h-full min-h-0 flex-col">
    <!-- 上下文条：面包屑 + 项目名 + 状态 + 描述，单行收纳（原 5 层堆叠压缩为 1 行） -->
    <div class="flex items-center gap-2.5 border-b px-7 py-2.5" :style="{ borderColor: 'var(--border)' }">
      <template v-if="unbound">
        <UIcon name="i-heroicons-clipboard-document-list" :size="15" />
        <h2 class="shrink-0 text-[15px] font-bold">未绑定项目的工作项</h2>
        <span class="pf-tone pf-tone-neutral shrink-0">独立内容</span>
        <span class="min-w-0 flex-1 truncate text-[12px]" :style="{ color: 'var(--text-muted)' }">
          只展示不属于任何项目的任务与工作项；主提示词手写，复制时原样输出。
        </span>
      </template>
      <template v-else>
        <button class="pf-crumb" title="返回项目详情" @click="emit('back')">
          <UIcon name="i-heroicons-arrow-left" :size="14" />
          项目详情
        </button>
        <span class="text-[12px]" :style="{ color: 'var(--text-muted)' }">/</span>
        <h2 class="truncate text-[15px] font-bold">{{ header.name }}</h2>
        <span class="pf-tone shrink-0" :class="projectStatusTone(header.status)">{{ PROJECT_STATUS_LABELS[header.status] }}</span>
        <span
          class="min-w-0 flex-1 truncate text-[12px]"
          :style="{ color: 'var(--text-muted)' }"
          :title="`${header.description || '暂无描述'} · 计划 ${formatDate(header.startAt)} ~ ${formatDate(header.endAt)}`"
        >
          {{ header.description || '暂无描述' }} · 计划 {{ formatDate(header.startAt) }} ~ {{ formatDate(header.endAt) }}
        </span>
      </template>
    </div>

    <!-- 三栏工作台：任务 / 工作项 / 主提示词，各自独立滚动 -->
    <div class="grid min-h-0 flex-1" style="grid-template-columns: 264px minmax(0, 1fr) minmax(0, 1.5fr)">
      <!-- 左栏：任务 -->
      <aside class="flex min-h-0 flex-col border-r" :style="{ borderColor: 'var(--border)' }">
        <div class="flex items-center justify-between px-3 pb-2 pt-3">
          <h3 class="text-[13px] font-semibold">
            任务 <span class="font-normal" :style="{ color: 'var(--text-muted)' }">({{ tasks.length }})</span>
          </h3>
          <UButton icon="i-heroicons-plus" size="xs" @click="startCreateTask">新建</UButton>
        </div>
        <div class="space-y-2 px-3 pb-2">
          <input v-model="taskSearch" type="search" class="pf-search" placeholder="搜索任务名称 / 描述…" />
          <div class="flex flex-wrap gap-1">
            <button
              class="pf-filter"
              :class="{ 'pf-filter-active': taskStatusFilter === 'all' }"
              @click="taskStatusFilter = 'all'"
            >
              全部
            </button>
            <button
              v-for="o in WORK_STATUS_OPTIONS"
              :key="o.value"
              class="pf-filter"
              :class="{ 'pf-filter-active': taskStatusFilter === o.value }"
              @click="taskStatusFilter = o.value"
            >
              {{ o.label }}
            </button>
          </div>
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto px-3 pb-3" style="overscroll-behavior: contain">
          <div
            class="pf-row mb-1"
            :class="activeTaskId === null ? 'pf-row-selected' : ''"
            role="button"
            tabindex="-1"
            @click="activeTaskId = null"
          >
            <div class="flex items-center gap-1.5 pr-14">
              <span class="truncate text-[13px] font-medium">全部工作项</span>
              <span class="ml-auto shrink-0 text-[11px]" :style="{ color: 'var(--text-muted)' }">{{ workItems.length }} 项</span>
            </div>
          </div>
          <div
            v-for="t in filteredTasks"
            :key="t.id"
            class="pf-row mb-1"
            :class="activeTaskId === t.id ? 'pf-row-selected' : ''"
            role="button"
            tabindex="-1"
            @click="activeTaskId = activeTaskId === t.id ? null : t.id"
          >
            <div class="flex items-center gap-1.5 pr-14">
              <span class="truncate text-[13px] font-medium">{{ t.title }}</span>
              <span class="ml-auto shrink-0 text-[11px]" :style="{ color: 'var(--text-muted)' }">
                {{ workItems.filter((w) => w.taskId === t.id).length }} 项
              </span>
            </div>
            <div class="mt-1.5 flex items-center gap-1.5">
              <span class="pf-tone !px-1.5 !py-0 !text-[10px]" :class="workStatusTone(t.status)">{{ WORK_STATUS_LABELS[t.status] }}</span>
              <div class="pf-progress min-w-0 flex-1" style="height: 3px">
                <i :class="{ 'is-done': t.progress >= 100 }" :style="{ width: t.progress + '%' }" />
              </div>
              <span class="shrink-0 text-[10px]" :style="{ color: 'var(--text-muted)' }">{{ t.progress }}%</span>
            </div>
            <div class="pf-row-tools">
              <UButton color="neutral" variant="ghost" size="xs" square icon="i-heroicons-pencil" title="编辑任务" @click.stop="startEditTask(t)" />
              <UButton color="error" variant="ghost" size="xs" square icon="i-heroicons-trash" title="删除任务" @click.stop="askRemoveTask(t)" />
            </div>
          </div>
          <div v-if="!tasks.length" class="pf-empty !space-y-2 !py-6 text-[12px]">
            <p class="!m-0">{{ taskSearch || taskStatusFilter !== 'all' ? '没有符合条件的任务' : '还没有任务' }}</p>
            <UButton icon="i-heroicons-plus" size="xs" @click="startCreateTask">新建任务</UButton>
          </div>
        </div>
        <div class="border-t px-3 py-1.5 text-[11px]" :style="{ borderColor: 'var(--border)', color: 'var(--text-muted)' }">
          点击任务筛选其工作项，再次点击取消
        </div>
      </aside>

      <!-- 中栏：工作项（紧凑行 + 搜索 + 排序 + 键盘导航） -->
      <section class="flex min-h-0 flex-col border-r" :style="{ borderColor: 'var(--border)' }">
        <div class="flex items-center justify-between gap-2 px-3 pb-2 pt-3">
          <h3 class="shrink-0 text-[13px] font-semibold">
            工作项 <span class="font-normal" :style="{ color: 'var(--text-muted)' }">({{ filteredWorkItems.length }})</span>
          </h3>
          <div class="flex items-center gap-1.5">
            <select v-model="itemSort" class="pf-select !h-7 w-auto !py-0 !text-[11px]">
              <option v-for="o in ITEM_SORT_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
            <UButton icon="i-heroicons-plus" size="xs" @click="startCreateItem">新建</UButton>
          </div>
        </div>
        <div class="px-3 pb-2">
          <input v-model="itemSearch" type="search" class="pf-search" placeholder="搜索工作项名称 / 描述…" />
          <p v-if="activeTaskId" class="mt-1.5 text-[11px]" :style="{ color: 'var(--text-muted)' }">
            已按任务「{{ taskTitle(activeTaskId) }}」筛选 ·
            <button class="underline" @click="activeTaskId = null">查看全部</button>
          </p>
        </div>
        <div
          ref="itemListRef"
          class="min-h-0 flex-1 overflow-y-auto px-3 pb-3 outline-none"
          style="overscroll-behavior: contain"
          tabindex="0"
          @keydown="onItemListKeydown"
        >
          <div
            v-for="w in filteredWorkItems"
            :key="w.id"
            class="pf-row mb-1"
            :class="selected?.id === w.id ? 'pf-row-selected' : ''"
            :data-wid="w.id"
            role="button"
            tabindex="-1"
            @click="store.selectWorkItem(w.id)"
          >
            <div class="flex items-center gap-1.5 pr-14">
              <span class="truncate text-[13px] font-medium">{{ w.title }}</span>
              <span class="ml-auto shrink-0 text-[10px]" :style="{ color: 'var(--text-muted)' }">{{ formatDate(w.updatedAt) }}</span>
            </div>
            <div class="mt-1 flex items-center gap-1.5">
              <span class="pf-tone !px-1.5 !py-0 !text-[10px]" :class="workStatusTone(w.status)">{{ WORK_STATUS_LABELS[w.status] }}</span>
              <span class="truncate text-[10px]" :style="{ color: 'var(--text-muted)' }">{{ taskTitle(w.taskId) }}</span>
            </div>
            <div class="pf-row-tools">
              <UButton color="neutral" variant="ghost" size="xs" square icon="i-heroicons-pencil" title="编辑工作项" @click.stop="startEditItem(w)" />
              <UButton color="error" variant="ghost" size="xs" square icon="i-heroicons-trash" title="删除工作项" @click.stop="askRemoveItem(w)" />
            </div>
          </div>
          <div v-if="!filteredWorkItems.length" class="pf-empty !space-y-2 !py-6 text-[12px]">
            <p class="!m-0">{{ itemSearch ? '没有符合条件的工作项' : '还没有工作项' }}</p>
            <UButton icon="i-heroicons-plus" size="xs" @click="startCreateItem">新建工作项</UButton>
          </div>
        </div>
        <div class="border-t px-3 py-1.5 text-[11px]" :style="{ borderColor: 'var(--border)', color: 'var(--text-muted)' }">
          ↑↓ 键切换选中项
        </div>
      </section>

      <!-- 右栏：主提示词编辑器（固定可见） + 重要变更 -->
      <section class="flex min-h-0 flex-col">
        <template v-if="selected">
          <div class="flex items-center justify-between gap-2 px-3 pb-2 pt-3">
            <h3 class="min-w-0 truncate text-[13px] font-semibold">主提示词 · {{ selected.title }}</h3>
            <div class="flex shrink-0 items-center gap-1.5">
              <span v-if="promptDirty" class="pf-dirty text-[11px]">有未保存修改</span>
              <UButton color="neutral" variant="ghost" size="xs" @click="openBridge('insert')">插入短语</UButton>
              <UButton color="neutral" variant="ghost" size="xs" @click="openBridge('save')">存为短语</UButton>
              <span class="mx-0.5 h-4 w-px" :style="{ backgroundColor: 'var(--border)' }" />
              <UButton color="neutral" variant="soft" size="xs" icon="i-heroicons-clipboard" @click="copyPrompt">复制</UButton>
              <UButton size="xs" :loading="promptSaving" :disabled="!promptDirty" @click="savePrompt">保存</UButton>
            </div>
          </div>
          <div class="flex min-h-0 flex-1 flex-col px-3">
            <textarea
              ref="promptRef"
              v-model="promptText"
              class="pf-prompt pf-prompt-fill"
              placeholder="在这里手写本次工作的完整提示词：开发目标、项目上下文、技术约束、代码位置引用……"
            />
            <PromptMention
              :key="selected.id"
              :textarea="promptRef"
              :assets="mentionAssets"
              :scope="unbound ? 'public' : 'project'"
              @replace="applyPromptReplacement"
            />
            <div class="mt-1.5 flex items-center justify-between text-[11px]" :style="{ color: 'var(--text-muted)' }">
              <span>{{ promptText.length }} 字符 · 输入 @ 检索{{ unbound ? '公共' : '本项目' }}资料 · 手动编写，复制时原样输出</span>
              <div class="flex items-center gap-1">
                <UButton color="neutral" variant="ghost" size="xs" square icon="i-heroicons-pencil-square" title="编辑信息" @click="startEditItem(selected)" />
                <UButton color="error" variant="ghost" size="xs" square icon="i-heroicons-trash" title="删除工作项" @click="askRemoveItem(selected)" />
              </div>
            </div>
          </div>
        </template>
        <div v-else class="px-3 pt-3">
          <div class="pf-empty">在中栏选择一个工作项，即可编辑它的主提示词。</div>
        </div>
        <div class="shrink-0 px-3 pb-3 pt-2">
          <details class="pf-fold">
            <summary>重要变更</summary>
            <div class="pf-fold-body max-h-[220px] overflow-y-auto">
              <ChangeList :work-item-id="selected?.id ?? null" />
            </div>
          </details>
        </div>
      </section>
    </div>

    <!-- 任务表单 -->
    <ProjectModal
      :open="taskOpen"
      :title="taskEditing ? '编辑任务' : '新建任务'"
      :subtitle="scopeLabel"
      @close="taskOpen = false"
    >
      <div class="space-y-4">
        <div>
          <label class="pf-label">任务名称 *</label>
          <input v-model="taskForm.title" class="pf-input" placeholder="例如：学生班级管理" maxlength="200" />
        </div>
        <div>
          <label class="pf-label">描述</label>
          <textarea v-model="taskForm.description" class="pf-textarea" rows="2" />
        </div>
        <div class="grid grid-cols-3 gap-3">
          <div>
            <label class="pf-label">状态</label>
            <select v-model="taskForm.status" class="pf-select">
              <option v-for="o in WORK_STATUS_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
          </div>
          <div>
            <label class="pf-label">优先级</label>
            <select v-model.number="taskForm.priority" class="pf-select">
              <option v-for="o in PRIORITY_OPTIONS" :key="o.value" :value="Number(o.value)">{{ o.label }}</option>
            </select>
          </div>
          <div>
            <label class="pf-label">进度 %</label>
            <input v-model.number="taskForm.progress" type="number" min="0" max="100" class="pf-input" />
          </div>
        </div>
        <details class="pf-fold">
          <summary>时间与排序（可选）</summary>
          <div class="pf-fold-body space-y-3">
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="pf-label">计划开始</label>
                <input v-model="taskForm.startAt" type="date" class="pf-input" />
              </div>
              <div>
                <label class="pf-label">计划结束</label>
                <input v-model="taskForm.endAt" type="date" class="pf-input" />
              </div>
              <div>
                <label class="pf-label">实际开始</label>
                <input v-model="taskForm.actualStartAt" type="date" class="pf-input" />
              </div>
              <div>
                <label class="pf-label">实际完成</label>
                <input v-model="taskForm.actualEndAt" type="date" class="pf-input" />
              </div>
            </div>
            <div>
              <label class="pf-label">排序值</label>
              <input v-model.number="taskForm.sortOrder" type="number" min="0" class="pf-input" />
            </div>
          </div>
        </details>
      </div>
      <template #footer>
        <UButton color="neutral" variant="outline" size="sm" @click="taskOpen = false">取消</UButton>
        <UButton size="sm" :loading="taskSaving" :disabled="!taskForm.title.trim()" @click="submitTask">
          {{ taskEditing ? '保存修改' : '创建任务' }}
        </UButton>
      </template>
    </ProjectModal>

    <!-- 工作项表单 -->
    <ProjectModal
      :open="itemOpen"
      :title="itemEditing ? '编辑工作项' : '新建工作项'"
      :subtitle="`${scopeLabel} · 主提示词在创建后于下方编辑区填写`"
      @close="itemOpen = false"
    >
      <div class="space-y-4">
        <div>
          <label class="pf-label">工作项名称 *</label>
          <input v-model="itemForm.title" class="pf-input" placeholder="例如：修复班级列表分页" maxlength="200" />
        </div>
        <div>
          <label class="pf-label">描述</label>
          <textarea v-model="itemForm.description" class="pf-textarea" rows="2" />
        </div>
        <div>
          <label class="pf-label">关联任务</label>
          <select v-model="itemForm.taskId" class="pf-select">
            <option v-for="o in taskOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
          </select>
        </div>
        <div class="grid grid-cols-3 gap-3">
          <div>
            <label class="pf-label">状态</label>
            <select v-model="itemForm.status" class="pf-select">
              <option v-for="o in WORK_STATUS_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
          </div>
          <div>
            <label class="pf-label">优先级</label>
            <select v-model.number="itemForm.priority" class="pf-select">
              <option v-for="o in PRIORITY_OPTIONS" :key="o.value" :value="Number(o.value)">{{ o.label }}</option>
            </select>
          </div>
          <div>
            <label class="pf-label">进度 %</label>
            <input v-model.number="itemForm.progress" type="number" min="0" max="100" class="pf-input" />
          </div>
        </div>
        <details class="pf-fold">
          <summary>时间与排序（可选）</summary>
          <div class="pf-fold-body space-y-3">
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="pf-label">计划开始</label>
                <input v-model="itemForm.startAt" type="date" class="pf-input" />
              </div>
              <div>
                <label class="pf-label">计划结束</label>
                <input v-model="itemForm.endAt" type="date" class="pf-input" />
              </div>
              <div>
                <label class="pf-label">实际开始</label>
                <input v-model="itemForm.actualStartAt" type="date" class="pf-input" />
              </div>
              <div>
                <label class="pf-label">实际完成</label>
                <input v-model="itemForm.actualEndAt" type="date" class="pf-input" />
              </div>
            </div>
            <div>
              <label class="pf-label">排序值</label>
              <input v-model.number="itemForm.sortOrder" type="number" min="0" class="pf-input" />
            </div>
          </div>
        </details>
      </div>
      <template #footer>
        <UButton color="neutral" variant="outline" size="sm" @click="itemOpen = false">取消</UButton>
        <UButton size="sm" :loading="itemSaving" :disabled="!itemForm.title.trim()" @click="submitItem">
          {{ itemEditing ? '保存修改' : '创建工作项' }}
        </UButton>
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
      :open="!!pendingDelete"
      :title="deleteDialogTitle"
      :message="deleteDialogMessage"
      confirm-text="移入回收站"
      :loading="deleting"
      @close="pendingDelete = null"
      @confirm="confirmDelete"
    />
  </div>
</template>
