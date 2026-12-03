<script setup lang="ts">
withDefaults(defineProps<{ label?: string }>(), { label: '加载中…' })
</script>

<template>
  <div
    class="flex items-center justify-center gap-3 py-12 text-[13px]"
    :style="{ color: 'var(--text-muted)' }"
  >
    <UIcon name="i-heroicons-arrow-path" size="18" class="animate-spin" />
    <span>{{ label }}</span>
  </div>
</template>
