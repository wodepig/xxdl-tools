<script setup lang="ts">
/**
 * 项目详情页（DevDesk 参考页 6 Tab 形态）。
 *
 * 头部信息 + 概览环图/统计 + 看板 / 任务 / 线索 / 提示词汇总 / 资料库 / 动态 六个 Tab。
 * 点看板或任务 Tab 中的任务会下钻到 TaskWorkbench 两栏界面（左工作项 / 右提示词记录）。
 * 「任务」Tab 自带行内新建（project:create-task），看板只做状态分组展示、不提供新增入口。
 * 分类与标记字典来自 project_dict，线索来自独立 project_lead 表。
 */
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { LocationQueryRaw } from 'vue-router'
import { useProjectStore } from '../../stores/projectStore'
import { useLeadStore } from '../../stores/leadStore'
import type { LeadStatus } from '../../../../shared/types/lead'
import TaskWorkbench from './TaskWorkbench.vue'
import DetailHead from './detail/DetailHead.vue'
import DetailOverview from './detail/DetailOverview.vue'
import DetailSide from './detail/DetailSide.vue'
import DetailBoard from './detail/DetailBoard.vue'
import DetailList from './detail/DetailList.vue'
import DetailLeads from './detail/DetailLeads.vue'
import DetailPrompts from './detail/DetailPrompts.vue'
import DetailDocs from './detail/DetailDocs.vue'
import DetailActivity from './detail/DetailActivity.vue'

const emit = defineEmits<{ back: [] }>()
const props = withDefaults(defineProps<{ projectId?: string | null }>(), {
  projectId: undefined
})

const store = useProjectStore()
const leadStore = useLeadStore()
const route = useRoute()
const router = useRouter()

type TabKey = 'board' | 'task' | 'leads' | 'prompts' | 'docs' | 'activity'
const projView = ref<TabKey>('board')
/** 任务下钻以 URL query 为真源：顶栏面包屑可据此把项目名渲染为可点击的返回入口 */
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

const pid = computed<string | null>(() =>
  props.projectId !== undefined ? props.projectId : store.currentProjectId.value
)
const project = computed(() => store.projects.value.find((p) => p.id === pid.value) ?? null)
const tasks = computed(() => store.tasks.value.filter((t) => t.projectId === pid.value))
const workItems = computed(() => store.workItems.value.filter((w) => w.projectId === pid.value))
const assets = computed(() => store.assets.value.filter((a) => a.projectId === pid.value))
const changes = computed(() => store.changes.value)
const leads = computed(() => leadStore.items.value)
const dicts = computed(() => leadStore.dicts.value)

const taskBy = computed(() => ({
  todo: tasks.value.filter((t) => t.status === 'pending' || t.status === 'cancelled').length,
  doing: tasks.value.filter((t) => t.status === 'in_progress').length,
  done: tasks.value.filter((t) => t.status === 'completed').length
}))
const wiBy = computed(() => ({
  todo: workItems.value.filter((w) => w.status === 'pending' || w.status === 'cancelled').length,
  doing: workItems.value.filter((w) => w.status === 'in_progress').length,
  done: workItems.value.filter((w) => w.status === 'completed').length
}))
const promptTotal = computed(() => workItems.value.filter((w) => w.prompt.trim()).length)
const progress = computed(() =>
  workItems.value.length ? Math.round((wiBy.value.done / workItems.value.length) * 100) : 0
)
const leadBy = computed<Record<LeadStatus, number>>(() => leadStore.stats.value.byStatus)
const leadTotal = computed(() => leadStore.stats.value.total)
const leadConverted = computed(() => leadStore.stats.value.converted)

const tabs = computed<{ key: TabKey; label: string; cnt: number }[]>(() => [
  { key: 'board', label: '看板', cnt: tasks.value.length },
  { key: 'task', label: '任务', cnt: tasks.value.length },
  { key: 'leads', label: '线索', cnt: leadTotal.value },
  { key: 'prompts', label: '提示词汇总', cnt: promptTotal.value },
  { key: 'docs', label: '资料库', cnt: assets.value.length },
  { key: 'activity', label: '动态', cnt: tasks.value.length + workItems.value.length + assets.value.length + leadTotal.value }
])

