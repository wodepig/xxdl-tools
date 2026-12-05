<script setup lang="ts">
/** 环形图：纯 SVG，段色由父级传入 CSS 变量字符串（SVG attribute 不解析 var()）。 */
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    segments: { key: string; label: string; value: number; color: string }[]
    centerLabel?: string
    emptyText?: string
  }>(),
  { centerLabel: '总计', emptyText: '暂无数据' }
)

const R = 54
const C = 2 * Math.PI * R
const total = computed(() => props.segments.reduce((s, x) => s + Math.max(0, x.value), 0))
const arcs = computed(() => {
  if (!total.value) return []
  let acc = 0
  const out: { key: string; color: string; dash: string; offset: number }[] = []
  for (const s of props.segments) {
    if (s.value <= 0) continue
    const len = (s.value / total.value) * C
    out.push({
      key: s.key,
      color: s.color,
      dash: `${Math.max(0, len - (len > 8 ? 2 : 0))} ${C}`,
      offset: -acc
    })
    acc += len
  }
  return out
})
</script>

<template>
  <div class="flex flex-wrap items-center gap-5">
    <div class="relative shrink-0" style="width: 150px; height: 150px">
      <svg viewBox="0 0 160 160" class="ds-chart-svg" role="img">
        <circle cx="80" cy="80" :r="R" fill="none" stroke-width="16" :style="{ stroke: 'var(--ds-track)' }" />
        <circle
          v-for="a in arcs"
          :key="a.key"
          cx="80"
          cy="80"
          :r="R"
          fill="none"
          stroke-width="16"
          transform="rotate(-90 80 80)"
          :style="{ stroke: a.color }"
          :stroke-dasharray="a.dash"
          :stroke-dashoffset="a.offset"
        />
        <text
          x="80"
          y="77"
          text-anchor="middle"
          :style="{ fontSize: '28px', fontWeight: 700, fill: 'var(--ds-text)' }"
        >
          {{ total }}
        </text>
        <text
          x="80"
          y="99"
          text-anchor="middle"
          :style="{ fontSize: '11px', fill: 'var(--ds-text-3)' }"
        >
          {{ total ? centerLabel : emptyText }}
        </text>
      </svg>
    </div>
    <div class="min-w-0 flex-1">
      <div v-if="!total" class="ds-empty !py-4">{{ emptyText }}</div>
      <div v-else class="ds-legend !mt-0">
        <div v-for="s in segments" :key="s.key" class="ds-legend-row">
          <span class="sw" :style="{ backgroundColor: s.color }" />
          <span class="truncate">{{ s.label }}</span>
          <span class="val">{{ s.value }}</span>
        </div>
      </div>
    </div>
  </div>
</template>
