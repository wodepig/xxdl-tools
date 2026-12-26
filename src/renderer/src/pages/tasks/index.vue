<script setup lang="ts">
/**
 * 一级「任务」菜单：跨项目任务列表（参考 DevDesk `#tasks`）。
 *
 * 页头新建 + 状态/优先级筛选 + 所属项目 / 模块筛选 + 搜索；列表展示描述 / 优先级 /
 * 模块 / 提示词数。点击行用 `?task=<id>` 下钻到 TaskWorkbench 任务→提示词界面，
 * 与项目详情「看板 / 任务」Tab 复用同一组件（页面内下钻，不新增路由）。
 *
 * 数据范围：active 视图项目下的任务 + 未绑定项目任务；归档 / 回收站项目任务不展示。
 * 原「待办」(todo_item 表) 完全独立，互不影响。
 */
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useProjectStore } from '../../stores/projectStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useToast } from '../../composables/useToast'
import { usePageLifecycle } from '../../composables/layout/usePageLifecycle'
import ProjectModal from '../../components/project/ProjectModal.vue'
import TaskWorkbench from '../../components/project/TaskWorkbench.vue'
import TaskChips from '../../components/project/TaskChips.vue'
import {
  WORK_STATUS_OPTIONS,
  TASK_KIND_OPTIONS,
  PRIORITY_CHIP_OPTIONS,
  dateInputToTs,
  formatDate,
  taskKindTone
} from '../../components/project/form-utils'
import {
  WORK_STATUS_LABELS,
  PRIORITY_LABELS,
  TASK_KIND_LABELS,
  TASK_KIND_ICONS
} from '../../../../shared/types/project'
import type {
  ProjectTask,
  ProjectTaskDraft,
  WorkStatus,
  Priority,
  TaskKind
} from '../../../../shared/types/project'
import '../../assets/desk.css'
import '../../assets/project.css'
import '../../assets/detail.css'

const route = useRoute()
const router = useRouter()
const store = useProjectStore()
const settingsStore = useSettingsStore()
const { notify } = useToast()

const activeTaskId = computed<string | null>(() => {
  const t = route.query.task
  return typeof t === 'string' && t ? t : null
})
async function refreshTaskPage(): Promise<void> {
  // 任务页以 active 视图为真源：从归档 / 回收站切回来时自动收敛
  if (store.view.value !== 'active') await store.setView('active')
  else await store.refresh()
}
onMounted(refreshTaskPage)
usePageLifecycle({ onActivate: refreshTaskPage })

function projectName(id: string | null): string {
  if (!id) return '未绑定项目'
  return store.projects.value.find((p) => p.id === id)?.name ?? '未知项目'
}

/** 归档 / 回收站项目不在 projects（active 视图）里，其任务一并排除 */
const allowedTasks = computed<ProjectTask[]>(() =>
  store.tasks.value.filter(
    (t) => t.projectId === null || store.projects.value.some((p) => p.id === t.projectId)
  )
)
const projectOptions = computed(() => [
  { value: '', label: '全部项目' },
  { value: '__unbound__', label: '未绑定项目' },
  ...store.projects.value.map((p) => ({ value: p.id, label: p.name }))
])
/** 表单用：含“未绑定项目”空值项 */
const formProjectOptions = computed(() => [
  { value: '', label: '未绑定项目' },
  ...store.projects.value.map((p) => ({ value: p.id, label: p.name }))
])

type FilterKey = 'all' | 'pending' | 'in_progress' | 'completed' | 'high'
const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'pending', label: '待办' },
  { key: 'in_progress', label: '进行中' },
  { key: 'completed', label: '已完成' },
  { key: 'high', label: '高优先级' }
]
const filter = ref<FilterKey>('all')
const kindFilter = ref<'all' | TaskKind>('all')
const projectFilter = ref('')
const moduleFilter = ref('')
const search = ref('')
const kindFilterOptions = [
  { value: 'all', label: '全部类型' },
  ...TASK_KIND_OPTIONS.map((o) => ({ value: o.value, label: o.label }))
]
/** 模块筛选跟随项目筛选：未选具体项目时禁用（跨项目模块重名会误导） */
const moduleFilterOptions = computed(() => {
  const pid = projectFilter.value && projectFilter.value !== '__unbound__' ? projectFilter.value : null
  const list = pid ? store.modules.value.filter((m) => m.projectId === pid) : []
  return [{ value: '', label: '全部模块' }, ...list.map((m) => ({ value: m.id, label: m.name }))]
})
watch(projectFilter, () => {
  moduleFilter.value = ''
})


