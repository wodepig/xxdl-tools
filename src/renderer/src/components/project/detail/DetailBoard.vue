<script setup lang="ts">
/** 项目详情「看板」Tab：待办 / 进行中 / 已完成 三列任务卡（只读分组，无新增入口） */
import { computed } from 'vue'
import { formatDate, taskKindTone } from '../form-utils'
import { WORK_STATUS_LABELS, PRIORITY_LABELS, TASK_KIND_LABELS, TASK_KIND_ICONS } from '../../../../../shared/types/project'
import type { ProjectTask, ProjectPrompt, ProjectModule, WorkStatus } from '../../../../../shared/types/project'

const props = defineProps<{
  tasks: ProjectTask[]
  prompts: ProjectPrompt[]
  modules: ProjectModule[]
}>()
const emit = defineEmits<{ open: [id: string]; 'open-list': [] }>()

const STATUS_CLASS: Record<WorkStatus, string> = {
  pending: 's-plan',
  in_progress: 's-doing',
  completed: 's-done',
  cancelled: 's-hold'
}
const PRIO_CLASS: Record<number, string> = { 0: 'p-low', 1: 'p-low', 2: 'p-mid', 3: 'p-high' }

/** 每列最多展示这么多张卡，其余在列表里看 */
const COL_LIMIT = 6

const cols = computed(() => {
  const todo = props.tasks.filter((t) => t.status === 'pending' || t.status === 'cancelled')
  const doing = props.tasks.filter((t) => t.status === 'in_progress')
  const done = props.tasks.filter((t) => t.status === 'completed')
  return [
    { key: 'todo', label: '待办', color: 'var(--pd-amber)', list: todo },
    { key: 'doing', label: '进行中', color: 'var(--ds-accent)', list: doing },
    { key: 'done', label: '已完成', color: 'var(--pd-sky)', list: done }
  ]
})

function columnTasks(list: ProjectTask[]): ProjectTask[] {
  return list.slice(0, COL_LIMIT)
}
function hiddenOf(list: ProjectTask[]): number {
  return Math.max(0, list.length - COL_LIMIT)
}
function promptCount(taskId: string): number {
  return props.prompts.filter((p) => p.taskId === taskId).length
}
function moduleName(id: string | null): string {
  if (!id) return ''
  return props.modules.find((m) => m.id === id)?.name ?? ''
}
</script>

<template>
  <div class="pd-kanban">
    <div v-for="c in cols" :key="c.key" class="pd-col">
      <div class="pd-col-head">
        <span class="pd-dot" :style="{ background: c.color }" />
        {{ c.label }}
        <span class="pd-col-count">{{ c.list.length }}</span>
      </div>
      <div
        v-for="t in columnTasks(c.list)"
        :key="t.id"
        class="pd-k-task"
        @click="emit('open', t.id)"
      >
        <div class="t"><span class="pd-seq">#{{ t.seq }}</span>{{ t.title }}</div>
        <div class="sub">
          <span class="pd-badge sm" :class="taskKindTone(t.kind)">
            <UIcon :name="TASK_KIND_ICONS[t.kind]" :size="10" />{{ TASK_KIND_LABELS[t.kind] }}
          </span>
          <span class="pd-badge sm" :class="STATUS_CLASS[t.status]">{{ WORK_STATUS_LABELS[t.status] }}</span>
          <span class="pd-badge sm" :class="PRIO_CLASS[t.priority]">{{ PRIORITY_LABELS[t.priority] }}</span>
          <span class="pd-due">
            <template v-if="moduleName(t.moduleId)">{{ moduleName(t.moduleId) }} · </template>
            {{ promptCount(t.id) }} 条提示词
          </span>
        </div>
        <div v-if="t.endAt" class="pd-due" style="margin-top: 8px">截止 {{ formatDate(t.endAt) }}</div>
      </div>
      <div v-if="!c.list.length" class="pd-empty" style="padding: 18px">暂无任务</div>
      <button v-else-if="hiddenOf(c.list)" class="pd-col-more" type="button" @click="emit('open-list')">
        还有 {{ hiddenOf(c.list) }} 个，切到列表查看
      </button>
    </div>
  </div>
</template>
