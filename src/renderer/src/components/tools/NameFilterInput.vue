<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  modelValue: string
  /** 命中数量；与 total 同时传入时在右侧显示「命中 x / y」 */
  matched?: number
  total?: number
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const hasValue = computed(() => props.modelValue.trim().length > 0)

function onInput(e: Event): void {
  emit('update:modelValue', (e.target as HTMLInputElement).value)
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-2">
    <span class="shrink-0 text-xs" :style="{ color: 'var(--text-secondary)' }">文件名筛选</span>
    <div class="relative min-w-[240px] flex-1">
      <UIcon
        name="i-heroicons-funnel"
        size="12"
        class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2"
        :style="{ color: hasValue ? '#6366f1' : 'var(--text-muted)' }"
      />
      <input
        :value="modelValue"
        type="text"
        placeholder="留空=不筛选，支持 * 与 ? 通配，多个关键词用空格或逗号分隔（任一命中）"
        class="w-full rounded-lg border py-1.5 pl-7 pr-7 text-xs outline-none"
        :style="{
          backgroundColor: 'var(--bg-base)',
          borderColor: hasValue ? '#6366f1' : 'var(--border)',
          color: 'var(--text-primary)'
        }"
        @input="onInput"
      />
      <button
        v-if="hasValue"
        type="button"
        class="absolute right-1.5 top-1/2 flex h-4 w-4 -translate-y-1/2 items-center justify-center rounded-full"
        :style="{ backgroundColor: 'var(--border)', color: 'var(--text-secondary)' }"
        title="清除筛选"
        @click="emit('update:modelValue', '')"
      >
        <UIcon name="i-heroicons-x-mark" size="10" />
      </button>
    </div>
    <span
      v-if="hasValue && matched !== undefined && total !== undefined && total > 0"
      class="shrink-0 text-[11px]"
      :style="{ color: 'var(--text-muted)' }"
    >
      命中 {{ matched }} / {{ total }}
    </span>
  </div>
</template>
