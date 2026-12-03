<script setup lang="ts">
withDefaults(defineProps<{ hint?: string }>(), { hint: '' })
</script>

<template>
  <div
    class="flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3"
    :style="{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }"
  >
    <div class="text-[12px]" :style="{ color: 'var(--text-muted)' }">
      <slot name="hint">{{ hint }}</slot>
    </div>
    <div class="flex items-center gap-2">
      <slot name="extra" />
      <slot />
    </div>
  </div>
</template>
