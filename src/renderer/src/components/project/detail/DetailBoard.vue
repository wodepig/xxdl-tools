<script setup lang="ts">
/** 项目详情「看板」Tab：待办 / 进行中 / 已完成 三列任务卡 */
import { computed } from 'vue'
import { formatDate } from '../form-utils'
import { WORK_STATUS_LABELS, PRIORITY_LABELS } from '../../../../../shared/types/project'
import type { ProjectTask, WorkItem, WorkStatus } from '../../../../../shared/types/project'

const props = defineProps<{
  tasks: ProjectTask[]
  workItems: WorkItem[]
}>()
const emit = defineEmits<{ open: [id: string]; create: [] }>()

const STATUS_CLASS: Record<WorkStatus, string> = {
  pending: 's-plan',
  in_progress: 's-doing',
  completed: 's-done',
  cancelled: 's-hold'
}
const PRIO_CLASS: Record<number, string> = { 0: 'p-low', 1: 'p-low', 2: 'p-mid', 3: 'p-high' }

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

function itemCount(taskId: string): number {
  return props.workItems.filter((w) => w.taskId === taskId).length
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
        v-for="t in c.list"
        :key="t.id"
        class="pd-k-task"
        @click="emit('open', t.id)"
      >
        <div class="t">{{ t.title }}</div>
        <div class="sub">
          <span class="pd-badge sm" :class="STATUS_CLASS[t.status]">{{ WORK_STATUS_LABELS[t.status] }}</span>
          <span class="pd-badge sm" :class="PRIO_CLASS[t.priority]">{{ PRIORITY_LABELS[t.priority] }}</span>
          <span class="pd-due">{{ itemCount(t.id) }} 项 · {{ t.progress }}%</span>
        </div>
        <div v-if="t.endAt" class="pd-due" style="margin-top: 8px">截止 {{ formatDate(t.endAt) }}</div>
      </div>
      <div v-if="!c.list.length" class="pd-empty" style="padding: 18px">暂无任务</div>
    </div>
  </div>
  <div style="margin-top: 14px">
    <button class="pd-btn" @click="emit('create')"><UIcon name="i-heroicons-plus" :size="14" />新建任务</button>
  </div>
</template>
