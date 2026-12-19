<script setup lang="ts">
import type { FenxiWorkspace } from '../../../composables/fenxi/useFenxiWorkspace'

defineProps<{ ctx: FenxiWorkspace }>()
</script>

<template>
  <div class="fx-step-nav mb-4 grid grid-cols-5 gap-2">
    <button
      v-for="(s, i) in ctx.STEPS"
      :key="s.title"
      class="fx-step"
      :class="{ 'is-active': ctx.step.value === i }"
      @click="ctx.goStep(i)"
    >
      <div class="flex items-center gap-2">
        <span class="fx-step-index" :class="{ 'is-done': ctx.stepDone.value[i], 'is-active': ctx.step.value === i }">
          <UIcon v-if="ctx.stepDone.value[i]" name="i-heroicons-check" size="12" />
          <template v-else>{{ i + 1 }}</template>
        </span>
        <span class="truncate text-[13px] font-medium">{{ s.title }}</span>
      </div>
      <div class="mt-1 truncate text-[11px]" :style="{ color: 'var(--text-muted)' }">{{ s.desc }}</div>
    </button>
  </div>
</template>
