<script setup lang="ts">
/**
 * 分析云工具（fenxi-tools）
 *
 * 五步向导：工作目录 -> 数据库 -> 导入清单 -> 编辑 req.json -> 汇总输出。
 * 步骤只做导航与状态提示，任何一步都能直接点进去（用户明确要求不强制顺序）。
 */

import { useFenxiWorkspace } from '../../composables/fenxi/useFenxiWorkspace'
import StepNav from '../../components/tools/fenxi/StepNav.vue'
import Step1WorkDir from '../../components/tools/fenxi/Step1WorkDir.vue'
import Step2Database from '../../components/tools/fenxi/Step2Database.vue'
import Step3ImportList from '../../components/tools/fenxi/Step3ImportList.vue'
import Step4ReqEditor from '../../components/tools/fenxi/Step4ReqEditor.vue'
import Step5Summary from '../../components/tools/fenxi/Step5Summary.vue'
import '../../assets/fenxi.css'

const ctx = useFenxiWorkspace()
</script>

<template>
  <div class="tool-page tool-fenxi flex h-full flex-col">
    <!-- 顶部提示条 -->
    <div
      v-if="ctx.notice.value"
      class="mb-3 flex items-center gap-2 rounded-xl border px-4 py-2.5 text-[13px]"
      :style="{
        borderColor: ctx.notice.value.type === 'error' ? '#ef4444' : ctx.notice.value.type === 'success' ? '#10b981' : ctx.ACCENT,
        backgroundColor: ctx.notice.value.type === 'error' ? '#ef444412' : ctx.notice.value.type === 'success' ? '#10b98112' : '#8b5cf612',
        color: ctx.notice.value.type === 'error' ? '#ef4444' : ctx.notice.value.type === 'success' ? '#10b981' : ctx.ACCENT
      }"
    >
      <UIcon
        :name="ctx.notice.value.type === 'error' ? 'i-heroicons-exclamation-circle' : 'i-heroicons-check-circle'"
        size="16"
      />
      <span>{{ ctx.notice.value.text }}</span>
    </div>

    <!-- 步骤条 -->
    <StepNav :ctx="ctx" />

    <div v-if="ctx.loading.value" class="flex flex-1 items-center justify-center">
      <span class="text-[13px]" :style="{ color: 'var(--text-muted)' }">加载中…</span>
    </div>

    <div v-else class="min-h-0 flex-1 overflow-y-auto">
      <!-- ───────── 步骤 1 ───────── -->
      <Step1WorkDir v-if="ctx.step.value === 0" :ctx="ctx" />
      <!-- ───────── 步骤 2 ───────── -->
      <Step2Database v-else-if="ctx.step.value === 1" :ctx="ctx" />
      <!-- ───────── 步骤 3 ───────── -->
      <Step3ImportList v-else-if="ctx.step.value === 2" :ctx="ctx" />
      <!-- ───────── 步骤 4 ───────── -->
      <Step4ReqEditor v-else-if="ctx.step.value === 3" :ctx="ctx" />
      <!-- ───────── 步骤 5 ───────── -->
      <Step5Summary v-else :ctx="ctx" />
    </div>
  </div>
</template>
