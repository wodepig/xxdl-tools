<script setup lang="ts">
import ToolGrid from './ToolGrid.vue'
import type { WorkbenchTool } from '../../../../shared/types/workbench'

withDefaults(
  defineProps<{
    title: string
    tools: WorkbenchTool[]
    icon?: string
    description?: string
    switchable?: boolean
    showPin?: boolean
    pinnedIds?: string[]
    emptyTitle?: string
    emptyDescription?: string
  }>(),
  {
    icon: 'i-heroicons-squares-2x2',
    description: '',
    switchable: false,
    showPin: false,
    pinnedIds: () => [],
    emptyTitle: '这里还没有工具',
    emptyDescription: ''
  }
)

const emit = defineEmits<{
  open: [toolId: string]
  toggleEnabled: [toolId: string, enabled: boolean]
  togglePin: [toolId: string]
}>()
</script>

<template>
  <section class="flex flex-col gap-4">
    <div class="flex flex-wrap items-center gap-2.5">
      <UIcon :name="icon" :size="17" :style="{ color: 'var(--ds-accent)' }" />
      <h3 class="ds-card-title !text-[15px]">{{ title }}</h3>
      <span class="ds-nav-badge !ml-0">{{ tools.length }}</span>
      <span v-if="description" class="text-[11.5px] ds-muted">{{ description }}</span>
    </div>
    <ToolGrid
      :tools="tools"
      :switchable="switchable"
      :show-pin="showPin"
      :pinned-ids="pinnedIds"
      :empty-title="emptyTitle"
      :empty-description="emptyDescription"
      @open="emit('open', $event)"
      @toggle-enabled="(id, enabled) => emit('toggleEnabled', id, enabled)"
      @toggle-pin="emit('togglePin', $event)"
    >
      <template #actions="slotProps">
        <slot name="actions" v-bind="slotProps" />
      </template>
      <template #footer="slotProps">
        <slot name="footer" v-bind="slotProps" />
      </template>
    </ToolGrid>
  </section>
</template>
