<script setup lang="ts">
/**
 * 项目详情页（v2 布局，2026-12-08）。
 *
 * 结构：头部 → 一行指标（KPI）→ Tab（吸顶、记住上次）→ 内容 + 右侧栏（关键信息 / 图表 / 动态 / 快捷 / 最近任务）。
 * 相对上一版的变化：
 *  - 原来「环图 + 4 张指标卡 + 3 张分布图」占 388px，Tab 在 643px 处；现在 KPI 压成一行、图表移入右侧栏；
 *  - 「看板 / 任务」合并为一个 Tab，内部切换看板 / 列表；
 *  - Tab 吸顶并按项目记住上次停留；右侧常驻「＋ 新建」；
 *  - 图表行可点：任务状态 / 模块 / 线索状态都会带筛选跳到对应 Tab。
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { LocationQueryRaw } from 'vue-router'
import { useProjectStore } from '../../stores/projectStore'
import { useLeadStore } from '../../stores/leadStore'
import type { LeadStatus } from '../../../../shared/types/lead'
import { TASK_KINDS, TASK_KIND_LABELS } from '../../../../shared/types/project'
import type { TaskKind } from '../../../../shared/types/project'
import TaskWorkbench from './TaskWorkbench.vue'
import DetailHead from './detail/DetailHead.vue'
import DetailKpi from './detail/DetailKpi.vue'
import DetailSide from './detail/DetailSide.vue'
import DetailBoard from './detail/DetailBoard.vue'
import DetailList from './detail/DetailList.vue'
import DetailModules from './detail/DetailModules.vue'
import DetailLeads from './detail/DetailLeads.vue'
import DetailPrompts from './detail/DetailPrompts.vue'
import DetailDocs from './detail/DetailDocs.vue'
import DetailActivity from './detail/DetailActivity.vue'
import { buildActivities } from './detail/activity-utils'

const emit = defineEmits<{ back: [] }>()
const props = withDefaults(defineProps<{ projectId?: string | null }>(), {
  projectId: undefined
})

const store = useProjectStore()
const leadStore = useLeadStore()
const route = useRoute()
const router = useRouter()

// ——— Tab（合并看板/任务；吸顶；按项目记住） ———

type TabKey = 'task' | 'module' | 'leads' | 'prompts' | 'docs' | 'activity'
const TAB_KEY_PREFIX = 'xxdl-tools:project-tab:'
const TAB_ORDER: TabKey[] = ['task', 'module', 'leads', 'prompts', 'docs', 'activity']

function readTab(projectId: string | null): TabKey {
  const queryTab = typeof route.query.ptab === 'string' ? route.query.ptab : ''
  if (queryTab && (TAB_ORDER as string[]).includes(queryTab)) return queryTab as TabKey
  try {
    const raw = projectId ? window.localStorage.getItem(TAB_KEY_PREFIX + projectId) : null
    // 兼容旧键：board 已并入 task
    const v = raw === 'board' ? 'task' : raw
    if (v && (TAB_ORDER as string[]).includes(v)) return v as TabKey
  } catch {
    // 忽略
  }
  return 'task'
}
const projView = ref<TabKey>('task')
/** 任务 Tab 内部视图：看板 / 列表 */
const taskView = ref<'board' | 'list'>('board')

/** 筛选（由右侧栏图表点击带入） */
const statusFilter = ref<'' | 'pending' | 'in_progress' | 'completed'>('')
const moduleFilter = ref('')
const kindFilter = ref<'' | TaskKind>('')
const kindOptions = computed(() => [
  { value: '', label: '全部类型' },
  ...TASK_KINDS.map((k) => ({ value: k, label: TASK_KIND_LABELS[k] }))
])

/** 子组件实例：供「＋ 新建」直接打开对应表单 */
const listRef = ref<InstanceType<typeof DetailList> | null>(null)
const modulesRef = ref<InstanceType<typeof DetailModules> | null>(null)
const leadsRef = ref<InstanceType<typeof DetailLeads> | null>(null)
const docsRef = ref<InstanceType<typeof DetailDocs> | null>(null)

function setTab(key: TabKey): void {
  projView.value = key
  if (key !== 'task') {
    statusFilter.value = ''
    moduleFilter.value = ''
    kindFilter.value = ''
  }

}

