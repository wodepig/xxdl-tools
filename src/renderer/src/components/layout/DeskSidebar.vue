<script setup lang="ts">
/**
 * 工作台左侧栏：品牌块 + 导航内容。
 * 不再显示「筱筱的工具箱」应用名，改为工作台品牌（</> + 工作台 + workspace）。
 */
import { computed } from 'vue'
import DeskMenuContent from './DeskMenuContent.vue'
import type { WorkbenchMenuDensity } from '../../../../shared/types/workbench-menu'

interface Props {
  density?: WorkbenchMenuDensity
  isToolPage?: boolean
  activeCategory?: string
  pinnedToolIds?: string[]
  pinnedTaskIds?: string[]
  activeToolId?: string
  pinned?: boolean
}
const props = withDefaults(defineProps<Props>(), {
  density: 'detailed',
  isToolPage: false,
  activeCategory: 'all',
  pinnedToolIds: () => [],
  pinnedTaskIds: () => [],
  activeToolId: '',
  pinned: false
})

const emit = defineEmits<{
  navigate: [routeName: string, query?: Record<string, string>]
  selectCategory: [category: string]
  openTool: [toolId: string]
  unpinTool: [toolId: string]
  openTask: [taskId: string]
  unpinTask: [taskId: string]
  toggleCurrentPin: []
  back: []
  toggleCollapse: []
  togglePin: []
  toggleTheme: []
}>()

const collapsed = computed(() => props.density === 'icons')
</script>

<template>
  <aside class="ds-side" :class="{ collapsed }">
    <div class="ds-brand">
      <div class="ds-brand-logo">&lt;/&gt;</div>
      <div v-if="!collapsed" class="min-w-0">
        <div class="ds-brand-name">工作台</div>
        <div class="ds-brand-sub">v1.0 · workspace</div>
      </div>
    </div>

    <DeskMenuContent
      orientation="vertical"
      :density="density"
      :is-tool-page="isToolPage"
      :active-category="activeCategory"
      :pinned-tool-ids="pinnedToolIds"
      :pinned-task-ids="pinnedTaskIds"
      :active-tool-id="activeToolId"
      :pinned="pinned"
      @navigate="(n, q) => emit('navigate', n, q)"
      @select-category="emit('selectCategory', $event)"
      @open-tool="emit('openTool', $event)"
      @unpin-tool="emit('unpinTool', $event)"
      @open-task="emit('openTask', $event)"
      @unpin-task="emit('unpinTask', $event)"
      @toggle-current-pin="emit('toggleCurrentPin')"
      @back="emit('back')"
      @toggle-collapse="emit('toggleCollapse')"
      @toggle-pin="emit('togglePin')"
      @toggle-theme="emit('toggleTheme')"
    />
  </aside>
</template>
