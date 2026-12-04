<script setup lang="ts">
import { computed } from 'vue'
import MenuBarContent from './MenuBarContent.vue'
import WindowControls from './WindowControls.vue'
import type { WorkbenchMenuDensity } from '../../../../shared/types/workbench-menu'

/**
 * 占布局流的菜单栏容器：左侧竖栏（position=left）或顶部横栏（position=top）。
 * 与 FloatingMenuBar 的区别是它参与 flex 布局、不透明、会挤压内容区。
 */
interface Props {
  variant?: 'left' | 'top'
  density?: WorkbenchMenuDensity
  isToolPage?: boolean
  activeCategory?: string
  pinnedToolIds?: string[]
  activeToolId?: string
  pinned?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  variant: 'left',
  density: 'detailed',
  isToolPage: false,
  activeCategory: 'all',
  pinnedToolIds: () => [],
  activeToolId: '',
  pinned: false
})

const emit = defineEmits<{
  navigate: [routeName: string]
  selectCategory: [category: string]
  openTool: [toolId: string]
  unpinTool: [toolId: string]
  toggleCurrentPin: []
  back: []
  toggleCollapse: []
  togglePin: []
}>()

const left = computed(() => props.variant === 'left')
const iconsOnly = computed(() => props.density === 'icons')

/** 底部「收起/展开」：detailed↔icons 快捷切换，不新增独立持久化字段 */
const collapsedLabel = computed(() => (iconsOnly.value ? '展开菜单栏' : '收起菜单栏'))
</script>

<template>
  <!-- 左侧竖栏 -->
  <aside
    v-if="left"
    class="flex shrink-0 flex-col border-r transition-all duration-200"
    :class="iconsOnly ? 'w-16' : 'w-55'"
    :style="{
      borderColor: 'var(--border)',
      backgroundColor: 'var(--bg-sidebar)'
    }"
  >
    <MenuBarContent
      orientation="vertical"
      :density="density"
      :is-tool-page="isToolPage"
      :active-category="activeCategory"
      :pinned-tool-ids="pinnedToolIds"
      :active-tool-id="activeToolId"
      @navigate="emit('navigate', $event)"
      @select-category="emit('selectCategory', $event)"
      @open-tool="emit('openTool', $event)"
      @unpin-tool="emit('unpinTool', $event)"
      @toggle-current-pin="emit('toggleCurrentPin')"
      @back="emit('back')"
    />

    <!-- 底部：窗口控制（工具页）/ 收起·固定按钮 -->
    <div class="mt-auto shrink-0 border-t px-3 py-3" :style="{ borderColor: 'var(--border)' }">
      <div v-if="isToolPage" class="mb-2 flex items-center gap-1">
        <WindowControls :icon-size="16" />
      </div>
      <div class="flex items-center gap-1">
        <button
          v-if="iconsOnly"
          class="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg transition-colors"
          :class="pinned ? 'bg-[rgba(99,102,241,0.15)] text-[#6366f1]' : 'hover:bg-[var(--border)]'"
          :style="{ color: pinned ? '#6366f1' : 'var(--text-muted)' }"
          :title="pinned ? '已固定，点击工具不自动收起' : '未固定，点击工具自动收起'"
          @click="emit('togglePin')"
        >
          <UIcon :name="pinned ? 'i-heroicons-lock-closed' : 'i-heroicons-lock-open'" size="16" />
        </button>
        <button
          class="flex h-9 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--border)]"
          :class="iconsOnly ? 'w-9' : 'w-full'"
          :style="{ color: 'var(--text-muted)' }"
          :title="collapsedLabel"
          @click="emit('toggleCollapse')"
        >
          <UIcon
            :name="iconsOnly ? 'i-heroicons-chevron-double-right' : 'i-heroicons-chevron-double-left'"
            size="16"
          />
          <span v-if="!iconsOnly" class="ml-2 text-xs">{{ collapsedLabel }}</span>
        </button>
      </div>
    </div>
  </aside>

  <!-- 顶部横栏：嵌进 AppTopBar 的中间 slot，与顶栏一体、占布局流；菜单区 no-drag -->
  <div
    v-else
    class="flex min-w-0 flex-1 items-center"
    style="-webkit-app-region: no-drag"
  >
    <MenuBarContent
      orientation="horizontal"
      :density="density"
      :is-tool-page="isToolPage"
      :active-category="activeCategory"
      :pinned-tool-ids="pinnedToolIds"
      :active-tool-id="activeToolId"
      :show-pinned="false"
      class="min-w-0 flex-1 overflow-x-auto"
      @navigate="emit('navigate', $event)"
      @select-category="emit('selectCategory', $event)"
      @open-tool="emit('openTool', $event)"
      @unpin-tool="emit('unpinTool', $event)"
      @toggle-current-pin="emit('toggleCurrentPin')"
      @back="emit('back')"
    />
  </div>
</template>
