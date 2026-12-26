<script setup lang="ts">
/**
 * 项目详情「任务」Tab：任务表格 + 行内新建。
 * 点击行下钻到任务详情（提示词界面）；新建走 project:create-task，成功后刷新单例 store，
 * 父组件的概览 / 看板 / 侧栏计数会随之自动更新。
 */
import { computed, reactive, ref, watch } from 'vue'
import { formatDate, WORK_STATUS_OPTIONS, TASK_KIND_OPTIONS, PRIORITY_CHIP_OPTIONS, taskKindTone } from '../form-utils'
import { WORK_STATUS_LABELS, PRIORITY_LABELS, TASK_KIND_LABELS } from '../../../../../shared/types/project'
import type {
  ProjectTask,
  ProjectPrompt,
  ProjectModule,
  WorkStatus,
  ProjectTaskDraft,
  Priority,
  TaskKind
} from '../../../../../shared/types/project'
import { ipcClient } from '../../../ipc/client'
import { useProjectStore } from '../../../stores/projectStore'
import { useSettingsStore } from '../../../stores/settingsStore'
import { useToast } from '../../../composables/useToast'
import TaskChips from '../TaskChips.vue'

const props = defineProps<{
  tasks: ProjectTask[]
  prompts: ProjectPrompt[]
  modules: ProjectModule[]
  projectId: string | null
}>()
const emit = defineEmits<{ open: [id: string] }>()

const store = useProjectStore()
const settingsStore = useSettingsStore()
const { notify } = useToast()

/** 收藏到左侧「任务」菜单；写 app_settings.pinnedTasks，与工具收藏同构 */
async function togglePin(id: string): Promise<void> {
  const willPin = !settingsStore.isTaskPinned(id)
  await settingsStore.toggleTaskPinned(id)
  notify(willPin ? '已收藏到左侧任务菜单' : '已取消收藏', 'success')
}

const STATUS_CLASS: Record<WorkStatus, string> = {
  pending: 's-plan',
  in_progress: 's-doing',
  completed: 's-done',
  cancelled: 's-hold'
}
const PRIO_CLASS: Record<number, string> = { 0: 'p-low', 1: 'p-low', 2: 'p-mid', 3: 'p-high' }

const moduleOptions = computed(() => [
  { value: '', label: '未归属模块' },
  ...props.modules.map((m) => ({ value: m.id, label: m.name, title: m.name }))
])

function setKind(value: string | number): void {
  form.kind = String(value) as TaskKind
}
function setPriority(value: string | number): void {
  form.priority = Number(value) as Priority
}
function setModule(value: string | number): void {
  form.moduleId = String(value)
}

/** 首页最多展示这么多条，避免任务多了把页面拉成一条长列 */
const PAGE_SIZE = 20
const showAll = ref(false)

const rows = computed(() =>
  props.tasks.map((t) => ({
    task: t,
    promptCount: props.prompts.filter((p) => p.taskId === t.id).length,
    moduleName: t.moduleId ? props.modules.find((m) => m.id === t.moduleId)?.name ?? '未归属' : ''
  }))
)
const activeRows = computed(() => rows.value.filter((r) => r.task.status !== 'completed'))
const doneRows = computed(() => rows.value.filter((r) => r.task.status === 'completed'))
/** 未完成在前、已完成在后；两组内部保持父组件收窄后的顺序 */
const orderedRows = computed(() => [...activeRows.value, ...doneRows.value])

// ——— 行内新建任务 ———

