<script setup lang="ts">
/**
 * 项目详情：左侧任务列表，右侧工作项列表 + 主提示词编辑器。
 * 主提示词是用户手写的长文本，支持编辑保存与原样复制，不做任何自动组装。
 */
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { useProjectStore } from '../../stores/projectStore'
import { useToast } from '../../composables/useToast'
import ProjectModal from './ProjectModal.vue'
import ChangeList from './ChangeList.vue'
import QuickPhraseBridge from './QuickPhraseBridge.vue'
import {
  WORK_STATUS_OPTIONS,
  PRIORITY_OPTIONS,
  tsToDateInput,
  dateInputToTs,
  formatDate
} from './form-utils'
import {
  WORK_STATUS_LABELS,
  PRIORITY_LABELS
} from '../../../../shared/types/project'
import type {
  ProjectTask,
  WorkItem,
  ProjectTaskDraft,
  WorkItemDraft,
  WorkStatus,
  Priority
} from '../../../../shared/types/project'

const emit = defineEmits<{ back: [] }>()
const store = useProjectStore()
const { notify } = useToast()

const project = computed(() => store.currentProject.value)
const tasks = computed(() => store.projectTasks.value)
const workItems = computed(() => store.projectWorkItems.value)
const activeTaskId = ref<string | null>(null)

const filteredWorkItems = computed(() =>
  activeTaskId.value
    ? workItems.value.filter((w) => w.taskId === activeTaskId.value)
    : workItems.value
)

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
    projectId: project.value?.id ?? null,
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
  if (!taskForm.title.trim() || !project.value || taskSaving.value) return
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

