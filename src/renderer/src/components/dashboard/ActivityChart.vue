<script setup lang="ts">
import { computed } from 'vue'
import type { DashboardActivityPoint } from '../../../../shared/types/dashboard'

/**
 * 近 14 天活跃趋势：纯 SVG 堆叠柱。
 * 三项数据都来自真实时间戳（提示词创建 / 更新时间、工具目录历史 used_at），
 * 不做任何推测或插值。柱高按当天三项之和，0 值不画矩形。
 */
const props = defineProps<{ points: DashboardActivityPoint[] }>()

const W = 760
const H = 210
const PAD_L = 36
const PAD_R = 12
const PAD_T = 14
const PAD_B = 30
const PLOT_W = W - PAD_L - PAD_R
const PLOT_H = H - PAD_T - PAD_B

const SERIES = [
  { key: 'prompts' as const, label: '新建提示词', color: 'var(--db-series-1)' },
  { key: 'promptsUpdated' as const, label: '更新提示词', color: 'var(--db-series-2)' },
  { key: 'toolOps' as const, label: '工具操作', color: 'var(--db-series-3)' }
]

const niceMax = computed(() => {
  const peak = props.points.reduce(
    (m, p) => Math.max(m, p.prompts + p.promptsUpdated + p.toolOps),
    0
  )
  return Math.max(4, Math.ceil(peak / 4) * 4)
})

const gridLines = computed(() =>
  [0, 1, 2, 3, 4].map((i) => ({
    key: i,
    value: Math.round((niceMax.value * i) / 4),
    y: PAD_T + PLOT_H - (i / 4) * PLOT_H
  }))
)

interface BarSeg {
  key: string
  y: number
  h: number
  color: string
}
interface Bar {
  key: string
  x: number
  label: string
  showLabel: boolean
  segs: BarSeg[]
  detail: string
}

const bars = computed<Bar[]>(() => {
  const slot = PLOT_W / Math.max(props.points.length, 1)
  const barW = Math.max(8, Math.min(30, slot * 0.56))
  return props.points.map((p, i) => {
    let acc = 0
    const segs: BarSeg[] = []
    for (const s of SERIES) {
      const h = (p[s.key] / niceMax.value) * PLOT_H
      if (h > 0) {
        segs.push({
          key: `${p.date}-${s.key}`,
          y: PAD_T + PLOT_H - acc - h,
          h,
          color: s.color
        })
      }
      acc += h
    }
    return {
      key: p.date,
      x: PAD_L + slot * i + (slot - barW) / 2,
      label: p.label,
      showLabel: i % 2 === 0 || i === props.points.length - 1,
      segs,
      detail: `${p.date} · 新建提示词 ${p.prompts} · 更新提示词 ${p.promptsUpdated} · 工具操作 ${p.toolOps}`
    }
  })
})

const barWidth = computed(() => {
  const slot = PLOT_W / Math.max(props.points.length, 1)
  return Math.max(8, Math.min(30, slot * 0.56))
})

const hasActivity = computed(() =>
  props.points.some((p) => p.prompts + p.promptsUpdated + p.toolOps > 0)
)
</script>

<template>
  <div>
    <svg
      :viewBox="`0 0 ${W} ${H}`"
      style="width: 100%; height: auto; display: block"
      role="img"
      aria-label="近 14 天活跃趋势"
    >
      <!-- 横向网格与刻度 -->
      <g v-for="g in gridLines" :key="g.key">
        <line
          :x1="PAD_L"
          :x2="W - PAD_R"
          :y1="g.y"
          :y2="g.y"
          stroke-width="1"
          :style="{ stroke: 'var(--db-grid)' }"
        />
        <text
          :x="PAD_L - 8"
          :y="g.y + 3"
          text-anchor="end"
          style="font-size: 10px; fill: var(--text-muted)"
        >
          {{ g.value }}
        </text>
      </g>

      <!-- 每日堆叠柱 -->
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
          :y="H - 10"
          text-anchor="middle"
          style="font-size: 10px; fill: var(--text-muted)"
        >
          {{ bar.label }}
        </text>
      </g>
    </svg>

    <div class="mt-2 flex flex-wrap items-center justify-between gap-2">
      <div class="db-legend">
        <div v-for="s in SERIES" :key="s.key" class="db-legend-item">
          <span class="db-legend-dot" :style="{ backgroundColor: s.color }" />
          {{ s.label }}
        </div>
      </div>
      <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
        {{ hasActivity ? '按本地日期统计 · 悬停柱体查看明细' : '近 14 天暂无活动记录' }}
      </span>
    </div>
  </div>
</template>
