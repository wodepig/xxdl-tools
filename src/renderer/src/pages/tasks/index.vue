<script setup lang="ts">
/**
 * 一级「任务」菜单：跨项目任务列表（参考 DevDesk `#tasks`）。
 *
 * 页头新建 + 状态/优先级筛选 + 所属项目筛选 + 搜索；列表展示描述 / 优先级 /
 * 工作项数 / 提示词记录数。点击行用 `?task=<id>` 下钻到 TaskWorkbench 两栏界面，
 * 与项目详情「看板 / 任务」Tab 复用同一组件（页面内下钻，不新增路由）。
 *
 * 数据范围：active 视图项目下的任务 + 未绑定项目任务；归档 / 回收站项目任务不展示。
 * 原「待办」(todo_item 表) 完全独立，互不影响。
 */
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useProjectStore } from '../../stores/projectStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useToast } from '../../composables/useToast'
import ProjectModal from '../../components/project/ProjectModal.vue'
import TaskWorkbench from '../../components/project/TaskWorkbench.vue'
import {
  WORK_STATUS_OPTIONS,
  PRIORITY_OPTIONS,
  dateInputToTs,
  formatDate
} from '../../components/project/form-utils'
import {
  WORK_STATUS_LABELS,
  PRIORITY_LABELS
} from '../../../../shared/types/project'
import type {
  ProjectTask,
  ProjectTaskDraft,
  WorkStatus,
  Priority
} from '../../../../shared/types/project'
import '../../assets/desk.css'
import '../../assets/project.css'

const route = useRoute()
const router = useRouter()
const store = useProjectStore()
const settingsStore = useSettingsStore()
const { notify } = useToast()

const activeTaskId = computed<string | null>(() => {
  const t = route.query.task
  return typeof t === 'string' && t ? t : null
})
onMounted(async () => {
  // 任务页以 active 视图为真源：从归档 / 回收站切回来时自动收敛
  if (store.view.value !== 'active') await store.setView('active')
  else await store.refresh()
})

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

type FilterKey = 'all' | 'pending' | 'in_progress' | 'completed' | 'high'
const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'pending', label: '待办' },
  { key: 'in_progress', label: '进行中' },
  { key: 'completed', label: '已完成' },
  { key: 'high', label: '高优先级' }
]
const filter = ref<FilterKey>('all')
const projectFilter = ref('')
const search = ref('')

function itemCount(t: ProjectTask): number {
  return store.workItems.value.filter((w) => w.taskId === t.id).length
}
/** 提示词记录 = 有主提示词的工作项数 + 重要变更条数 */
function recordCount(t: ProjectTask): number {
  const items = store.workItems.value.filter((w) => w.taskId === t.id)
  return (
    items.filter((w) => w.prompt.trim()).length +
    items.reduce((n, w) => n + (store.changeCounts.value[w.id] ?? 0), 0)
  )
}
const PRIO_CLASS: Record<number, string> = { 0: 'p-low', 1: 'p-low', 2: 'p-mid', 3: 'p-high' }

const rows = computed<ProjectTask[]>(() => {
  const kw = search.value.trim().toLowerCase()
  const arr = allowedTasks.value.filter((t) => {
    if (filter.value === 'high' && t.priority !== 3) return false
    if (filter.value !== 'all' && filter.value !== 'high' && t.status !== filter.value) return false
    if (projectFilter.value === '__unbound__' && t.projectId !== null) return false
    if (projectFilter.value && projectFilter.value !== '__unbound__' && t.projectId !== projectFilter.value)
      return false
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
  notify(res.ok ? (next === 'completed' ? '任务已完成' : '任务已恢复待办') : res.error ?? '操作失败', res.ok ? 'success' : 'error')
}

// ——— 新建任务 ———

const createOpen = ref(false)
const saving = ref(false)
const form = reactive({
  title: '',
  description: '',
  projectId: '',
  status: 'pending' as WorkStatus,
  priority: 2 as Priority,
  endAt: ''
})
function startCreate(): void {
  Object.assign(form, {
    title: '',
    description: '',
    projectId: '',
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
      title: form.title.trim(),
      description: form.description,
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
        <p class="ds-page-desc">按项目、优先级与推进状态管理全部任务；点击任务进入工作项与提示词记录。</p>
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
        <select v-model="projectFilter" class="tk-select" title="按所属项目筛选">
          <option v-for="o in projectOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
        </select>
        <input v-model="search" class="tk-input tk-search" placeholder="搜索任务 / 描述 / 项目…" />
      </div>
    </div>

    <div class="tk-task-card">
      <div v-for="t in rows" :key="t.id" class="tk-task" @click="openTask(t.id)">
        <button
          class="tk-check"
          :class="{ done: t.status === 'completed' }"
          title="切换完成状态"
          @click.stop="toggleDone(t)"
        >
          <UIcon v-if="t.status === 'completed'" name="i-heroicons-check" :size="13" />
        </button>
        <div class="tk-task-main">
          <div class="tk-task-title">{{ t.title }}</div>
          <div class="tk-task-desc">{{ t.description || '暂无描述' }}</div>
          <div class="tk-task-sub">
            <span><UIcon name="i-heroicons-folder" :size="12" />{{ projectName(t.projectId) }}</span>
            <span class="tk-prio" :class="PRIO_CLASS[t.priority]">{{ PRIORITY_LABELS[t.priority] }}优先级</span>
            <span><UIcon name="i-heroicons-clock" :size="12" />{{ formatDate(t.endAt) }}</span>
            <span><UIcon name="i-heroicons-squares-2x2" :size="12" />{{ itemCount(t) }} 工作项 · {{ recordCount(t) }} 提示词</span>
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
      <div v-if="!rows.length" class="tk-empty" style="padding: 40px 14px">
        {{ search || filter !== 'all' || projectFilter ? '没有符合条件的任务' : '还没有任务' }}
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
          <textarea v-model="form.description" class="tk-textarea" rows="2" />
        </div>
        <div class="tk-field">
          <label>所属项目</label>
          <select v-model="form.projectId" class="tk-select">
            <option value="">未绑定项目</option>
            <option v-for="p in store.projects.value" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
        </div>
        <div class="tk-form-row">
          <div class="tk-field">
            <label>状态</label>
            <select v-model="form.status" class="tk-select">
              <option v-for="o in WORK_STATUS_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
          </div>
          <div class="tk-field">
            <label>优先级</label>
            <select v-model="form.priority" class="tk-select">
              <option v-for="o in PRIORITY_OPTIONS" :key="o.value" :value="Number(o.value)">{{ o.label }}</option>
            </select>
          </div>
          <div class="tk-field">
            <label>截止日期</label>
            <input v-model="form.endAt" type="date" class="tk-input" />
          </div>
        </div>
      </div>
      <template #footer>
        <button class="tk-btn" @click="createOpen = false">取消</button>
        <button class="tk-btn primary" :disabled="saving || !form.title.trim()" @click="submit">创建任务</button>
      </template>
    </ProjectModal>
  </div>
</template>
