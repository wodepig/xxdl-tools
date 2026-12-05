<script setup lang="ts">
import { computed } from 'vue'
import type { RankItem } from './utils'

/** 横向条形排行：工具使用次数、分类分布、变更类型分布共用 */
const props = withDefaults(
  defineProps<{
    items: RankItem[]
    /** 自定义上限；不传则取列表最大值 */
    max?: number | null
    suffix?: string
    emptyText?: string
    showRank?: boolean
    selectable?: boolean
  }>(),
  { max: null, suffix: '', emptyText: '暂无数据', showRank: true, selectable: false }
)

const emit = defineEmits<{ select: [key: string] }>()

const maxValue = computed(() =>
  props.max !== null
    ? Math.max(1, props.max)
    : Math.max(1, ...props.items.map((i) => Math.max(0, i.value)))
)

function widthOf(value: number): string {
  return `${Math.max(0, Math.min(100, (Math.max(0, value) / maxValue.value) * 100))}%`
}

function iconBg(item: RankItem): string {
  return item.accentColor ? `${item.accentColor}22` : 'var(--db-accent-soft)'
}

function iconColor(item: RankItem): string {
  return item.accentColor || 'var(--db-series-1)'
}
</script>

<template>
  <div v-if="!items.length" class="db-empty">{{ emptyText }}</div>
  <div v-else class="flex flex-col gap-1">
    <div
      v-for="(item, i) in items"
      :key="item.key"
      class="db-row"
      :class="{ 'db-row-static': !selectable }"
      :title="selectable ? `打开 ${item.label}` : `${item.label}：${item.value}${suffix}`"
      @click="selectable && emit('select', item.key)"
    >
      <span
        v-if="showRank"
        class="w-4 shrink-0 text-center text-[11px] tabular-nums"
        :style="{ color: 'var(--text-muted)' }"
      >
        {{ i + 1 }}
      </span>
      <span
        v-if="item.icon"
        class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
        :style="{ backgroundColor: iconBg(item), color: iconColor(item) }"
      >
        <UIcon :name="item.icon || 'i-heroicons-squares-2x2'" :size="14" />
      </span>
      <div class="min-w-0 flex-1">
        <div class="flex items-center justify-between gap-2">
          <span class="truncate text-[12px]" :style="{ color: 'var(--text-primary)' }">
            {{ item.label }}
          </span>
          <span
            class="shrink-0 text-[11px] tabular-nums"
            :style="{ color: item.disabled ? 'var(--text-muted)' : 'var(--text-secondary)' }"
          >
            {{ item.value }}{{ item.suffix ?? suffix }}
          </span>
        </div>
        <div class="db-bar-track mt-1.5">
          <div
            class="db-bar-fill"
            :style="{
              width: widthOf(item.value),
              backgroundColor: item.color || 'var(--db-series-1)'
            }"
          />
        </div>
      </div>
    </div>
  </div>
</template>
