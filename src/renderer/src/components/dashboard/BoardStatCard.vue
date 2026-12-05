<script setup lang="ts">
import { computed } from 'vue'
import { clampPercent } from './utils'

type Tone = 'info' | 'success' | 'warning' | 'danger' | 'neutral' | 'accent'

const props = withDefaults(
  defineProps<{
    label: string
    value: string | number
    icon: string
    tone?: Tone
    hint?: string
    /** 传数字时底部显示进度条（0-100） */
    progress?: number | null
  }>(),
  { tone: 'accent', hint: '', progress: null }
)

const toneColor = computed(() => `var(--db-tone-${props.tone})`)
const toneBg = computed(() => `var(--db-tone-${props.tone}-bg)`)
</script>

<template>
  <div class="db-kpi">
    <div
      class="db-kpi-icon"
      :style="{ backgroundColor: toneBg, color: toneColor }"
    >
      <UIcon :name="icon" :size="18" />
    </div>
    <div class="db-kpi-value">{{ value }}</div>
    <div class="db-kpi-label">{{ label }}</div>
    <div v-if="hint" class="db-kpi-hint" :title="hint">{{ hint }}</div>
    <div v-if="progress !== null" class="db-kpi-progress">
      <span
        :style="{ width: clampPercent(progress) + '%', backgroundColor: toneColor }"
      />
    </div>
  </div>
</template>