// ——— 任务下钻 ———

const activeTaskId = computed<string | null>(() => {
  const t = route.query.task
  return typeof t === 'string' && t ? t : null
})
function openTask(id: string): void {
  void router.push({ name: 'project', query: { ...route.query, task: id } })
}
function closeTask(): void {
  const q: LocationQueryRaw = { ...route.query }
  delete q.task
  void router.push({ name: 'project', query: q })
}

// ——— 数据 ———

const pid = computed<string | null>(() =>
  props.projectId !== undefined ? props.projectId : store.currentProjectId.value
)
const project = computed(() => store.projects.value.find((p) => p.id === pid.value) ?? null)
const tasks = computed(() => store.tasks.value.filter((t) => t.projectId === pid.value))
const modules = computed(() => store.modules.value.filter((m) => m.projectId === pid.value))
const prompts = computed(() => store.projectPrompts.value)
const assets = computed(() => store.assets.value.filter((a) => a.projectId === pid.value))
const leads = computed(() => leadStore.items.value)
const dicts = computed(() => leadStore.dicts.value)

const moduleOptions = computed(() => [
  { value: '', label: '全部模块' },
  ...modules.value.map((m) => ({ value: m.id, label: m.name }))
])

const filteredTasks = computed(() =>
  tasks.value.filter((t) => {
    if (statusFilter.value && t.status !== statusFilter.value) return false
    if (moduleFilter.value && t.moduleId !== moduleFilter.value) return false
    if (kindFilter.value && t.kind !== kindFilter.value) return false
    return true
  })
)

const taskBy = computed(() => ({
  todo: tasks.value.filter((t) => t.status === 'pending' || t.status === 'cancelled').length,
  doing: tasks.value.filter((t) => t.status === 'in_progress').length,
  done: tasks.value.filter((t) => t.status === 'completed').length
}))
const promptTotal = computed(() => prompts.value.length)

const MODULE_BAR_COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#8b5cf6']
/** 模块任务分布：带 id 供右侧栏点击筛选 */
const moduleBars = computed(() => {
  const rows = modules.value
    .map((m) => ({
      id: m.id,
      label: m.name,
      value: tasks.value.filter((t) => t.moduleId === m.id).length,
      color: m.color ?? 'var(--ds-text-3)'
    }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 5)
    .map((r, i) => ({
      ...r,
      color: r.color === 'var(--ds-text-3)' ? MODULE_BAR_COLORS[i % MODULE_BAR_COLORS.length] : r.color
    }))
  const rest = tasks.value.filter((t) => !t.moduleId).length
  if (rest > 0) rows.push({ id: '', label: '未归属', value: rest, color: 'var(--ds-text-3)' })
  return rows
})

const progress = computed(() =>
  tasks.value.length ? Math.round((taskBy.value.done / tasks.value.length) * 100) : 0
)
const leadBy = computed<Record<LeadStatus, number>>(() => leadStore.stats.value.byStatus)
const leadTotal = computed(() => leadStore.stats.value.total)
const leadConverted = computed(() => leadStore.stats.value.converted)

const recentActivities = computed(() =>
  buildActivities({ tasks: tasks.value, prompts: prompts.value, assets: assets.value, leads: leads.value, limit: 4 })
)
const recentTasks = computed(() =>
  [...tasks.value].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 3)
)

const tabs = computed<{ key: TabKey; label: string; cnt: number }[]>(() => [
  { key: 'task', label: '任务', cnt: tasks.value.length },
  { key: 'module', label: '模块', cnt: modules.value.length },
  { key: 'leads', label: '线索', cnt: leadTotal.value },
  { key: 'prompts', label: '提示词', cnt: promptTotal.value },
  { key: 'docs', label: '资料库', cnt: assets.value.length },
  {
    key: 'activity',
    label: '动态',
    cnt: tasks.value.length + prompts.value.length + assets.value.length + leadTotal.value
  }
])

const tagOptions = computed(() =>
  dicts.value.filter((d) => d.type === 'project_tag').map((d) => d.code)
)

// ——— 图表点击 → 带筛选跳转 ———

