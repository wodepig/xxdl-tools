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
    <div class="flex items-center gap-2.5">
      <UIcon :name="icon" size="17" :style="{ color: 'var(--text-secondary)' }" />
      <h3 class="text-[15px] font-semibold" :style="{ color: 'var(--text-primary)' }">
        {{ title }}
      </h3>
      <span
        class="rounded-full px-2 py-0.5 text-[11px]"
        :style="{ backgroundColor: 'var(--bg-card-hover)', color: 'var(--text-secondary)' }"
      >
        {{ tools.length }}
      </span>
      <span v-if="description" class="ml-1 text-[11px]" :style="{ color: 'var(--text-muted)' }">
        {{ description }}
      </span>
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
