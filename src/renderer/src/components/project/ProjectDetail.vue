<script setup lang="ts">
/**
 * 项目详情页（DevDesk 参考页 6 Tab 形态）。
 *
 * 头部信息 + 概览环图/统计 + 看板 / 列表 / 线索 / 提示词汇总 / 资料库 / 动态 六个 Tab。
 * 点看板或列表中的任务会下钻到 TaskWorkbench（保留原来的任务 / 工作项 / 主提示词三栏编辑能力）。
 * 分类与标记字典来自 project_dict，线索来自独立 project_lead 表。
 */
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useProjectStore } from '../../stores/projectStore'
import { useLeadStore } from '../../stores/leadStore'
import { useToast } from '../../composables/useToast'
import { ipcClient } from '../../ipc/client'
import { WORK_STATUS_OPTIONS, PRIORITY_OPTIONS } from './form-utils'
import type { ProjectTaskDraft, WorkStatus, Priority } from '../../../../shared/types/project'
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
const { notify } = useToast()

type TabKey = 'board' | 'list' | 'leads' | 'prompts' | 'docs' | 'activity'
const projView = ref<TabKey>('board')
const activeTaskId = ref<string | null>(null)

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
  { key: 'list', label: '列表', cnt: tasks.value.length },
  { key: 'leads', label: '线索', cnt: leadTotal.value },
  { key: 'prompts', label: '提示词汇总', cnt: promptTotal.value },
  { key: 'docs', label: '资料库', cnt: assets.value.length },
  { key: 'activity', label: '动态', cnt: tasks.value.length + workItems.value.length + assets.value.length + leadTotal.value }
])

const tagOptions = computed(() =>
  dicts.value.filter((d) => d.type === 'project_tag').map((d) => d.code)
)

// ——— 快速新建任务（看板 Tab 底部按钮） ———

const taskFormOpen = ref(false)
const taskSaving = ref(false)
const taskForm = reactive({
  title: '',
  status: 'pending' as WorkStatus,
  priority: 2 as Priority
})

function openTaskForm(): void {
  taskForm.title = ''
  taskForm.status = 'pending'
  taskForm.priority = 2
  taskFormOpen.value = true
}

async function submitTask(): Promise<void> {
  const title = taskForm.title.trim()
  if (!title || taskSaving.value || !pid.value) return
  taskSaving.value = true
  try {
    const draft: ProjectTaskDraft = {
      projectId: pid.value,
      title,
      description: '',
      status: taskForm.status,
      priority: taskForm.priority,
      progress: 0,
      startAt: null,
      endAt: null,
      actualStartAt: null,
      actualEndAt: null,
      sortOrder: tasks.value.length
    }
    const res = await ipcClient.project.createTask(draft)
    if (res.ok) {
      notify('任务已创建')
      taskFormOpen.value = false
      await store.refresh()
    } else {
      notify(res.error ?? '创建失败', 'error')
    }
  } finally {
    taskSaving.value = false
  }
}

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
  activeTaskId.value = null
  await leadStore.setProject(id)
})
</script>

<template>
  <div v-if="!project" class="pd-empty" style="padding-top: 80px">
    项目不存在或已被移出当前视图。
    <div class="sub"><button class="pd-btn sm" style="margin-top: 12px" @click="emit('back')">返回项目列表</button></div>
  </div>

  <!-- 点击任务后的下钻：保留原三栏任务 / 工作项 / 主提示词工作台 -->
  <TaskWorkbench v-else-if="activeTaskId" :project-id="pid" @back="activeTaskId = null" />

  <div v-else class="pd-detail">
    <!-- 面包屑 -->
    <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 16px; font-size: 12.5px">
      <button class="pd-btn ghost sm" @click="emit('back')">
        <UIcon name="i-heroicons-arrow-left" :size="14" />项目列表
      </button>
      <span style="color: var(--ds-text-3)">/</span>
      <span style="color: var(--ds-text-2)">项目详情</span>
      <span v-if="projView === 'leads'" style="color: var(--ds-text-3)">/ 线索</span>
    </div>

    <DetailHead
      :project="project"
      :task-count="tasks.length"
      :work-item-count="workItems.length"
      :lead-count="leadTotal"
      :tag-options="tagOptions"
      @updated="refreshAll"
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
          @open="activeTaskId = $event"
          @create="openTaskForm"
        />
        <DetailList
          v-else-if="projView === 'list'"
          :tasks="tasks"
          :work-items="workItems"
          @open="activeTaskId = $event"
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
          @open="activeTaskId = $event"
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

    <!-- 快速新建任务弹层 -->
    <div v-if="taskFormOpen" class="pd-card pd-form-card" style="margin-top: 18px">
      <div class="pd-card-head">
        <h3>新建任务</h3>
        <button class="pd-btn ghost sm" @click="taskFormOpen = false">取消</button>
      </div>
      <div class="pd-card-body">
        <div class="pd-field" style="margin-bottom: 12px">
          <label>任务标题 *</label>
          <input v-model="taskForm.title" class="pd-input" placeholder="任务标题" @keydown.enter.prevent="submitTask" />
        </div>
        <div class="pd-form-row">
          <div class="pd-field">
            <label>状态</label>
            <select v-model="taskForm.status" class="pd-select">
              <option v-for="o in WORK_STATUS_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
          </div>
          <div class="pd-field">
            <label>优先级</label>
            <select v-model="taskForm.priority" class="pd-select">
              <option v-for="o in PRIORITY_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
          </div>
        </div>
        <div class="pd-form-actions">
          <button class="pd-btn" @click="taskFormOpen = false">取消</button>
          <button class="pd-btn primary" :disabled="taskSaving || !taskForm.title.trim()" @click="submitTask">创建</button>
        </div>
      </div>
    </div>
  </div>
</template>
