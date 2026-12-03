<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

withDefaults(defineProps<{ modelValue: string; placeholder?: string }>(), {
  placeholder: '搜索工具名称、描述或标签…'
})

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const input = ref<HTMLInputElement | null>(null)

function onGlobalKeydown(e: KeyboardEvent): void {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    input.value?.focus()
  }
}
onMounted(() => window.addEventListener('keydown', onGlobalKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onGlobalKeydown))
</script>

<template>
  <div
    class="flex h-9 items-center gap-2 rounded-lg border px-3"
    :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
  >
    <UIcon name="i-heroicons-magnifying-glass" size="15" :style="{ color: 'var(--text-muted)' }" />
    <input
      ref="input"
      :value="modelValue"
      :placeholder="placeholder"
      class="min-w-0 flex-1 bg-transparent text-[12px] outline-none"
      :style="{ color: 'var(--text-primary)' }"
      @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
    />
    <kbd
      class="rounded px-1.5 py-0.5 text-[10px]"
      :style="{ backgroundColor: 'var(--bg-card-hover)', color: 'var(--text-muted)' }"
    >Ctrl K</kbd>
  </div>
</template>
