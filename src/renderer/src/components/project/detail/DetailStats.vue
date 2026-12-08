<script setup lang="ts">
/**
 * 项目详情右侧栏「数据概览」：三组竖排条形，替代原来主区的三张分布卡。
 *
 * 每行可点击（把"看"变成"去"）：
 *  - 任务状态行 → 切到任务 Tab 并按该状态筛选
 *  - 模块行 → 切到任务 Tab 并按该模块筛选
 *  - 线索状态行 → 切到线索 Tab 并按该状态筛选
 */
import { computed, ref } from 'vue'
import type { LeadStatus } from '../../../../../shared/types/lead'

const props = defineProps<{
  taskBy: { todo: number; doing: number; done: number }
  taskTotal: number
  moduleBars: { label: string; value: number; color: string; id?: string }[]
  leadBy: Record<LeadStatus, number>
  leadTotal: number
}>()

/** 三组数据用子页签切换（与右侧「动态/任务/入口」同一交互语言） */
const statsTab = ref<'task' | 'module' | 'lead'>('task')
/** ＋ 按钮的文案随页签变化 */
const createLabel = computed(
  () => (statsTab.value === 'task' ? '新建任务' : statsTab.value === 'module' ? '新建模块' : '新建线索')
)

const emit = defineEmits<{
  'filter-task': [status: 'pending' | 'in_progress' | 'completed']
  'filter-module': [moduleId: string]
  'filter-lead': [status: LeadStatus]
  /** 当前页签对应的「新建」：任务 / 模块 / 线索 */
  create: [kind: 'task' | 'module' | 'lead']
}>()

const taskRows = computed(() => [
  { label: '待办', value: props.taskBy.todo, color: 'var(--pd-amber)', key: 'pending' as const },
  { label: '进行中', value: props.taskBy.doing, color: 'var(--ds-accent)', key: 'in_progress' as const },
  { label: '已完成', value: props.taskBy.done, color: 'var(--pd-sky)', key: 'completed' as const }
])
const leadRows = computed(() => [
  { label: '新线索', value: props.leadBy.new, color: 'var(--pd-sky)', key: 'new' as LeadStatus },
  { label: '跟进中', value: props.leadBy.following, color: 'var(--ds-accent)', key: 'following' as LeadStatus },
  { label: '已转化', value: props.leadBy.converted, color: 'var(--pd-green)', key: 'converted' as LeadStatus },
  { label: '已搁置', value: props.leadBy.dropped, color: 'var(--ds-text-3)', key: 'dropped' as LeadStatus }
])

function widthOf(value: number, max: number): string {
  return `${max > 0 ? (value / max) * 100 : 0}%`
}
const taskMax = computed(() => Math.max(1, ...taskRows.value.map((r) => r.value)))
const moduleMax = computed(() => Math.max(1, ...props.moduleBars.map((r) => r.value)))
const leadMax = computed(() => Math.max(1, ...leadRows.value.map((r) => r.value)))
</script>

<template>
  <div class="pd-card pd-stats">
    <div class="pd-card-head">
      <div class="pd-seg" role="group" aria-label="数据概览切换">
        <button :class="{ active: statsTab === 'task' }" @click="statsTab = 'task'">任务</button>
        <button :class="{ active: statsTab === 'module' }" @click="statsTab = 'module'">模块</button>
        <button :class="{ active: statsTab === 'lead' }" @click="statsTab = 'lead'">线索</button>
      </div>
      <button
        class="pd-icon-btn"
        :title="createLabel"
        :aria-label="createLabel"
        @click="emit('create', statsTab)"
      >
        <UIcon name="i-heroicons-plus" :size="14" />
      </button>
    </div>
    <div class="pd-card-body">
      <div v-if="statsTab === 'task'" class="pd-stats-group">
        <button
          v-for="r in taskRows"
          :key="r.key"
          class="pd-stats-row"
          :disabled="!taskTotal"
          :title="`查看「${r.label}」的任务`"
          @click="emit('filter-task', r.key)"
        >
          <span class="lbl">{{ r.label }}</span>
          <span class="track"><i :style="{ width: widthOf(r.value, taskMax), background: r.color }" /></span>
          <span class="val">{{ r.value }}</span>
        </button>
      </div>

      <div v-else-if="statsTab === 'module'" class="pd-stats-group">
        <button
          v-for="(m, i) in moduleBars"
          :key="m.id ?? m.label + i"
          class="pd-stats-row"
          :disabled="!m.id"
          :title="m.id ? `查看「${m.label}」的任务` : '未归属模块的任务'"
          @click="m.id && emit('filter-module', m.id)"
        >
          <span class="lbl">{{ m.label }}</span>
          <span class="track"><i :style="{ width: widthOf(m.value, moduleMax), background: m.color }" /></span>
          <span class="val">{{ m.value }}</span>
        </button>
        <div v-if="!moduleBars.length" class="pd-stats-empty">还没有模块</div>
      </div>

      <div v-else class="pd-stats-group">
        <button
          v-for="r in leadRows"
          :key="r.key"
          class="pd-stats-row"
          :disabled="!leadTotal"
          :title="`查看「${r.label}」的线索`"
          @click="emit('filter-lead', r.key)"
        >
          <span class="lbl">{{ r.label }}</span>
          <span class="track"><i :style="{ width: widthOf(r.value, leadMax), background: r.color }" /></span>
          <span class="val">{{ r.value }}</span>
        </button>
      </div>
    </div>
  </div>
</template>
