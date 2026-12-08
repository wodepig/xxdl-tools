<script setup lang="ts">
/**
 * 项目详情「一行指标」：把原来的环图 + 4 张指标卡压成一行。
 *
 * 布局：进度条 + 任务 / 提示词 / 模块 / 线索 四组数字，高度约 56px，
 * 让 Tab 与内容回到首屏（原来图表占 388px，Tab 在 643px 处）。
 */
import { computed } from 'vue'
import type { LeadStatus } from '../../../../../shared/types/lead'

const props = defineProps<{
  progress: number
  taskBy: { todo: number; doing: number; done: number }
  taskTotal: number
  promptTotal: number
  moduleTotal: number
  leadBy: Record<LeadStatus, number>
  leadTotal: number
  leadConverted: number
}>()

const taskRate = computed(() =>
  props.taskTotal ? Math.round((props.taskBy.done / props.taskTotal) * 100) : 0
)
const leadConv = computed(() =>
  props.leadTotal ? Math.round((props.leadConverted / props.leadTotal) * 100) : 0
)
</script>

<template>
  <div class="pd-kpi">
    <div class="pd-kpi-progress" :title="`${taskBy.done}/${taskTotal} 任务已完成`">
      <div class="pd-kpi-bar"><i :style="{ width: progress + '%' }" /></div>
      <div class="pd-kpi-pct">{{ progress }}%</div>
    </div>

    <div class="pd-kpi-item">
      <span class="k">任务</span>
      <span class="v">{{ taskBy.done }}<em>/{{ taskTotal }}</em></span>
      <span class="sub">完成率 {{ taskRate }}%</span>
    </div>
    <div class="pd-kpi-item">
      <span class="k">提示词</span>
      <span class="v">{{ promptTotal }}</span>
      <span class="sub">手写记录</span>
    </div>
    <div class="pd-kpi-item">
      <span class="k">模块</span>
      <span class="v">{{ moduleTotal }}</span>
      <span class="sub">分类维度</span>
    </div>
    <div class="pd-kpi-item">
      <span class="k">线索</span>
      <span class="v">{{ leadConverted }}<em>/{{ leadTotal }}</em></span>
      <span class="sub">转化率 {{ leadConv }}%</span>
    </div>
  </div>
</template>
