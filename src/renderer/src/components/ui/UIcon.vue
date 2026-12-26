<script setup lang="ts">
import { computed } from 'vue'

import { resolveIcon } from '../../utils/icons'

const props = withDefaults(
  defineProps<{
    name: string
    size?: string | number
  }>(),
  {
    size: 20
  }
)

const icon = computed(() => resolveIcon(props.name))
const viewBox = computed(() => {
  const data = icon.value
  return data ? `${data.left} ${data.top} ${data.width} ${data.height}` : '0 0 24 24'
})

const pixelSize = computed(() => {
  const s = props.size
  if (!s) return 20
  return Number.isNaN(+s) ? 20 : +s
})
</script>

<template>
  <svg
    v-if="icon"
    v-html="icon.body"
    xmlns="http://www.w3.org/2000/svg"
    :viewBox="viewBox"
    :width="pixelSize"
    :height="pixelSize"
    class="shrink-0 align-middle"
  />
  <!-- fallback: 图标不存在时显示占位 -->
  <span
    v-else
    class="inline-flex items-center justify-center rounded"
    :style="{ width: pixelSize + 'px', height: pixelSize + 'px', fontSize: pixelSize * 0.6 + 'px' }"
    >?</span
  >
</template>