/** 任务下的提示词条数（store 里按任务聚合，只读） */
function promptCountOf(t: ProjectTask): number {
  return store.promptCounts.value[t.id] ?? 0
}
function moduleName(id: string | null): string {
  if (!id) return ''
  return store.modules.value.find((m) => m.id === id)?.name ?? ''
}
const PRIO_CLASS: Record<number, string> = { 0: 'p-low', 1: 'p-low', 2: 'p-mid', 3: 'p-high' }

const rows = computed<ProjectTask[]>(() => {
  const kw = search.value.trim().toLowerCase()
  const arr = allowedTasks.value.filter((t) => {
    if (filter.value === 'high' && t.priority !== 3) return false
    if (filter.value !== 'all' && filter.value !== 'high' && t.status !== filter.value) return false
    if (kindFilter.value !== 'all' && t.kind !== kindFilter.value) return false
    if (projectFilter.value === '__unbound__' && t.projectId !== null) return false
    if (projectFilter.value && projectFilter.value !== '__unbound__' && t.projectId !== projectFilter.value)
      return false
    if (moduleFilter.value && t.moduleId !== moduleFilter.value) return false
    if (!kw) return true
    return (
      t.title.toLowerCase().includes(kw) ||
      t.description.toLowerCase().includes(kw) ||
      projectName(t.projectId).toLowerCase().includes(kw)
    )
  })
  return arr.sort(
    (a, b) =>
      Number(a.status === 'completed') - Number(b.status === 'completed') ||
      b.priority - a.priority ||
      b.updatedAt - a.updatedAt
  )
})
const activeRows = computed(() => rows.value.filter((t) => t.status !== 'completed'))
const doneRows = computed(() => rows.value.filter((t) => t.status === 'completed'))
const taskGroups = computed(() => {
  const groups: { key: 'active' | 'done'; rows: ProjectTask[] }[] = []
  if (activeRows.value.length) groups.push({ key: 'active', rows: activeRows.value })
  if (doneRows.value.length) groups.push({ key: 'done', rows: doneRows.value })
  return groups
})
/** 混合列表中已完成默认折叠；切到「已完成」筛选时强制展开，与待办页一致 */
const doneCollapsed = ref(true)
const doneSectionCollapsed = computed(() => filter.value !== 'completed' && doneCollapsed.value)
function toggleDoneGroup(): void {
  if (filter.value !== 'completed') doneCollapsed.value = !doneCollapsed.value
}
const pendingCount = computed(() => allowedTasks.value.filter((t) => t.status !== 'completed').length)

function openTask(id: string): void {
  void router.push({ name: 'tasks', query: { ...route.query, task: id } })
}
function back(): void {
  const q = { ...route.query }
  delete q.task
  void router.push({ name: 'tasks', query: q })
}

/** 收藏到左侧「任务」菜单：与项目详情任务列表、工具固定共用 app_settings.pinnedTasks */
async function toggleFav(id: string): Promise<void> {
  const willFav = !settingsStore.isTaskPinned(id)
  await settingsStore.toggleTaskPinned(id)
  notify(willFav ? '已收藏到左侧任务菜单' : '已取消收藏', willFav ? 'success' : 'info')
}

