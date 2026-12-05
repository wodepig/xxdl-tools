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
  <div class="relative w-full">
    <UIcon
      name="i-heroicons-magnifying-glass"
      :size="15"
      class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
      :style="{ color: 'var(--ds-text-3)' }"
    />
    <input
      ref="input"
      :value="modelValue"
      :placeholder="placeholder"
      class="ds-input !pl-9 !pr-16"
      @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
    />
    <span class="ds-kbd pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">Ctrl K</span>
  </div>
</template>
