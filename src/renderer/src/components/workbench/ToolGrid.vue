<script setup lang="ts">
import ToolCard from '../tools/ToolCard.vue'
import type { WorkbenchTool } from '../../../../shared/types/workbench'

const props = withDefaults(
  defineProps<{
    tools: WorkbenchTool[]
    switchable?: boolean
    showPin?: boolean
    pinnedIds?: string[]
    emptyTitle?: string
    emptyDescription?: string
  }>(),
  {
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
  <div v-if="!tools.length" class="ds-empty">
    <div class="font-semibold">{{ emptyTitle }}</div>
    <div v-if="emptyDescription" class="mt-1">{{ emptyDescription }}</div>
  </div>
  <div v-else class="ds-tool-grid">
    <ToolCard
      v-for="t in tools"
      :key="t.toolId"
      :tool="t"
      :switchable="switchable"
      :show-pin="showPin"
      :pinned="props.pinnedIds.includes(t.toolId)"
      @click="emit('open', $event)"
      @toggle-enabled="(id, enabled) => emit('toggleEnabled', id, enabled)"
      @toggle-pin="emit('togglePin', $event)"
    >
      <template #actions>
        <slot name="actions" :tool="t" />
      </template>
      <template #footer>
        <slot name="footer" :tool="t" />
      </template>
    </ToolCard>
  </div>
</template>