async function toggleDone(t: ProjectTask): Promise<void> {
  const next: WorkStatus = t.status === 'completed' ? 'pending' : 'completed'
  const draft: ProjectTaskDraft = {
    projectId: t.projectId,
    moduleId: t.moduleId,
    title: t.title,
    description: t.description,
    kind: t.kind,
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
  notify(res.ok ? (next === 'completed' ? '任务已完成' : '任务已恢复待办') : res.error ?? '操作失败', res.ok ? 'success' : 'error')
}

// ——— 新建任务 ———

const createOpen = ref(false)
const saving = ref(false)
const form = reactive({
  title: '',
  description: '',
  kind: 'task' as TaskKind,
  projectId: '',
  moduleId: '',
  status: 'pending' as WorkStatus,
  priority: 2 as Priority,
  endAt: ''
})
/** 表单模块选项：跟随所选项目 */
const formModuleOptions = computed(() => [
  { value: '', label: '不归属模块' },
  ...store.modules.value
    .filter((m) => m.projectId === form.projectId)
    .map((m) => ({ value: m.id, label: m.name }))
])
/** 表单换项目后，旧模块 id 不再属于该项目，直接清空 */
watch(
  () => form.projectId,
  () => {
    form.moduleId = ''
  }
)

function setKind(value: string | number): void {
  form.kind = String(value) as TaskKind
}
function setPriority(value: string | number): void {
  form.priority = Number(value) as Priority
}
function setModule(value: string | number): void {
  form.moduleId = String(value)
}
function startCreate(): void {
  Object.assign(form, {
    title: '',
    description: '',
    kind: 'task',
    projectId: '',
    moduleId: '',
    status: 'pending',
    priority: 2,
    endAt: ''
  })
  createOpen.value = true
}
async function submit(): Promise<void> {
  if (!form.title.trim() || saving.value) return
  saving.value = true
  try {
    const draft: ProjectTaskDraft = {
      projectId: form.projectId || null,
      moduleId: form.moduleId || null,
      title: form.title.trim(),
      description: form.description,
      kind: form.kind,
      status: form.status,
      priority: form.priority,
      progress: 0,
      startAt: null,
      endAt: dateInputToTs(form.endAt),
      actualStartAt: null,
      actualEndAt: null,
      sortOrder: allowedTasks.value.length
    }
    const res = await store.createTask(draft)
    if (res.ok) {
      notify('任务已创建')
      createOpen.value = false
    } else notify(res.error ?? '创建失败', 'error')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <!-- 下钻：与项目详情共用同一个两栏工作项界面 -->
  <div v-if="activeTaskId" class="tk-detail-host">
    <TaskWorkbench :task-id="activeTaskId || ''" @back="back" />
  </div>

  <div v-else class="ds-content">
    <div class="ds-page-head">
      <div>
        <h1 class="ds-page-title">任务列表</h1>
        <p class="ds-page-desc">按项目、模块、优先级与推进状态管理全部任务；点击任务进入它的提示词。</p>
      </div>
      <button class="tk-btn primary" @click="startCreate">
        <UIcon name="i-heroicons-plus" :size="14" />新建任务
      </button>
    </div>

    <div class="tk-toolbar">
      <div class="ds-chip-row">
        <button
          v-for="f in FILTERS"
          :key="f.key"
          class="ds-chip"
          :class="{ active: filter === f.key }"
          @click="filter = f.key"
        >
          {{ f.label }}
        </button>
        <span class="tk-toolbar-count">{{ pendingCount }} 项未完成</span>
      </div>
      <div class="tk-toolbar-right">
        <AppSelect
          v-model="kindFilter"
          :options="kindFilterOptions"
          size="sm"
          class="!w-[116px]"
          title="按任务类型筛选"
        />
        <AppSelect
          v-model="projectFilter"
          :options="projectOptions"
          size="sm"
          class="!w-[170px]"
          title="按所属项目筛选"
          searchable
        />
        <AppSelect
          v-model="moduleFilter"
          :options="moduleFilterOptions"
          size="sm"
          class="!w-[140px]"
          :disabled="!moduleFilterOptions.length || moduleFilterOptions.length === 1"
          title="按模块筛选（先选具体项目）"
        />
        <input v-model="search" class="tk-input tk-search" placeholder="搜索任务 / 描述 / 项目…" />
      </div>
    </div>

    <div class="tk-task-card">
      <section
        v-for="g in taskGroups"
        :key="g.key"
        class="tk-task-section"
        :class="[`is-${g.key}`, { 'is-collapsed': g.key === 'done' && doneSectionCollapsed }]"
      >
        <button
          v-if="g.key === 'done'"
          type="button"
          class="tk-task-done-head"
          :aria-expanded="!doneSectionCollapsed"
          @click="toggleDoneGroup"
        >
          <span class="tk-task-done-dot" />
          <span class="tk-task-done-title">已完成</span>
          <span class="tk-task-done-count">{{ doneRows.length }}</span>
          <UIcon
            :name="doneSectionCollapsed ? 'i-heroicons-chevron-right' : 'i-heroicons-chevron-down'"
            :size="14"
            class="tk-task-done-chevron"
          />
        </button>
        <template v-if="g.key !== 'done' || !doneSectionCollapsed">
          <div
            v-for="t in g.rows"
            :key="t.id"
            class="tk-task"
            :class="{ 'is-done': t.status === 'completed' }"
            @click="openTask(t.id)"
          >
            <button
              class="tk-check"
              :class="{ done: t.status === 'completed' }"
              title="切换完成状态"
              @click.stop="toggleDone(t)"
            >
              <UIcon v-if="t.status === 'completed'" name="i-heroicons-check" :size="13" />
            </button>
            <div class="tk-task-main">
              <div class="tk-task-title"><span class="tk-seq">#{{ t.seq }}</span>{{ t.title }}</div>
              <div class="tk-task-desc">{{ t.description || '暂无描述' }}</div>
              <div class="tk-task-sub">
                <span class="pd-badge sm" :class="taskKindTone(t.kind)">
                  <UIcon :name="TASK_KIND_ICONS[t.kind]" :size="11" />{{ TASK_KIND_LABELS[t.kind] }}
                </span>
                <span><UIcon name="i-heroicons-folder" :size="12" />{{ projectName(t.projectId) }}</span>
                <span class="tk-prio" :class="PRIO_CLASS[t.priority]">{{ PRIORITY_LABELS[t.priority] }}优先级</span>
                <span><UIcon name="i-heroicons-clock" :size="12" />{{ formatDate(t.endAt) }}</span>
                <span v-if="moduleName(t.moduleId)"><UIcon name="i-heroicons-cube" :size="12" />{{ moduleName(t.moduleId) }}</span>
                <span><UIcon name="i-heroicons-document-text" :size="12" />{{ promptCountOf(t) }} 条提示词</span>
              </div>
            </div>
            <button
              class="tk-pin"
              :class="{ on: settingsStore.isTaskPinned(t.id) }"
              :title="settingsStore.isTaskPinned(t.id) ? '取消收藏（从左侧任务菜单移除）' : '收藏到左侧任务菜单'"
              @click.stop="toggleFav(t.id)"
            >
              <UIcon
                :name="settingsStore.isTaskPinned(t.id) ? 'i-heroicons-bookmark-solid' : 'i-heroicons-bookmark'"
                :size="15"
              />
            </button>
            <span class="tk-badge" :class="'tk-s-' + t.status">{{ WORK_STATUS_LABELS[t.status] }}</span>
          </div>
        </template>
      </section>
      <div v-if="!rows.length" class="tk-empty" style="padding: 40px 14px">
        {{ search || filter !== 'all' || kindFilter !== 'all' || projectFilter || moduleFilter ? '没有符合条件的任务' : '还没有任务' }}
      </div>
    </div>

    <ProjectModal :open="createOpen" title="新建任务" subtitle="可归属到某个项目，也可不绑定项目" @close="createOpen = false">
      <div class="tk-form">
        <div class="tk-field">
          <label>任务名称 *</label>
          <input v-model="form.title" class="tk-input" placeholder="例如：工作台侧边栏路由与视图切换" maxlength="200" />
        </div>
        <div class="tk-field">
          <label>描述</label>
          <textarea v-model="form.description" class="tk-textarea" rows="3" placeholder="任务描述 / 验收标准 / 备注…" />
        </div>
        <div class="tk-form-row">
          <div class="tk-field">
            <label>所属项目</label>
            <AppSelect v-model="form.projectId" :options="formProjectOptions" />
          </div>
          <div class="tk-field">
            <label>状态</label>
            <AppSelect v-model="form.status" :options="WORK_STATUS_OPTIONS" />
          </div>
        </div>
        <div class="tk-field">
          <label>任务类型</label>
          <TaskChips
            :model-value="form.kind"
            :options="TASK_KIND_OPTIONS"
            aria-label="任务类型"
            @update:model-value="setKind"
          />
        </div>
        <div class="tk-field">
          <label>优先级</label>
          <TaskChips
            :model-value="form.priority"
            :options="PRIORITY_CHIP_OPTIONS"
            aria-label="优先级"
            @update:model-value="setPriority"
          />
        </div>
        <div class="tk-field">
          <label>截止日期</label>
          <input v-model="form.endAt" type="date" class="tk-input" />
        </div>
        <div class="tk-field">
          <label>模块（可选）</label>
          <TaskChips
            :model-value="form.moduleId"
            :options="formModuleOptions"
            :disabled="!form.projectId"
            aria-label="归属模块"
            @update:model-value="setModule"
          />
          <p v-if="!form.projectId" class="tk-field-hint">先选择所属项目，再选择模块。</p>
        </div>
      </div>
      <template #footer>
        <button class="tk-btn" @click="createOpen = false">取消</button>
        <button class="tk-btn primary" :disabled="saving || !form.title.trim()" @click="submit">创建任务</button>
      </template>
    </ProjectModal>
  </div>
</template>