function filterByTaskStatus(status: 'pending' | 'in_progress' | 'completed'): void {
  projView.value = 'task'
  statusFilter.value = status
  moduleFilter.value = ''
  taskView.value = 'list'
}
function filterByModule(moduleId: string): void {
  projView.value = 'task'
  moduleFilter.value = moduleId
  statusFilter.value = ''
  taskView.value = 'list'
}
function filterByLeadStatus(status: LeadStatus): void {
  projView.value = 'leads'
  void leadStore.setStatus(status)
}
function clearFilters(): void {
  statusFilter.value = ''
  moduleFilter.value = ''
  void leadStore.setStatus('all')
}

// ——— ＋ 新建 ———

const createOpen = ref(false)
function startCreate(kind: 'task' | 'module' | 'lead' | 'doc'): void {
  createOpen.value = false
  if (kind === 'task') {
    projView.value = 'task'
    // 新建表单在列表视图里：看板是只读分组，先切过去再打开
    taskView.value = 'list'
  }
  else if (kind === 'module') projView.value = 'module'
  else if (kind === 'lead') projView.value = 'leads'
  else projView.value = 'docs'
  // 等 Tab 渲染完再打开对应表单
  void nextTick(() => {
    if (kind === 'task') listRef.value?.openForm()
    else if (kind === 'module') modulesRef.value?.startCreate()
    else if (kind === 'lead') leadsRef.value?.openCreate()
    else docsRef.value?.openCreate()
  })
}

// ——— 项目内快速搜索（⌘K） ———

const searchOpen = ref(false)
const searchQuery = ref('')
const searchResults = computed(() => {
  const kw = searchQuery.value.trim().toLowerCase()
  if (!kw) return tasks.value.slice(0, 6)
  return tasks.value.filter((t) => t.title.toLowerCase().includes(kw) || t.description.toLowerCase().includes(kw)).slice(0, 8)
})
function openSearch(): void {
  searchQuery.value = ''
  searchOpen.value = true
}
function onGlobalKeydown(e: KeyboardEvent): void {
  const mod = e.metaKey || e.ctrlKey
  if (mod && e.key.toLowerCase() === 'f') {
    e.preventDefault()
    openSearch()
  } else if (e.key === 'Escape') {
    searchOpen.value = false
    createOpen.value = false
  }
}

// ——— 数据刷新 ———

async function refreshAll(): Promise<void> {
  await Promise.all([store.refresh(), leadStore.refresh()])
  await store.loadProjectPrompts(pid.value)
}
async function onTaskCreated(): Promise<void> {
  await store.refresh()
  await store.loadProjectPrompts(pid.value)
}
async function onDataChanged(): Promise<void> {
  await leadStore.refresh()
}

/** 从任务详情返回时刷新项目级数据：任务可能被删除/改状态，KPI 与提示词统计要同步 */
watch(activeTaskId, (now, prev) => {
  if (prev && !now) void refreshAll()
})

onMounted(async () => {
  projView.value = readTab(pid.value)
  await store.refresh()
  await store.loadProjectPrompts(pid.value)
  await leadStore.loadDicts()
  await leadStore.setProject(pid.value)
  document.addEventListener('keydown', onGlobalKeydown)
})

watch(pid, async (id) => {
  if (route.query.task) {
    const q: LocationQueryRaw = { ...route.query }
    delete q.task
    await router.replace({ name: 'project', query: q })
  }
  projView.value = readTab(id)
  clearFilters()
  await store.loadProjectPrompts(id)
  await leadStore.setProject(id)
})

/** 全局搜索 / 通知深链：?ptab=leads 等直接切内部 Tab */
watch(
  () => route.query.ptab,
  (v) => {
    if (typeof v === 'string' && (TAB_ORDER as string[]).includes(v)) {
      projView.value = v as TabKey
    }
  }
)

watch(projView, (v) => {
  try {
    if (pid.value) window.localStorage.setItem(TAB_KEY_PREFIX + pid.value, v)
  } catch {
    // 忽略
  }
})
</script>

