<script setup lang="ts">
/**
 * 项目详情概览：整体进度环图 + 4 项指标 + 三张分布卡。
 * 纯手写 SVG / CSS，不引图表库；SVG 段色走 CSS class 与 :style 绑定的 var()。
 */
import { computed } from 'vue'
import type { LeadStatus } from '../../../../../shared/types/lead'

const props = defineProps<{
  progress: number
  taskBy: { todo: number; doing: number; done: number }
  taskTotal: number
  wiBy: { todo: number; doing: number; done: number }
  wiTotal: number
  promptTotal: number
  leadBy: Record<LeadStatus, number>
  leadTotal: number
  leadConverted: number
}>()

const R = 64
const C = 2 * Math.PI * R
const arc = computed(() => ((Math.min(100, Math.max(0, props.progress)) / 100) * C).toFixed(1))
const rest = computed(() => (C - Number(arc.value)).toFixed(1))

const taskRate = computed(() => (props.taskTotal ? Math.round((props.taskBy.done / props.taskTotal) * 100) : 0))
const wiRate = computed(() => (props.wiTotal ? Math.round((props.wiBy.done / props.wiTotal) * 100) : 0))
const leadConv = computed(() => (props.leadTotal ? Math.round((props.leadConverted / props.leadTotal) * 100) : 0))

const metrics = computed(() => [
  { label: '任务完成率', val: `${taskRate.value}%`, sub: `${props.taskBy.done}/${props.taskTotal} 任务`, color: 'var(--pd-sky)' },
  { label: '工作项完成率', val: `${wiRate.value}%`, sub: `${props.wiBy.done}/${props.wiTotal} 工作项`, color: 'var(--ds-accent)' },
  { label: '提示词记录', val: String(props.promptTotal), sub: '手写主提示词', color: 'var(--pd-purple)' },
  { label: '线索转化率', val: `${leadConv.value}%`, sub: `${props.leadConverted}/${props.leadTotal} 线索`, color: 'var(--pd-green)' }
])

/** 任务状态分段环：用 dasharray + dashoffset 依次拼接 */
const segs = computed(() => [
  { label: '待办', value: props.taskBy.todo, color: 'var(--pd-amber)' },
  { label: '进行中', value: props.taskBy.doing, color: 'var(--ds-accent)' },
  { label: '已完成', value: props.taskBy.done, color: 'var(--pd-sky)' }
])
const arcs = computed(() => {
  let off = 0
  const r = 52
  const c = 2 * Math.PI * r
  return segs.value.map((s) => {
    const len = props.taskTotal ? (s.value / props.taskTotal) * c : 0
    const el = {
      color: s.color,
      dash: `${len.toFixed(1)} ${(c - len).toFixed(1)}`,
      offset: (-off).toFixed(1)
    }
    off += len
    return el
  })
})

function bars(rows: { label: string; value: number; color: string }[]) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return rows.map((r) => ({ ...r, width: `${(r.value / max) * 100}%` }))
}

const wiBars = computed(() =>
  bars([
    { label: '待办', value: props.wiBy.todo, color: 'var(--pd-amber)' },
    { label: '进行中', value: props.wiBy.doing, color: 'var(--ds-accent)' },
    { label: '已完成', value: props.wiBy.done, color: 'var(--pd-sky)' }
  ])
)
const leadBars = computed(() =>
  bars([
    { label: '新线索', value: props.leadBy.new, color: 'var(--pd-sky)' },
    { label: '跟进中', value: props.leadBy.following, color: 'var(--ds-accent)' },
    { label: '已转化', value: props.leadBy.converted, color: 'var(--pd-green)' },
    { label: '已搁置', value: props.leadBy.dropped, color: 'var(--ds-text-3)' }
  ])
)
</script>

