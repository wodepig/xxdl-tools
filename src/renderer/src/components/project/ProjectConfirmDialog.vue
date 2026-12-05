<script setup lang="ts">
/** 破坏性操作二次确认弹层，复用 ProjectModal 的遮罩与版式 */
import ProjectModal from './ProjectModal.vue'

withDefaults(
  defineProps<{
    open: boolean
    title: string
    message: string
    confirmText?: string
    /** danger = 不可撤销的物理删除，用 error 强调 */
    danger?: boolean
    loading?: boolean
  }>(),
  { confirmText: '确认', danger: false, loading: false }
)
const emit = defineEmits<{ close: []; confirm: [] }>()
</script>

<template>
  <ProjectModal :open="open" :title="title" width="440px" @close="emit('close')">
    <p class="text-[13px] leading-relaxed" :style="{ color: 'var(--text-secondary)' }">{{ message }}</p>
    <template #footer>
      <UButton color="neutral" variant="outline" size="sm" @click="emit('close')">取消</UButton>
      <UButton
        :color="danger ? 'error' : 'neutral'"
        size="sm"
        :loading="loading"
        @click="emit('confirm')"
      >
        {{ confirmText }}
      </UButton>
    </template>
  </ProjectModal>
</template>