async function removeTask(t: ProjectTask): Promise<void> {
  const res = await store.setTaskFlags(t.id, { deleted: true })
  notify(res.ok ? '任务已移入回收站' : res.error ?? '操作失败', res.ok ? 'success' : 'error')
  if (res.ok && activeTaskId.value === t.id) activeTaskId.value = null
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
    projectId: project.value?.id ?? null,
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
  if (!itemForm.title.trim() || !project.value || itemSaving.value) return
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

async function removeItem(w: WorkItem): Promise<void> {
  const res = await store.setWorkItemFlags(w.id, { deleted: true })
  notify(res.ok ? '工作项已移入回收站' : res.error ?? '操作失败', res.ok ? 'success' : 'error')
  if (res.ok && store.currentWorkItemId.value === w.id) await store.selectWorkItem(null)
}

// ——— 主提示词编辑 ———

const selected = computed(() => store.currentWorkItem.value)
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

// ——— 快捷短语双向打通（工具栏按钮形式，不做 @ 候选） ———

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
  <div v-if="!project" class="pf-empty">项目不存在或已被移出当前视图。</div>

  <div v-else class="space-y-5">
    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="text-[20px] font-bold">{{ project.name }}</h2>
        <p class="mt-1 text-[12px]" :style="{ color: 'var(--text-muted)' }">
          {{ project.description || '暂无描述' }} · 计划 {{ formatDate(project.startAt) }} ~ {{ formatDate(project.endAt) }}
        </p>
      </div>
      <UButton color="neutral" variant="outline" size="sm" icon="i-heroicons-arrow-left" @click="emit('back')">
        返回列表
      </UButton>
    </div>

    <div class="grid gap-5" style="grid-template-columns: 280px minmax(0, 1fr)">
      <!-- 左：任务 -->
      <div class="space-y-3">
        <div class="flex items-center justify-between">
          <h3 class="text-[14px] font-semibold">任务 ({{ tasks.length }})</h3>
          <UButton icon="i-heroicons-plus" size="xs" @click="startCreateTask">新建</UButton>
        </div>

        <button
          class="pf-card w-full p-3 text-left"
          :class="activeTaskId === null ? 'pf-card-selected' : 'pf-card-hover'"
          @click="activeTaskId = null"
        >
          <span class="text-[13px] font-medium">全部工作项</span>
          <span class="mt-1 block text-[11px]" :style="{ color: 'var(--text-muted)' }">{{ workItems.length }} 项</span>
        </button>

        <div v-for="t in tasks" :key="t.id" class="pf-card p-3" :class="activeTaskId === t.id ? 'pf-card-selected' : 'pf-card-hover'">
          <div class="cursor-pointer" @click="activeTaskId = activeTaskId === t.id ? null : t.id">
            <div class="flex items-start justify-between gap-2">
              <span class="truncate text-[13px] font-medium">{{ t.title }}</span>
              <span class="pf-chip shrink-0">{{ WORK_STATUS_LABELS[t.status] }}</span>
            </div>
            <div class="mt-1.5 text-[11px]" :style="{ color: 'var(--text-muted)' }">
              {{ PRIORITY_LABELS[t.priority] }} 优先 · 进度 {{ t.progress }}% ·
              {{ workItems.filter((w) => w.taskId === t.id).length }} 个工作项
            </div>
          </div>
          <div class="mt-2 flex items-center gap-1.5">
            <UButton color="neutral" variant="ghost" size="xs" @click="startEditTask(t)">编辑</UButton>
            <UButton color="error" variant="ghost" size="xs" @click="removeTask(t)">删除</UButton>
          </div>
        </div>

        <div v-if="!tasks.length" class="pf-empty !py-6 text-[12px]">还没有任务</div>
      </div>

      <!-- 右：工作项 + 主提示词 -->
      <div class="space-y-4">
        <div class="flex items-center justify-between">
          <h3 class="text-[14px] font-semibold">
            工作项 ({{ filteredWorkItems.length }})
            <span v-if="activeTaskId" class="ml-1 text-[12px] font-normal" :style="{ color: 'var(--text-muted)' }">
              · 已按任务筛选
            </span>
          </h3>
          <UButton icon="i-heroicons-plus" size="xs" @click="startCreateItem">新建工作项</UButton>
        </div>

        <div class="flex flex-wrap gap-2">
          <button
            v-for="w in filteredWorkItems"
            :key="w.id"
            class="pf-card px-3 py-2 text-left"
            :class="store.currentWorkItemId.value === w.id ? 'pf-card-selected' : 'pf-card-hover'"
            @click="store.selectWorkItem(w.id)"
          >
            <span class="block max-w-[220px] truncate text-[12px] font-medium">{{ w.title }}</span>
            <span class="mt-0.5 block text-[10px]" :style="{ color: 'var(--text-muted)' }">
              {{ WORK_STATUS_LABELS[w.status] }} · {{ taskTitle(w.taskId) }}
            </span>
          </button>
          <div v-if="!filteredWorkItems.length" class="pf-empty w-full !py-6 text-[12px]">
            还没有工作项，点击「新建工作项」开始记录一次具体工作。
          </div>
        </div>

        <!-- 主提示词编辑区 -->
        <div v-if="selected" class="pf-card p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="min-w-0">
              <h4 class="truncate text-[14px] font-semibold">主提示词 · {{ selected.title }}</h4>
              <p class="mt-0.5 text-[11px]" :style="{ color: 'var(--text-muted)' }">
                手动编写，复制时原样输出，不做任何自动展开或组装。
              </p>
            </div>
            <div class="flex items-center gap-2">
              <span v-if="promptDirty" class="text-[11px]" style="color: #f59e0b">有未保存修改</span>
              <UButton color="neutral" variant="outline" size="xs" @click="startEditItem(selected)">编辑信息</UButton>
              <UButton color="error" variant="ghost" size="xs" @click="removeItem(selected)">删除</UButton>
              <UButton color="neutral" variant="ghost" size="xs" @click="openBridge('insert')">插入短语</UButton>
              <UButton color="neutral" variant="ghost" size="xs" @click="openBridge('save')">存为短语</UButton>
              <UButton color="neutral" variant="soft" size="xs" icon="i-heroicons-clipboard" @click="copyPrompt">
                复制提示词
              </UButton>
              <UButton size="xs" :loading="promptSaving" :disabled="!promptDirty" @click="savePrompt">保存</UButton>
            </div>
          </div>
          <textarea
            ref="promptRef"
            v-model="promptText"
            class="pf-prompt mt-3"
            placeholder="在这里手写本次工作的完整提示词：开发目标、项目上下文、技术约束、代码位置引用……"
          />
          <div class="mt-2 flex items-center justify-between text-[11px]" :style="{ color: 'var(--text-muted)' }">
            <span>{{ promptText.length }} 字符 · 插入短语与存为短语走工具栏按钮，不做 @ 候选</span>
            <span>复制时原样输出</span>
          </div>
        </div>
        <div v-else class="pf-empty">从上方选择一个工作项，即可编辑它的主提示词。</div>

        <!-- 重要变更 -->
        <ChangeList :work-item-id="selected?.id ?? null" />
      </div>
    </div>

    <!-- 任务表单 -->
    <ProjectModal
      :open="taskOpen"
      :title="taskEditing ? '编辑任务' : '新建任务'"
      :subtitle="`所属项目：${project.name}`"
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
      :subtitle="`所属项目：${project.name} · 主提示词在创建后于下方编辑区填写`"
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
  </div>
</template>
