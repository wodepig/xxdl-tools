<script setup lang="ts">
/**
 * 项目详情「提示词汇总」Tab：汇总本项目所有任务的提示词记录。
 * 提示词是手写文本、唯一真源，只读展示、不自动组装。
 */
import { computed } from 'vue'
import { formatDateTime } from '../form-utils'
import { sortSummaryPrompts } from '../../../../../shared/promptOrder'
import { CHANGE_TYPE_LABELS } from '../../../../../shared/types/project'
import type { ProjectTask, ProjectPrompt } from '../../../../../shared/types/project'
import { useProjectStore } from '../../../stores/projectStore'
import PromptContent from '../PromptContent.vue'

const props = defineProps<{
  tasks: ProjectTask[]
  prompts: ProjectPrompt[]
}>()
const emit = defineEmits<{ open: [id: string] }>()
const store = useProjectStore()
const assetLookup = computed(() => store.assetLookup.value)

const entries = computed(() =>
  sortSummaryPrompts(props.prompts).map((p) => ({
    item: p,
    taskTitle: props.tasks.find((t) => t.id === p.taskId)?.title ?? '已移除任务'
  }))
)

function open(item: ProjectPrompt): void {
  emit('open', item.taskId)
}
</script>

<template>
  <div v-if="entries.length" class="pd-card" style="padding: 4px 18px 18px">
    <div
      v-for="e in entries"
      :key="e.item.id"
      class="pd-pv"
      :class="{ 'is-completed': e.item.isCompleted }"
      style="box-shadow: none; margin-top: 14px"
    >
      <div class="pd-pv-head">
        <span class="pd-pv-ver">{{ e.item.title || '未命名提示词' }}</span>
        <span class="pd-pv-badge init">{{ CHANGE_TYPE_LABELS[e.item.type] }}</span>
        <span v-if="e.item.isCompleted" class="pd-pv-status">已完成</span>
        <span class="pd-pv-time">{{ formatDateTime(e.item.updatedAt) }}</span>
      </div>
      <div class="pd-pv-note" style="margin: 0 0 10px">
        <span class="label">归属</span><span>{{ e.taskTitle }}</span>
      </div>
      <div class="pd-pv-body"><PromptContent :text="e.item.content" :lookup="assetLookup" /></div>
      <div class="pd-pv-actions">
        <button class="pd-btn ghost sm" @click="open(e.item)">打开任务</button>
      </div>
    </div>
  </div>
  <div v-else class="pd-empty">
    本项目暂无提示词。
    <div class="sub">在任务详情里记录提示词后，会汇总到这里。</div>
  </div>
</template>
