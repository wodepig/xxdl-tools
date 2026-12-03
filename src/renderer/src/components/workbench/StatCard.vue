<script setup lang="ts">
withDefaults(
  defineProps<{
    label: string
    value: number | string
    icon: string
    accent?: string
    hint?: string
  }>(),
  { accent: '#6366f1', hint: '' }
)
</script>

<template>
  <div
    class="group relative overflow-hidden rounded-2xl p-5 transition-all duration-200 hover:-translate-y-1"
    :style="{
      backgroundColor: 'var(--bg-card)',
      border: '1px solid var(--border)',
      boxShadow: '0 6px 18px rgba(0,0,0,0.10)'
    }"
  >
    <div
      class="pointer-events-none absolute -right-6 -top-6 h-20 w-20 rounded-full opacity-40 transition-opacity duration-200 group-hover:opacity-90"
      :style="{ background: `radial-gradient(circle, ${accent}55, transparent 70%)` }"
    />
    <div class="flex items-start justify-between">
      <div
        class="flex h-9 w-9 items-center justify-center rounded-xl"
        :style="{ backgroundColor: accent + '22', color: accent }"
      >
        <UIcon :name="icon" size="18" />
      </div>
      <UIcon name="i-heroicons-arrow-up-right" size="14" :style="{ color: 'var(--text-muted)' }" />
    </div>
    <div class="mt-4 truncate text-[26px] font-bold leading-none" :style="{ color: 'var(--text-primary)' }">
      {{ value }}
    </div>
    <div class="mt-2 text-[12px] font-medium" :style="{ color: 'var(--text-secondary)' }">
      {{ label }}
    </div>
    <div v-if="hint" class="mt-1 truncate text-[11px]" :style="{ color: 'var(--text-muted)' }">
      {{ hint }}
    </div>
  </div>
</template>
