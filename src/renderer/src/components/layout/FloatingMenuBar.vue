<script setup lang="ts">
import MenuBarContent from './MenuBarContent.vue'
import WindowControls from './WindowControls.vue'
import type { WorkbenchMenuDensity } from '../../../../shared/types/workbench-menu'

/**
 * 悬浮玻璃菜单栏：position:fixed 脱离布局流，内容区占满全宽不被挤压。
 * 工具页（isToolPage）顶栏消失时依然常驻，所以窗口控制也放在这条上。
 */
interface Props {
  density?: WorkbenchMenuDensity
  isToolPage?: boolean
  activeCategory?: string
  pinnedToolIds?: string[]
  activeToolId?: string
}

withDefaults(defineProps<Props>(), {
  density: 'detailed',
  isToolPage: false,
  activeCategory: 'all',
  pinnedToolIds: () => [],
  activeToolId: ''
})

const emit = defineEmits<{
  navigate: [routeName: string]
  selectCategory: [category: string]
  openTool: [toolId: string]
  unpinTool: [toolId: string]
  toggleCurrentPin: []
  back: []
  toggleTheme: []
  openSettings: []
}>()
</script>

<template>
  <div class="wb-floating-root pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center px-4 pt-3">
    <div
      class="wb-glass pointer-events-auto flex w-full max-w-[1400px] items-center gap-2 rounded-2xl border px-3 py-2"
      style="-webkit-app-region: no-drag"
    >
      <!-- 品牌 -->
      <div class="flex shrink-0 items-center gap-2 pr-1">
        <img src="/icon.png" alt="筱筱的工具箱" class="h-7 w-7 rounded-lg object-cover" />
        <span
          v-if="density !== 'icons'"
          class="text-[13px] font-semibold"
          style="color: var(--text-primary)"
        >筱筱的工具箱</span>
      </div>

      <div class="flex min-w-0 flex-1 items-center overflow-x-auto">
        <MenuBarContent
          orientation="horizontal"
          :density="density"
          :is-tool-page="isToolPage"
          :active-category="activeCategory"
          :pinned-tool-ids="pinnedToolIds"
          :active-tool-id="activeToolId"
          :show-pinned="false"
          class="min-w-0 flex-1"
          @navigate="emit('navigate', $event)"
          @select-category="emit('selectCategory', $event)"
          @open-tool="emit('openTool', $event)"
          @unpin-tool="emit('unpinTool', $event)"
          @toggle-current-pin="emit('toggleCurrentPin')"
          @back="emit('back')"
        />
      </div>

      <div class="flex shrink-0 items-center gap-0.5">
        <button
          class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--border)]"
          :style="{ color: 'var(--text-secondary)' }"
          title="切换主题"
          @click="emit('toggleTheme')"
        >
          <UIcon name="i-heroicons-sun" size="17" />
        </button>
        <button
          class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--border)]"
          :style="{ color: 'var(--text-secondary)' }"
          title="设置"
          @click="emit('openSettings')"
        >
          <UIcon name="i-heroicons-cog-6-tooth" size="17" />
        </button>
        <WindowControls :icon-size="16" />
      </div>
    </div>
  </div>
</template>

<style>
.wb-glass {
  background: rgba(255, 255, 255, 0.72);
  border-color: rgba(15, 23, 42, 0.12);
  backdrop-filter: blur(18px) saturate(160%);
  -webkit-backdrop-filter: blur(18px) saturate(160%);
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.18), 0 2px 8px rgba(15, 23, 42, 0.08);
}
html[data-theme='dark'] .wb-glass {
  background: rgba(24, 27, 38, 0.72);
  border-color: rgba(255, 255, 255, 0.12);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45), 0 2px 8px rgba(0, 0, 0, 0.25);
}
</style>
