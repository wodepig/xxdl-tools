<script setup lang="ts">
/**
 * 近 14 天活跃趋势：纯 SVG 堆叠柱，配色走 --ds-* 变量。
 * 三项数据都来自真实时间戳，不做插值或推测。
 */
import { computed } from 'vue'
import type { DashboardActivityPoint } from '../../../../shared/types/dashboard'

const props = defineProps<{ points: DashboardActivityPoint[] }>()

const W = 760
const H = 200
const PAD_L = 34
const PAD_R = 12
const PAD_T = 12
const PAD_B = 28
const PLOT_W = W - PAD_L - PAD_R
const PLOT_H = H - PAD_T - PAD_B

const SERIES = [
  { key: 'prompts' as const, label: '新建提示词', color: 'var(--ds-accent)' },
  { key: 'promptsUpdated' as const, label: '更新提示词', color: 'var(--ds-purple)' },
  { key: 'toolOps' as const, label: '工具操作', color: 'var(--ds-green)' }
]

const niceMax = computed(() =>
  Math.max(
    4,
    Math.ceil(
      props.points.reduce((m, p) => Math.max(m, p.prompts + p.promptsUpdated + p.toolOps), 0) / 4
    ) * 4
  )
)
const gridLines = computed(() =>
  [0, 1, 2, 3, 4].map((i) => ({
    key: i,
    value: Math.round((niceMax.value * i) / 4),
    y: PAD_T + PLOT_H - (i / 4) * PLOT_H
  }))
)
const slot = computed(() => PLOT_W / Math.max(props.points.length, 1))
const barWidth = computed(() => Math.max(8, Math.min(28, slot.value * 0.56)))
const bars = computed(() =>
  props.points.map((p, i) => {
    let acc = 0
    const segs: { key: string; y: number; h: number; color: string }[] = []
    for (const s of SERIES) {
      const h = (p[s.key] / niceMax.value) * PLOT_H
      if (h > 0) {
        segs.push({ key: `${p.date}-${s.key}`, y: PAD_T + PLOT_H - acc - h, h, color: s.color })
      }
      acc += h
    }
    return {
      key: p.date,
      x: PAD_L + slot.value * i + (slot.value - barWidth.value) / 2,
      label: p.label,
      showLabel: i % 2 === 0 || i === props.points.length - 1,
      segs,
      detail: `${p.date} · 新建 ${p.prompts} · 更新 ${p.promptsUpdated} · 工具 ${p.toolOps}`
    }
  })
)
const hasActivity = computed(() =>
  props.points.some((p) => p.prompts + p.promptsUpdated + p.toolOps > 0)
)
</script>

<template>
  <div>
    <svg :viewBox="`0 0 ${W} ${H}`" class="ds-chart-svg" role="img" aria-label="近 14 天活跃趋势">
      <g v-for="g in gridLines" :key="g.key">
        <line
          :x1="PAD_L"
          :x2="W - PAD_R"
          :y1="g.y"
          :y2="g.y"
          stroke-width="1"
          :style="{ stroke: 'var(--ds-grid)' }"
        />
        <text
          :x="PAD_L - 8"
          :y="g.y + 3"
          text-anchor="end"
          :style="{ fontSize: '10px', fill: 'var(--ds-text-3)' }"
        >
          {{ g.value }}
        </text>
      </g>
      <g v-for="bar in bars" :key="bar.key">
        <title>{{ bar.detail }}</title>
        <rect
          v-for="seg in bar.segs"
          :key="seg.key"
          :x="bar.x"
          :y="seg.y"
          :width="barWidth"
          :height="seg.h"
          rx="2"
          :style="{ fill: seg.color }"
        />
        <text
          v-if="bar.showLabel"
          :x="bar.x + barWidth / 2"
          :y="H - 9"
          text-anchor="middle"
          :style="{ fontSize: '10px', fill: 'var(--ds-text-3)' }"
        >
          {{ bar.label }}
        </text>
      </g>
    </svg>
    <div class="ds-legend-inline">
      <div v-for="s in SERIES" :key="s.key" class="ds-legend-row">
        <span class="sw" :style="{ backgroundColor: s.color }" />
        {{ s.label }}
      </div>
      <span class="ml-auto text-[11px] ds-muted">
        {{ hasActivity ? '按本地日期统计 · 悬停柱体查看明细' : '近 14 天暂无活动记录' }}
      </span>
    </div>
  </div>
</template>