<template>
  <div v-if="!project" class="pd-empty" style="padding-top: 80px">
    项目不存在或已被移出当前视图。
    <div class="sub"><button class="pd-btn sm" style="margin-top: 12px" @click="emit('back')">返回项目列表</button></div>
  </div>

  <TaskWorkbench v-else-if="activeTaskId" :task-id="activeTaskId || ''" @back="closeTask" />

  <div v-else class="pd-detail">
    <DetailHead
      :project="project"
      @updated="refreshAll"
      @archived="emit('back')"
    />

    <DetailKpi
      :progress="progress"
      :task-by="taskBy"
      :task-total="tasks.length"
      :prompt-total="promptTotal"
      :module-total="modules.length"
      :lead-by="leadBy"
      :lead-total="leadTotal"
      :lead-converted="leadConverted"
    />

    <!-- Tab：吸顶；筛选并入同一行，省掉单独一层 -->
    <div class="pd-tabs">
      <div class="pd-tabs-main">
        <button
          v-for="t in tabs"
          :key="t.key"
          class="pd-tab"
          :class="{ active: projView === t.key }"
          @click="setTab(t.key)"
        >
          {{ t.label }}<span class="cnt">{{ t.cnt }}</span>
        </button>
      </div>

      <!-- 任务筛选：状态 chips + 模块下拉 + 计数 + 视图切换 -->
      <div v-if="projView === 'task'" class="pd-tabs-filters">
        <button class="pd-chip sm" :class="{ active: !statusFilter }" @click="statusFilter = ''">全部</button>
        <button class="pd-chip sm" :class="{ active: statusFilter === 'pending' }" @click="statusFilter = 'pending'">待办</button>
        <button class="pd-chip sm" :class="{ active: statusFilter === 'in_progress' }" @click="statusFilter = 'in_progress'">进行中</button>
        <button class="pd-chip sm" :class="{ active: statusFilter === 'completed' }" @click="statusFilter = 'completed'">已完成</button>
        <AppSelect
          v-model="kindFilter"
          :options="kindOptions"
          size="sm"
          class="!w-[112px]"
          aria-label="按任务类型筛选"
        />
        <AppSelect
          v-model="moduleFilter"
          :options="moduleOptions"
          size="sm"
          class="!w-[116px]"
          :disabled="!modules.length"
          aria-label="按模块筛选"
        />
        <span class="pd-filter-count">{{ filteredTasks.length }}/{{ tasks.length }}</span>
        <div class="pd-seg" role="group" aria-label="任务视图">
          <button :class="{ active: taskView === 'board' }" @click="taskView = 'board'">看板</button>
          <button :class="{ active: taskView === 'list' }" @click="taskView = 'list'">列表</button>
        </div>
      </div>

      <!-- 线索筛选 -->
      <div v-else-if="projView === 'leads'" class="pd-tabs-filters">
        <button class="pd-chip sm" :class="{ active: leadStore.status.value === 'all' }" @click="leadStore.setStatus('all')">全部</button>
        <button class="pd-chip sm" :class="{ active: leadStore.status.value === 'new' }" @click="leadStore.setStatus('new')">新线索</button>
        <button class="pd-chip sm" :class="{ active: leadStore.status.value === 'following' }" @click="leadStore.setStatus('following')">跟进中</button>
        <button class="pd-chip sm" :class="{ active: leadStore.status.value === 'converted' }" @click="leadStore.setStatus('converted')">已转化</button>
        <button class="pd-chip sm" :class="{ active: leadStore.status.value === 'dropped' }" @click="leadStore.setStatus('dropped')">已搁置</button>
      </div>

      <div class="pd-tabs-actions">
        <button class="pd-icon-btn" title="项目内搜索任务（Ctrl / ⌘ + F）" @click="openSearch">
          <UIcon name="i-heroicons-magnifying-glass" :size="15" />
        </button>
        <div class="pd-menu-wrap">
          <button class="pd-btn primary sm" @click="createOpen = !createOpen">
            <UIcon name="i-heroicons-plus" :size="13" />新建
          </button>
          <div v-if="createOpen" class="pd-menu pd-menu-right">
            <button class="pd-menu-item" @click="startCreate('task')">
              <UIcon name="i-heroicons-rectangle-stack" :size="13" />新建任务
            </button>
            <button class="pd-menu-item" @click="startCreate('module')">
              <UIcon name="i-heroicons-cube" :size="13" />新建模块
            </button>
            <button class="pd-menu-item" @click="startCreate('lead')">
              <UIcon name="i-heroicons-light-bulb" :size="13" />新建线索
            </button>
            <button class="pd-menu-item" @click="startCreate('doc')">
              <UIcon name="i-heroicons-document" :size="13" />新建资料
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- 空项目引导 -->
    <div v-if="!tasks.length && projView === 'task'" class="pd-guide">
      <UIcon name="i-heroicons-sparkles" :size="22" />
      <div>
        <b>这个项目还没有任务</b>
        <div class="sub">任务下面挂提示词，模块用来给任务分类（可选）。</div>
      </div>
      <button class="pd-btn primary sm" @click="startCreate('task')">建第一个任务</button>
      <button class="pd-btn sm" @click="startCreate('module')">先建模块</button>
    </div>

    <div class="pd-grid">
      <div style="min-width: 0">
        <template v-if="projView === 'task'">
          <DetailBoard
            v-if="taskView === 'board'"
            :tasks="filteredTasks"
            :prompts="prompts"
            :modules="modules"
            @open="openTask"
            @open-list="taskView = 'list'"
          />
          <DetailList
            v-else
            :tasks="filteredTasks"
            :prompts="prompts"
            :modules="modules"
            ref="listRef"
            :project-id="pid"
            @open="openTask"
          />
        </template>
        <DetailModules
          v-else-if="projView === 'module'"
          ref="modulesRef"
          :project-id="pid"
          :modules="modules"
          :tasks="tasks"
          :prompts="prompts"
          @changed="refreshAll"
        />
        <DetailLeads
          v-else-if="projView === 'leads'"
          ref="leadsRef"
          :project-id="pid"
          :dicts="dicts"
          @changed="onDataChanged"
          @task-created="onTaskCreated"
        />
        <DetailPrompts
          v-else-if="projView === 'prompts'"
          :tasks="tasks"
          :prompts="prompts"
          @open="openTask"
        />
        <DetailDocs
          v-else-if="projView === 'docs'"
          ref="docsRef"
          :project-id="pid"
          :assets="assets"
          :dicts="dicts"
          @changed="refreshAll"
        />
        <DetailActivity
          v-else
          :tasks="tasks"
          :prompts="prompts"
          :assets="assets"
          :leads="leads"
        />
      </div>

      <DetailSide
        :project="project"
        :task-count="tasks.length"
        :prompt-count="promptTotal"
        :module-count="modules.length"
        :asset-count="assets.length"
        :lead-count="leadTotal"
        :progress="progress"
        :task-by="taskBy"
        :task-total="tasks.length"
        :module-bars="moduleBars"
        :lead-by="leadBy"
        :lead-total="leadTotal"
        :recent-activities="recentActivities"
        :recent-tasks="recentTasks"
        :tag-options="tagOptions"
        @filter-task="filterByTaskStatus"
        @filter-module="filterByModule"
        @filter-lead="filterByLeadStatus"
        @open-task="openTask"
        @go-tab="(k) => setTab(k as TabKey)"
        @create-task="startCreate('task')"
        @create="(kind) => startCreate(kind)"
        @open-search="openSearch"
      />
    </div>

    <!-- 项目内快速搜索 -->
    <div v-if="searchOpen" class="pd-search-mask" @click.self="searchOpen = false">
      <div class="pd-search-panel">
        <div class="pd-search-head">
          <UIcon name="i-heroicons-magnifying-glass" :size="15" />
          <input
            v-model="searchQuery"
            class="pd-search-input"
            placeholder="搜索本项目任务…（Esc 关闭）"
            autofocus
          />
        </div>
        <div class="pd-search-list">
          <button
            v-for="t in searchResults"
            :key="t.id"
            class="pd-search-item"
            @click="searchOpen = false; openTask(t.id)"
          >
            <span class="t">{{ t.title }}</span>
            <span class="d">{{ t.status === 'completed' ? '已完成' : t.status === 'in_progress' ? '进行中' : '待办' }}</span>
          </button>
          <div v-if="!searchResults.length" class="pd-stats-empty">没有匹配的任务</div>
        </div>
      </div>
    </div>
  </div>
</template>