<template>
  <div class="pd-overview">
    <div class="pd-ring">
      <svg viewBox="0 0 160 160" style="width: 150px; height: 150px">
        <circle class="pd-ring-track" cx="80" cy="80" :r="R" fill="none" stroke-width="15" />
        <circle
          class="pd-ring-value"
          cx="80"
          cy="80"
          :r="R"
          fill="none"
          stroke-width="15"
          stroke-linecap="round"
          :stroke-dasharray="`${arc} ${rest}`"
          transform="rotate(-90 80 80)"
        />
        <text class="pd-ring-num" x="80" y="77" text-anchor="middle" font-size="28" font-weight="700">
          {{ progress }}%
        </text>
        <text class="pd-ring-label" x="80" y="98" text-anchor="middle" font-size="11">整体进度</text>
      </svg>
    </div>
    <div class="pd-metrics">
      <div v-for="m in metrics" :key="m.label" class="pd-metric">
        <div class="pd-om-top">
          <span class="pd-om-dot" :style="{ background: m.color }" />
          <span class="pd-om-label">{{ m.label }}</span>
        </div>
        <div class="pd-om-val">{{ m.val }}</div>
        <div class="pd-om-sub">{{ m.sub }}</div>
      </div>
    </div>
  </div>

  <div class="pd-charts">
    <!-- 任务状态分布 -->
    <div class="pd-card pd-span-4">
      <div class="pd-card-head"><h3>任务状态分布</h3></div>
      <div class="pd-card-body">
        <div v-if="taskTotal" class="pd-ring-wrap">
          <svg viewBox="0 0 160 160" style="width: 130px; height: 130px">
            <circle class="pd-ring-track" cx="80" cy="80" r="52" fill="none" stroke-width="13" />
            <circle
              v-for="(a, i) in arcs"
              :key="i"
              cx="80"
              cy="80"
              r="52"
              fill="none"
              :style="{ stroke: a.color }"
              stroke-width="13"
              :stroke-dasharray="a.dash"
              :stroke-dashoffset="a.offset"
              transform="rotate(-90 80 80)"
            />
            <text class="pd-ring-num" x="80" y="78" text-anchor="middle" font-size="24" font-weight="700">
              {{ taskTotal }}
            </text>
            <text class="pd-ring-label" x="80" y="98" text-anchor="middle" font-size="11">任务</text>
          </svg>
          <div class="pd-legend" style="flex: 1; min-width: 100px">
            <div v-for="s in segs" :key="s.label" class="pd-legend-row">
              <span class="sw" :style="{ background: s.color }" />{{ s.label }}
              <span class="val">{{ s.value }}</span>
            </div>
          </div>
        </div>
        <div v-else class="pd-empty" style="padding: 18px">暂无任务</div>
      </div>
    </div>

    <!-- 工作项完成情况 -->
    <div class="pd-card pd-span-4">
      <div class="pd-card-head"><h3>工作项完成情况</h3></div>
      <div class="pd-card-body">
        <div v-if="wiTotal" class="pd-hbar">
          <div v-for="b in wiBars" :key="b.label" class="pd-hbar-row">
            <span class="pd-hb-label">{{ b.label }}</span>
            <div class="pd-hbar-track"><i :style="{ width: b.width, background: b.color }" /></div>
            <span class="pd-hb-val">{{ b.value }}</span>
          </div>
        </div>
        <div v-else class="pd-empty" style="padding: 18px">暂无工作项</div>
      </div>
    </div>

    <!-- 线索状态分布 -->
    <div class="pd-card pd-span-4">
      <div class="pd-card-head"><h3>线索状态分布</h3></div>
      <div class="pd-card-body">
        <div v-if="leadTotal" class="pd-hbar">
          <div v-for="b in leadBars" :key="b.label" class="pd-hbar-row">
            <span class="pd-hb-label">{{ b.label }}</span>
            <div class="pd-hbar-track"><i :style="{ width: b.width, background: b.color }" /></div>
            <span class="pd-hb-val">{{ b.value }}</span>
          </div>
        </div>
        <div v-else class="pd-empty" style="padding: 18px">暂无线索</div>
      </div>
    </div>
  </div>
</template>
