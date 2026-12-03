<script setup lang="ts">
import type { QuickPhraseGroupSummary } from '../../../../../../shared/types/quick-phrase'

defineProps<{
  open: boolean
  pendingDeleteGroup: QuickPhraseGroupSummary | null
}>()

const emit = defineEmits<{
  close: []
  submit: []
}>()

function confirmDeleteGroup(): void {
  emit('submit')
}
</script>

<template>
    <div
      v-if="open"
      class="fixed inset-0 z-[60] flex items-center justify-center"
      style="background-color: rgba(0, 0, 0, 0.5)"
      @click.self="emit('close')"
    >
      <div
        class="w-[420px] max-w-[90vw] rounded-2xl border p-5 shadow-2xl"
        :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
      >
        <div class="mb-3 flex items-center gap-3">
          <div
            class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style="background-color: #ef44441f; color: #ef4444"
          >
            <UIcon name="i-heroicons-exclamation-triangle" size="22" />
          </div>
          <div>
            <h3 class="text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">删除分组</h3>
            <p class="mt-0.5 text-xs" :style="{ color: 'var(--text-secondary)' }">此操作无法撤销</p>
          </div>
        </div>
        <p class="text-[13px]" :style="{ color: 'var(--text-secondary)' }">
          确定删除「{{ pendingDeleteGroup?.name }}」及其 {{ pendingDeleteGroup?.itemCount ?? 0 }} 条短语吗？
          分组、短语与对应的使用统计都会从工作台数据库中一并删除。
        </p>
        <div class="mt-5 flex justify-end gap-2">
          <UButton variant="ghost" color="neutral" @click="emit('close')">取消</UButton>
          <UButton color="error" icon="i-heroicons-trash" @click="confirmDeleteGroup">删除</UButton>
        </div>
      </div>
    </div>
</template>
