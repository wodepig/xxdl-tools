<script setup lang="ts">
import type { QuickLink } from './utils'

defineProps<{ items: QuickLink[] }>()
const emit = defineEmits<{ navigate: [path: string] }>()
</script>

<template>
  <div class="flex flex-col gap-2">
    <div
      v-for="item in items"
      :key="item.key"
      class="db-link"
      @click="emit('navigate', item.key)"
    >
      <span
        class="db-link-icon"
        :style="{
          backgroundColor: `var(--db-tone-${item.tone}-bg)`,
          color: `var(--db-tone-${item.tone})`
        }"
      >
        <UIcon :name="item.icon" :size="16" />
      </span>
      <span class="min-w-0 flex-1">
        <span class="block text-[12px] font-medium" :style="{ color: 'var(--text-primary)' }">
          {{ item.label }}
        </span>
        <span class="mt-0.5 block truncate text-[11px]" :style="{ color: 'var(--text-muted)' }">
          {{ item.description }}
        </span>
      </span>
      <span
        v-if="item.count !== undefined"
        class="shrink-0 rounded-full px-2 py-0.5 text-[10px] tabular-nums"
        :style="{ backgroundColor: 'var(--bg-card-hover)', color: 'var(--text-secondary)' }"
      >
        {{ item.count }}
      </span>
      <UIcon
        name="i-heroicons-chevron-right"
        :size="13"
        :style="{ color: 'var(--text-muted)' }"
      />
    </div>
  </div>
</template>
