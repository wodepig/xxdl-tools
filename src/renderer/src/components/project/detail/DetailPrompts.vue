<script setup lang="ts">
/**
 * 项目详情「提示词汇总」Tab：汇总本项目所有工作项的手写主提示词。
 * 主提示词是唯一真源，只读展示、不自动组装、不拆版本。
 */
import { computed } from 'vue'
import { formatDateTime } from '../form-utils'
import type { ProjectTask, WorkItem } from '../../../../../shared/types/project'

const props = defineProps<{
  tasks: ProjectTask[]
  workItems: WorkItem[]
}>()
const emit = defineEmits<{ open: [id: string] }>()

const entries = computed(() =>
  props.workItems
    .filter((w) => w.prompt.trim())
    .map((w) => ({
      item: w,
      taskTitle: props.tasks.find((t) => t.id === w.taskId)?.title ?? '未绑定任务'
    }))
    .sort((a, b) => b.item.updatedAt - a.item.updatedAt)
)

function open(item: WorkItem): void {
  emit('open', item.taskId ?? item.id)
}
</script>

<template>
  <div v-if="entries.length" class="pd-card" style="padding: 4px 18px 18px">
    <div v-for="e in entries" :key="e.item.id" class="pd-pv" style="box-shadow: none; margin-top: 14px">
      <div class="pd-pv-head">
        <span class="pd-pv-ver">{{ e.item.title }}</span>
        <span class="pd-pv-badge init">主提示词</span>
        <span class="pd-pv-time">{{ formatDateTime(e.item.updatedAt) }}</span>
      </div>
      <div class="pd-pv-note" style="margin: 0 0 10px">
        <span class="label">归属</span><span>{{ e.taskTitle }} · {{ e.item.title }}</span>
      </div>
      <div class="pd-pv-body">{{ e.item.prompt }}</div>
      <div class="pd-pv-actions">
        <button class="pd-btn ghost sm" @click="open(e.item)">查看工作项</button>
      </div>
    </div>
  </div>
  <div v-else class="pd-empty">
    本项目暂无记录的提示词。
    <div class="sub">在任务的工作项下手写主提示词后，会汇总到这里。</div>
  </div>
</template>
