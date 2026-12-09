<script setup lang="ts">
/**
 * 工作台细顶栏：可点击面包屑 + 全局搜索 + 消息 / 窗口控制。
 * 整行是窗口拖拽区（frame:false 后由它承载），交互元素单独 no-drag。
 * position=top 时由本组件承载横向导航，取代左侧栏。
 * 主题与设置按钮已取消：主题仍在侧栏底部，设置仍从侧栏「设置」子菜单进入。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useToast } from '../../composables/useToast'
import { ipcClient } from '../../ipc/client'
import type { Crumb } from '../../composables/layout/useBreadcrumbs'
import DeskMenuContent from './DeskMenuContent.vue'
import GlobalSearch from './GlobalSearch.vue'
import type { WorkbenchMenuDensity } from '../../../../shared/types/workbench-menu'

interface Props {
  crumbs?: Crumb[]
  showNav?: boolean
  density?: WorkbenchMenuDensity
  isToolPage?: boolean
  activeCategory?: string
  pinnedToolIds?: string[]
  activeToolId?: string
}
withDefaults(defineProps<Props>(), {
  crumbs: () => [
    { label: '工作台', routeName: 'dashboard' },
    { label: '首页总览' }
  ],
  showNav: false,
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

/** 全局搜索命令面板：Ctrl/⌘ + K 打开 */
const searchOpen = ref(false)
function openSearch(): void {
  searchOpen.value = true
}
function onKeydown(e: KeyboardEvent): void {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    openSearch()
  }
}
onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <header class="ds-topbar">
    <div class="ds-crumb">
      <template v-for="(c, i) in crumbs" :key="i">
        <span v-if="i" class="sep">/</span>
        <button
          v-if="c.routeName && i < crumbs.length - 1"
          class="ds-crumb-link ds-no-drag"
          @click="emit('navigate', c.routeName, c.query)"
        >
          {{ c.label }}
        </button>
        <b v-else>{{ c.label }}</b>
      </template>
    </div>

    <!-- position=top：横向导航占满中间区域 -->
    <DeskMenuContent
      v-if="showNav"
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

    <!-- 全局搜索：点击或 Ctrl/⌘ + K 打开命令面板 -->
    <button class="ds-search ds-no-drag" type="button" title="全局搜索（Ctrl / ⌘ + K）" @click="openSearch">
      <UIcon name="i-heroicons-magnifying-glass" :size="15" />
      <span class="ds-search-hint">搜索项目 / 任务 / 待办…</span>
      <span class="ds-kbd">⌘K</span>
    </button>

    <div class="ds-topbar-actions">
      <button class="ds-icon-btn ds-msg-btn" title="消息" @click="emit('toggleMessages')">
        <UIcon name="i-heroicons-bell" :size="17" />
        <span v-if="hasMessages" class="ds-msg-dot" />
      </button>
      <button class="ds-icon-btn" title="最小化" @click="ipcClient.minimize()">
        <UIcon name="i-heroicons-minus" :size="16" />
      </button>
      <button class="ds-icon-btn" title="最大化 / 还原" @click="ipcClient.maximize()">
        <UIcon name="i-heroicons-arrows-pointing-out" :size="15" />
      </button>
      <button class="ds-icon-btn danger" title="关闭" @click="ipcClient.close()">
        <UIcon name="i-heroicons-x-mark" :size="16" />
      </button>
    </div>

    <GlobalSearch :open="searchOpen" @close="searchOpen = false" />
  </header>
</template>
