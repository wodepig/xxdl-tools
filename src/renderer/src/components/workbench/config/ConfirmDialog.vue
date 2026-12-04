<script setup lang="ts">
/**
 * 通用确认弹层。工作台设置页的删除 / 恢复默认 / 未保存提示共用。
 * 只用 UButton / UIcon + 原生元素，fixed inset-0 自定义遮罩（不引 UModal）。
 */
withDefaults(
  defineProps<{
    open: boolean
    title: string
    message?: string
    confirmText?: string
    cancelText?: string
    danger?: boolean
    loading?: boolean
  }>(),
  {
    message: '',
    confirmText: '确认',
    cancelText: '取消',
    danger: false,
    loading: false
  }
)

const emit = defineEmits<{ close: []; confirm: [] }>()
</script>

<template>
  <div
    v-if="open"
    class="fixed inset-0 z-[70] flex items-center justify-center px-4"
    style="background-color: rgba(0, 0, 0, 0.55)"
    @click.self="emit('close')"
  >
    <div
      class="w-[420px] max-w-full rounded-2xl border p-6 shadow-2xl"
      :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
    >
      <div class="mb-3 flex items-center gap-3">
        <div
          class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
          :style="
            danger
              ? { backgroundColor: 'rgba(239, 68, 68, 0.14)', color: '#ef4444' }
              : { backgroundColor: 'var(--bg-card-hover)', color: 'var(--text-primary)' }
          "
        >
          <UIcon
            :name="danger ? 'i-heroicons-exclamation-triangle' : 'i-heroicons-question-mark-circle'"
            size="18"
          />
        </div>
        <h3 class="text-[15px] font-semibold" :style="{ color: 'var(--text-primary)' }">
          {{ title }}
        </h3>
      </div>

      <p
        v-if="message"
        class="mb-6 whitespace-pre-line pl-12 text-[13px] leading-relaxed"
        :style="{ color: 'var(--text-secondary)' }"
      >
        {{ message }}
      </p>
      <div v-else class="mb-6" />

      <div class="flex justify-end gap-2">
        <UButton color="neutral" variant="outline" :disabled="loading" @click="emit('close')">
          {{ cancelText }}
        </UButton>
        <UButton
          :color="danger ? 'error' : 'primary'"
          :loading="loading"
          :disabled="loading"
          @click="emit('confirm')"
        >
          {{ confirmText }}
        </UButton>
      </div>
    </div>
  </div>
</template>
