<script setup lang="ts">
withDefaults(
  defineProps<{
    icon?: string
    title: string
    description?: string
  }>(),
  { icon: 'i-heroicons-inbox', description: '' }
)
</script>

<template>
  <div
    class="flex flex-col items-center justify-center gap-3 rounded-2xl px-6 py-14 text-center"
    :style="{ backgroundColor: 'var(--bg-card)', border: '1px dashed var(--border)' }"
  >
    <div
      class="flex h-14 w-14 items-center justify-center rounded-2xl"
      :style="{ backgroundColor: 'var(--bg-card-hover)', color: 'var(--text-muted)' }"
    >
      <UIcon :name="icon" size="28" />
    </div>
    <div class="text-[15px] font-semibold" :style="{ color: 'var(--text-primary)' }">
      {{ title }}
    </div>
    <div
      v-if="description"
      class="max-w-sm text-[12px] leading-relaxed"
      :style="{ color: 'var(--text-muted)' }"
    >
      {{ description }}
    </div>
    <slot />
  </div>
</template>
