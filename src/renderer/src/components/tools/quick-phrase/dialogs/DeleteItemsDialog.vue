<script setup lang="ts">
defineProps<{
  open: boolean
  pendingDeleteIds: string[]
}>()

const emit = defineEmits<{
  close: []
  submit: []
}>()

function confirmDeleteItems(): void {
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
        class="w-[400px] max-w-[90vw] rounded-2xl border p-5 shadow-2xl"
        :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
      >
        <h3 class="mb-3 text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">删除短语</h3>
        <p class="text-[13px]" :style="{ color: 'var(--text-secondary)' }">
          确定删除选中的 {{ pendingDeleteIds.length }} 条短语吗？此操作无法撤销。
        </p>
        <div class="mt-5 flex justify-end gap-2">
          <UButton variant="ghost" color="neutral" @click="emit('close')">取消</UButton>
          <UButton color="error" icon="i-heroicons-trash" @click="confirmDeleteItems">删除</UButton>
        </div>
      </div>
    </div>
</template>
