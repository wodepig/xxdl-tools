<script setup lang="ts">
/**
 * position=floating 时的悬浮玻璃条：可点击品牌 + 横向导航 + 消息 / 窗口控制。
 * 不渲染应用名标题，工具页也常驻，因此窗口控制放在这条上。
 * 主题按钮已取消（主题仍在侧栏底部），细顶栏的面包屑由 DeskTopBar 承载。
 */
import { computed } from 'vue'
import { ipcClient } from '../../ipc/client'
import { useToast } from '../../composables/useToast'
import DeskMenuContent from './DeskMenuContent.vue'
import type { WorkbenchMenuDensity } from '../../../../shared/types/workbench-menu'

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
  navigate: [routeName: string, query?: Record<string, string>]
  selectCategory: [category: string]
  openTool: [toolId: string]
  unpinTool: [toolId: string]
  toggleCurrentPin: []
  back: []
  toggleTheme: []
  toggleMessages: []
}>()

const { history } = useToast()
const hasMessages = computed(() => history.value.length > 0)
</script>

<template>
  <div class="ds-floating">
    <button
      class="ds-floating-brand flex shrink-0 items-center gap-2 ds-no-drag"
      title="返回首页总览"
      @click="emit('navigate', 'dashboard')"
    >
      <div class="ds-brand-logo !h-7 !w-7 !text-[11px]">&lt;/&gt;</div>
      <span v-if="density !== 'icons'" class="ds-brand-name">工作台</span>
    </button>

    <DeskMenuContent
      orientation="horizontal"
      :density="density"
      :is-tool-page="isToolPage"
      :active-category="activeCategory"
      :pinned-tool-ids="pinnedToolIds"
      :active-tool-id="activeToolId"
      :show-pinned="false"
      class="min-w-0 flex-1"
      @navigate="(n, q) => emit('navigate', n, q)"
      @select-category="emit('selectCategory', $event)"
      @open-tool="emit('openTool', $event)"
      @unpin-tool="emit('unpinTool', $event)"
      @toggle-current-pin="emit('toggleCurrentPin')"
      @back="emit('back')"
      @toggle-collapse="() => {}"
      @toggle-pin="() => {}"
      @toggle-theme="emit('toggleTheme')"
    />

    <div class="flex shrink-0 items-center gap-1.5">
      <button class="ds-icon-btn ds-msg-btn" title="消息" @click="emit('toggleMessages')">
        <UIcon name="i-heroicons-bell" :size="16" />
        <span v-if="hasMessages" class="ds-msg-dot" />
      </button>
      <button class="ds-icon-btn" title="最小化" @click="ipcClient.minimize()">
        <UIcon name="i-heroicons-minus" :size="15" />
      </button>
      <button class="ds-icon-btn" title="最大化 / 还原" @click="ipcClient.maximize()">
        <UIcon name="i-heroicons-arrows-pointing-out" :size="14" />
      </button>
      <button class="ds-icon-btn danger" title="关闭" @click="ipcClient.close()">
        <UIcon name="i-heroicons-x-mark" :size="15" />
      </button>
    </div>
  </div>
</template>
