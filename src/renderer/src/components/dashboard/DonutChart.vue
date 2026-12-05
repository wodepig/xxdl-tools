<script setup lang="ts">
import { computed } from 'vue'
import type { DonutSegment } from './utils'

/**
 * 纯 SVG 环形图，不引入图表库。
 * 段色通过 CSS style 绑定 var(--db-series-*)，SVG presentation attribute 不解析 var()。
 */
const props = withDefaults(
  defineProps<{
    segments: DonutSegment[]
    centerLabel?: string
    emptyText?: string
  }>(),
  { centerLabel: '总计', emptyText: '暂无数据' }
)

const R = 54
const C = 2 * Math.PI * R

interface Arc {
  key: string
  color: string
  dash: string
  offset: number
}

const total = computed(() => props.segments.reduce((sum, s) => sum + Math.max(0, s.value), 0))

const arcs = computed<Arc[]>(() => {
  if (!total.value) return []
  let acc = 0
  const out: Arc[] = []
  for (const s of props.segments) {
    if (s.value <= 0) continue
    const len = (s.value / total.value) * C
    const visible = Math.max(0, len - (len > 8 ? 2 : 0))
    out.push({ key: s.key, color: s.color, dash: `${visible} ${C}`, offset: -acc })
    acc += len
  }
  return out
})
</script>

<template>
  <div class="flex flex-wrap items-center gap-5 sm:flex-nowrap">
    <div class="relative shrink-0" style="width: 156px; height: 156px">
      <svg viewBox="0 0 160 160" style="width: 100%; height: 100%; display: block" role="img">
        <circle
          cx="80"
          cy="80"
          :r="R"
          fill="none"
          stroke-width="16"
          :style="{ stroke: 'var(--db-track)' }"
        />
        <circle
          v-for="arc in arcs"
          :key="arc.key"
          cx="80"
          cy="80"
          :r="R"
          fill="none"
          stroke-width="16"
          transform="rotate(-90 80 80)"
          :style="{ stroke: arc.color }"
          :stroke-dasharray="arc.dash"
          :stroke-dashoffset="arc.offset"
        />
        <text
          x="80"
          y="76"
          text-anchor="middle"
          style="font-size: 28px; font-weight: 700; fill: var(--text-primary)"
        >
          {{ total }}
        </text>
        <text
          x="80"
          y="98"
          text-anchor="middle"
          style="font-size: 11px; fill: var(--text-muted)"
        >
          {{ total ? centerLabel : emptyText }}
        </text>
      </svg>
    </div>

    <div class="min-w-0 flex-1">
      <div v-if="!total" class="db-empty !py-4">{{ emptyText }}</div>
      <div v-else class="flex flex-col gap-2">
        <div
          v-for="s in segments"
          :key="s.key"
          class="db-legend-item justify-between"
          :title="`${s.label}：${s.value}`"
        >
          <span class="flex min-w-0 items-center gap-2">
            <span class="db-legend-dot" :style="{ backgroundColor: s.color }" />
            <span class="truncate">{{ s.label }}</span>
          </span>
          <span class="db-legend-value">{{ s.value }}</span>
        </div>
      </div>
    </div>
  </div>
</template>
