<script setup lang="ts">
/** 项目详情「列表」Tab：任务表格，点击行下钻到任务工作台 */
import { computed } from 'vue'
import { formatDate } from '../form-utils'
import { WORK_STATUS_LABELS, PRIORITY_LABELS } from '../../../../../shared/types/project'
import type { ProjectTask, WorkItem, WorkStatus } from '../../../../../shared/types/project'

const props = defineProps<{
  tasks: ProjectTask[]
  workItems: WorkItem[]
}>()
const emit = defineEmits<{ open: [id: string] }>()

const STATUS_CLASS: Record<WorkStatus, string> = {
  pending: 's-plan',
  in_progress: 's-doing',
  completed: 's-done',
  cancelled: 's-hold'
}
const PRIO_CLASS: Record<number, string> = { 0: 'p-low', 1: 'p-low', 2: 'p-mid', 3: 'p-high' }

const rows = computed(() =>
  props.tasks.map((t) => {
    const items = props.workItems.filter((w) => w.taskId === t.id)
    return {
      task: t,
      itemCount: items.length,
      promptCount: items.filter((w) => w.prompt.trim()).length
    }
  })
)
</script>

<template>
  <div class="pd-list">
    <div class="pd-lt-row head">
      <span>任务</span>
      <span>优先级</span>
      <span>截止</span>
      <span>工作项</span>
      <span>提示词</span>
      <span>状态</span>
    </div>
    <div v-for="r in rows" :key="r.task.id" class="pd-lt-row" @click="emit('open', r.task.id)">
      <div style="min-width: 0">
        <div class="pd-lt-title">{{ r.task.title }}</div>
        <div class="pd-lt-sub">{{ r.task.description || '暂无描述' }}</div>
      </div>
      <span class="pd-badge sm" :class="PRIO_CLASS[r.task.priority]">{{ PRIORITY_LABELS[r.task.priority] }}</span>
      <span class="pd-due">{{ r.task.endAt ? formatDate(r.task.endAt) : '待定' }}</span>
      <span class="pd-due">{{ r.itemCount }} 项</span>
      <span class="pd-due">{{ r.promptCount }} 条</span>
      <span class="pd-badge sm" :class="STATUS_CLASS[r.task.status]">{{ WORK_STATUS_LABELS[r.task.status] }}</span>
    </div>
    <div v-if="!rows.length" class="pd-empty">暂无任务</div>
  </div>
</template>
