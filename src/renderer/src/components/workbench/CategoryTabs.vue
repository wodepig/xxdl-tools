<script setup lang="ts">
interface CategoryTabItem {
  id: string
  label: string
  count?: number
}

defineProps<{
  categories: CategoryTabItem[]
  modelValue: string
}>()

const emit = defineEmits<{ 'update:modelValue': [id: string] }>()
</script>

<template>
  <div class="flex flex-wrap items-center gap-1.5">
    <button
      v-for="c in categories"
      :key="c.id"
      class="flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium transition-all duration-150"
      :style="
        modelValue === c.id
          ? { backgroundColor: 'rgba(99,102,241,0.16)', color: '#818cf8', boxShadow: 'inset 0 0 0 1px rgba(99,102,241,0.28)' }
          : { backgroundColor: 'var(--bg-card)', color: 'var(--text-secondary)', border: '1px solid var(--border)' }
      "
      @click="emit('update:modelValue', c.id)"
    >
      {{ c.label }}
      <span
        v-if="c.count !== undefined"
        class="text-[10px] opacity-70"
      >{{ c.count }}</span>
    </button>
  </div>
</template>
