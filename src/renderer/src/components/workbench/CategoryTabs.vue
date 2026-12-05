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
  <div class="ds-chip-row !mb-0">
    <button
      v-for="c in categories"
      :key="c.id"
      class="ds-chip"
      :class="{ active: modelValue === c.id }"
      @click="emit('update:modelValue', c.id)"
    >
      {{ c.label }}
      <span v-if="c.count !== undefined" class="ds-muted">{{ c.count }}</span>
    </button>
  </div>
</template>
