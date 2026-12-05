<script setup lang="ts">
/** 通用弹层：fixed inset-0 自定义遮罩，不使用 UModal */
withDefaults(
  defineProps<{
    open: boolean
    title: string
    subtitle?: string
    width?: string
  }>(),
  { subtitle: '', width: '560px' }
)
const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <div
    v-if="open"
    class="fixed inset-0 z-[60] flex items-center justify-center p-6"
    style="background-color: rgba(0, 0, 0, 0.55)"
    @click.self="emit('close')"
  >
    <div
      class="flex max-h-[88vh] w-full flex-col overflow-hidden rounded-2xl border shadow-2xl"
      :style="{
        maxWidth: width,
        backgroundColor: 'var(--bg-card)',
        borderColor: 'var(--border)'
      }"
    >
      <div class="flex items-start justify-between gap-3 border-b px-6 py-4" :style="{ borderColor: 'var(--border)' }">
        <div class="min-w-0">
          <h2 class="text-[16px] font-semibold" :style="{ color: 'var(--text-primary)' }">{{ title }}</h2>
          <p v-if="subtitle" class="mt-1 text-[12px] leading-relaxed" :style="{ color: 'var(--text-muted)' }">
            {{ subtitle }}
          </p>
        </div>
        <UButton color="neutral" variant="ghost" size="sm" icon="i-heroicons-x-mark" square @click="emit('close')" />
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <slot />
      </div>

      <div
        v-if="$slots.footer"
        class="flex items-center justify-end gap-2 border-t px-6 py-4"
        :style="{ borderColor: 'var(--border)' }"
      >
        <slot name="footer" />
      </div>
    </div>
  </div>
</template>