const formOpen = ref(false)
const saving = ref(false)
const shownRows = computed(() => (showAll.value ? orderedRows.value : orderedRows.value.slice(0, PAGE_SIZE)))
const hiddenCount = computed(() => Math.max(0, orderedRows.value.length - PAGE_SIZE))
const displayGroups = computed(() => {
  const active = shownRows.value.filter((r) => r.task.status !== 'completed')
  const done = shownRows.value.filter((r) => r.task.status === 'completed')
  const groups: { key: 'active' | 'done'; rows: typeof shownRows.value }[] = []
  if (active.length) groups.push({ key: 'active', rows: active })
  if (done.length) groups.push({ key: 'done', rows: done })
  return groups
})
/** 已完成默认折叠；筛选到只有已完成时强制展开，与待办页一致 */
const doneCollapsed = ref(true)
const onlyDone = computed(() => doneRows.value.length > 0 && activeRows.value.length === 0)
const doneSectionCollapsed = computed(() => !onlyDone.value && doneCollapsed.value)
function toggleDoneGroup(): void {
  if (!onlyDone.value) doneCollapsed.value = !doneCollapsed.value
}
watch(
  () => props.tasks,
  () => {
    showAll.value = false
  }
)

const form = reactive({
  title: '',
  description: '',
  kind: 'task' as TaskKind,
  status: 'pending' as WorkStatus,
  priority: 2 as Priority,
  moduleId: ''
})

function openForm(): void {
  form.title = ''
  form.description = ''
  form.kind = 'task'
  form.status = 'pending'
  form.priority = 2
  form.moduleId = ''
  formOpen.value = true
}

function toggleForm(): void {
  if (formOpen.value) {
    formOpen.value = false
    return
  }
  openForm()
}

async function submit(): Promise<void> {
  const title = form.title.trim()
  if (!title || saving.value || !props.projectId) return
  saving.value = true
  try {
    const draft: ProjectTaskDraft = {
      projectId: props.projectId,
      moduleId: form.moduleId || null,
      title,
      description: form.description,
      kind: form.kind,
      status: form.status,
      priority: form.priority,
      progress: 0,
      startAt: null,
      endAt: null,
      actualStartAt: null,
      actualEndAt: null,
      sortOrder: props.tasks.length
    }
    const res = await ipcClient.project.createTask(draft)
    if (res.ok) {
      notify('任务已创建')
      formOpen.value = false
      await store.refresh()
    } else {
      notify(res.error ?? '创建失败', 'error')
    }
  } finally {
    saving.value = false
  }
}

/** 供父级「＋ 新建」调用 */
defineExpose({ openForm })
</script>

