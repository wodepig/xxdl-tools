<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{ toolCount?: number; enabledCount?: number }>(),
  { toolCount: 0, enabledCount: 0 }
)

const today = computed(() => {
  const d = new Date()
  const week = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()]
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日 · 星期${week}`
})

const greeting = computed(() => {
  const h = new Date().getHours()
  if (h < 6) return '夜深了，注意休息'
  if (h < 11) return '早上好，开始今天的工作吧'
  if (h < 14) return '中午好，稍作休息'
  if (h < 18) return '下午好，保持节奏'
  return '晚上好，收个尾吧'
})
</script>

<template>
  <div
    class="relative overflow-hidden rounded-3xl px-8 py-9"
    :style="{
      background:
        'linear-gradient(135deg, rgba(99,102,241,0.20) 0%, rgba(6,182,212,0.10) 55%, rgba(139,92,246,0.14) 100%), var(--bg-card)',
      border: '1px solid var(--border)',
      boxShadow: '0 20px 48px rgba(0,0,0,0.28)'
    }"
  >
    <!-- 装饰光斑：纯 CSS，不引入图片资源 -->
    <div
      class="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full"
      style="background: radial-gradient(circle, rgba(99,102,241,0.30), transparent 70%)"
    />
    <div
      class="pointer-events-none absolute -bottom-32 left-1/3 h-64 w-64 rounded-full"
      style="background: radial-gradient(circle, rgba(6,182,212,0.20), transparent 70%)"
    />

    <div class="relative flex flex-wrap items-end justify-between gap-6">
      <div>
        <div
          class="mb-3 inline-flex items-center gap-2 rounded-full px-3 py-1 text-[11px] font-medium tracking-wide"
          :style="{
            backgroundColor: 'rgba(99,102,241,0.16)',
            color: '#818cf8',
            border: '1px solid rgba(99,102,241,0.28)'
          }"
        >
          <UIcon name="i-heroicons-sparkles" size="13" />
          个人工作台
        </div>
        <h1 class="text-[30px] font-bold leading-tight" :style="{ color: 'var(--text-primary)' }">
          {{ greeting }}
        </h1>
        <p class="mt-2 text-[13px]" :style="{ color: 'var(--text-secondary)' }">
          {{ today }} · 工具、数据与快捷入口都在这里
        </p>
      </div>

      <div class="flex gap-3">
        <div
          class="min-w-[112px] rounded-2xl px-5 py-4"
          :style="{ backgroundColor: 'rgba(127,127,127,0.10)', border: '1px solid rgba(127,127,127,0.16)' }"
        >
          <div class="text-[26px] font-bold leading-none" :style="{ color: 'var(--text-primary)' }">
            {{ props.toolCount }}
          </div>
          <div class="mt-1.5 text-[11px]" :style="{ color: 'var(--text-secondary)' }">工具总数</div>
        </div>
        <div
          class="min-w-[112px] rounded-2xl px-5 py-4"
          :style="{ backgroundColor: 'rgba(16,185,129,0.12)', border: '1px solid rgba(16,185,129,0.20)' }"
        >
          <div class="text-[26px] font-bold leading-none" style="color: #10b981">
            {{ props.enabledCount }}
          </div>
          <div class="mt-1.5 text-[11px]" :style="{ color: 'var(--text-secondary)' }">已启用</div>
        </div>
      </div>
    </div>
  </div>
</template>