const tagOptions = computed(() =>
  dicts.value.filter((d) => d.type === 'project_tag').map((d) => d.code)
)

async function refreshAll(): Promise<void> {
  await Promise.all([store.refresh(), leadStore.refresh()])
}

async function onTaskCreated(): Promise<void> {
  await store.refresh()
}

async function onDataChanged(): Promise<void> {
  await leadStore.refresh()
}

onMounted(async () => {
  await store.refresh()
  await leadStore.loadDicts()
  await leadStore.setProject(pid.value)
})

watch(pid, async (id) => {
  // 切换项目时退出任务下钻，避免新项目详情里残留上一个项目的任务
  if (route.query.task) {
    const q: LocationQueryRaw = { ...route.query }
    delete q.task
    await router.replace({ name: 'project', query: q })
  }
  await leadStore.setProject(id)
})
</script>

<template>
  <div v-if="!project" class="pd-empty" style="padding-top: 80px">
    项目不存在或已被移出当前视图。
    <div class="sub"><button class="pd-btn sm" style="margin-top: 12px" @click="emit('back')">返回项目列表</button></div>
  </div>

  <!-- 点击任务后的下钻：保留原三栏任务 / 工作项 / 主提示词工作台 -->
  <TaskWorkbench
    v-else-if="activeTaskId"
    :task-id="activeTaskId || ''"
    @back="closeTask"
  />

  <div v-else class="pd-detail">
    <!-- 面包屑已取消：导航改由顶栏可点击面包屑 + 侧栏项目二级菜单承担 -->
    <DetailHead
      :project="project"
      :task-count="tasks.length"
      :work-item-count="workItems.length"
      :lead-count="leadTotal"
      :tag-options="tagOptions"
      @updated="refreshAll"
      @archived="emit('back')"
    />

    <DetailOverview
      :progress="progress"
      :task-by="taskBy"
      :task-total="tasks.length"
      :wi-by="wiBy"
      :wi-total="workItems.length"
      :prompt-total="promptTotal"
      :lead-by="leadBy"
      :lead-total="leadTotal"
      :lead-converted="leadConverted"
    />

    <div class="pd-tabs">
      <button
        v-for="t in tabs"
        :key="t.key"
        class="pd-tab"
        :class="{ active: projView === t.key }"
        @click="projView = t.key"
      >
        {{ t.label }}<span class="cnt">{{ t.cnt }}</span>
      </button>
    </div>

    <div class="pd-grid">
      <div style="min-width: 0">
        <DetailBoard
          v-if="projView === 'board'"
          :tasks="tasks"
          :work-items="workItems"
          @open="openTask"
        />
        <DetailList
          v-else-if="projView === 'task'"
          :tasks="tasks"
          :work-items="workItems"
          :project-id="pid"
          @open="openTask"
        />
        <DetailLeads
          v-else-if="projView === 'leads'"
          :project-id="pid"
          :dicts="dicts"
          @changed="onDataChanged"
          @task-created="onTaskCreated"
        />
        <DetailPrompts
          v-else-if="projView === 'prompts'"
          :tasks="tasks"
          :work-items="workItems"
          @open="openTask"
        />
        <DetailDocs
          v-else-if="projView === 'docs'"
          :project-id="pid"
          :assets="assets"
          :dicts="dicts"
          @changed="refreshAll"
        />
        <DetailActivity
          v-else
          :tasks="tasks"
          :work-items="workItems"
          :assets="assets"
          :leads="leads"
          :changes="changes"
        />
      </div>

      <DetailSide
        :project="project"
        :task-count="tasks.length"
        :work-item-count="workItems.length"
        :asset-count="assets.length"
        :lead-count="leadTotal"
        :progress="progress"
      />
    </div>
  </div>
</template>