<template>
  <div>
    <div style="display: flex; justify-content: flex-end; margin-bottom: 12px">
      <button class="pd-btn" @click="toggleForm">
        <UIcon :name="formOpen ? 'i-heroicons-x-mark' : 'i-heroicons-plus'" :size="14" />
        {{ formOpen ? '收起' : '新建任务' }}
      </button>
    </div>

    <div v-if="formOpen" class="pd-card pd-form-card">
      <div class="pd-card-head">
        <h3>新建任务</h3>
        <button class="pd-btn ghost sm" @click="formOpen = false">取消</button>
      </div>
      <div class="pd-card-body">
        <div class="pd-field" style="margin-bottom: 12px">
          <label>任务标题 *</label>
          <input v-model="form.title" class="pd-input" placeholder="任务标题" @keydown.enter.prevent="submit" />
        </div>
        <div class="pd-field" style="margin-bottom: 12px">
          <label>描述</label>
          <textarea
            v-model="form.description"
            class="pd-textarea"
            rows="3"
            placeholder="任务描述 / 验收标准 / 备注…"
          />
        </div>
        <div class="pd-field" style="margin-bottom: 12px">
          <label>任务类型</label>
          <TaskChips
            :model-value="form.kind"
            :options="TASK_KIND_OPTIONS"
            aria-label="任务类型"
            @update:model-value="setKind"
          />
        </div>
        <div class="pd-form-row">
          <div class="pd-field">
            <label>优先级</label>
            <TaskChips
              :model-value="form.priority"
              :options="PRIORITY_CHIP_OPTIONS"
              aria-label="优先级"
              @update:model-value="setPriority"
            />
          </div>
          <div class="pd-field">
            <label>状态</label>
            <AppSelect v-model="form.status" :options="WORK_STATUS_OPTIONS" />
          </div>
        </div>
        <div class="pd-field" style="margin-bottom: 12px">
          <label>模块</label>
          <TaskChips
            :model-value="form.moduleId"
            :options="moduleOptions"
            aria-label="归属模块"
            @update:model-value="setModule"
          />
          <p v-if="!modules.length" class="pd-field-hint">当前项目还没有模块，可先创建模块再归属。</p>
        </div>
        <div class="pd-form-actions">
          <button class="pd-btn" @click="formOpen = false">取消</button>
          <button class="pd-btn primary" :disabled="saving || !form.title.trim()" @click="submit">创建</button>
        </div>
      </div>
    </div>

    <div class="pd-list">
      <div class="pd-lt-row head">
        <span>任务</span>
        <span>优先级</span>
        <span>截止</span>
        <span>模块</span>
        <span>提示词</span>
        <span>状态</span>
      </div>
      <template v-for="g in displayGroups" :key="g.key">
        <button
          v-if="g.key === 'done'"
          type="button"
          class="pd-lt-done-head"
          :aria-expanded="!doneSectionCollapsed"
          @click="toggleDoneGroup"
        >
          <span class="pd-lt-done-dot" />
          <span class="pd-lt-done-title">已完成</span>
          <span class="pd-lt-done-count">{{ doneRows.length }}</span>
          <UIcon
            :name="doneSectionCollapsed ? 'i-heroicons-chevron-right' : 'i-heroicons-chevron-down'"
            :size="14"
            class="pd-lt-done-chevron"
          />
        </button>
        <template v-if="g.key !== 'done' || !doneSectionCollapsed">
          <div
            v-for="r in g.rows"
            :key="r.task.id"
            class="pd-lt-row"
            :class="{ 'is-done': r.task.status === 'completed' }"
            @click="emit('open', r.task.id)"
          >
            <div class="pd-lt-first">
              <div style="min-width: 0">
                <div class="pd-lt-title">
                  <span class="pd-seq">#{{ r.task.seq }}</span>
                  <span class="pd-badge sm" :class="taskKindTone(r.task.kind)">{{ TASK_KIND_LABELS[r.task.kind] }}</span>
                  {{ r.task.title }}
                </div>
                <div class="pd-lt-sub">{{ r.task.description || '暂无描述' }}</div>
              </div>
              <button
                class="pd-pin"
                :class="{ on: settingsStore.isTaskPinned(r.task.id) }"
                :title="settingsStore.isTaskPinned(r.task.id) ? '取消收藏（从左侧任务菜单移除）' : '收藏到左侧任务菜单'"
                @click.stop="togglePin(r.task.id)"
              >
                <UIcon
                  :name="settingsStore.isTaskPinned(r.task.id) ? 'i-heroicons-bookmark-solid' : 'i-heroicons-bookmark'"
                  :size="14"
                />
              </button>
            </div>
            <span class="pd-badge sm" :class="PRIO_CLASS[r.task.priority]">{{ PRIORITY_LABELS[r.task.priority] }}</span>
            <span class="pd-due">{{ r.task.endAt ? formatDate(r.task.endAt) : '待定' }}</span>
            <span class="pd-due">{{ r.moduleName || '—' }}</span>
            <span class="pd-due">{{ r.promptCount }} 条</span>
            <span v-if="r.task.status !== 'completed'" class="pd-badge sm" :class="STATUS_CLASS[r.task.status]">
              {{ WORK_STATUS_LABELS[r.task.status] }}
            </span>
          </div>
        </template>
      </template>
      <div v-if="!orderedRows.length" class="pd-empty">暂无任务</div>
      <div v-else-if="hiddenCount" class="pd-list-more">
        还有 {{ hiddenCount }} 条未显示
        <button class="pd-btn sm" type="button" @click="showAll = true">显示全部</button>
      </div>
    </div>
  </div>
</template>
