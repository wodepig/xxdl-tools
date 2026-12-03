<script setup lang="ts">
import type { RecentTool } from '../../../../shared/types/workbench'

defineProps<{ tools: RecentTool[] }>()

function formatTime(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
</script>

<template>
  <div
    class="rounded-2xl p-5"
    :style="{
      backgroundColor: 'var(--bg-card)',
      border: '1px solid var(--border)',
      boxShadow: '0 6px 18px rgba(0,0,0,0.10)'
    }"
  >
    <div class="mb-4 flex items-center justify-between">
      <h3 class="text-[14px] font-semibold" :style="{ color: 'var(--text-primary)' }">最近打开</h3>
      <UIcon name="i-heroicons-clock" size="15" :style="{ color: 'var(--text-muted)' }" />
    </div>

    <div v-if="!tools.length" class="py-8 text-center text-[12px]" :style="{ color: 'var(--text-muted)' }">
      还没有打开过工具
    </div>

    <ul v-else class="flex flex-col gap-1">
      <li
        v-for="(t, i) in tools"
        :key="t.toolId"
        class="flex items-center gap-2.5 rounded-xl px-2 py-2 transition-colors duration-150 hover:bg-[var(--bg-card-hover)]"
      >
        <span
          class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
          :style="{ backgroundColor: t.accentColor + '22', color: t.accentColor }"
        >
          <UIcon :name="t.icon || 'i-heroicons-squares-2x2'" size="14" />
        </span>
        <span class="min-w-0 flex-1 truncate text-[12px]" :style="{ color: 'var(--text-primary)' }">
          {{ t.name }}
        </span>
        <span class="shrink-0 text-[10px]" :style="{ color: 'var(--text-muted)' }">
          {{ formatTime(t.lastOpenedAt) }}
        </span>
        <span
          class="shrink-0 rounded-full px-1.5 py-0.5 text-[10px]"
          :style="{ backgroundColor: 'var(--bg-card-hover)', color: 'var(--text-secondary)' }"
        >
          {{ i + 1 }}
        </span>
      </li>
    </ul>
  </div>
</template>
