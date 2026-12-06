<script setup lang="ts">
/**
 * 工作台细顶栏：可点击面包屑 + 全局搜索 + 消息 / 窗口控制。
 * 整行是窗口拖拽区（frame:false 后由它承载），交互元素单独 no-drag。
 * position=top 时由本组件承载横向导航，取代左侧栏。
 * 主题与设置按钮已取消：主题仍在侧栏底部，设置仍从侧栏「设置」子菜单进入。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useWorkbenchStore } from '../../stores/workbenchStore'
import { useToast } from '../../composables/useToast'
import { ipcClient } from '../../ipc/client'
import type { Crumb } from '../../composables/layout/useBreadcrumbs'
import DeskMenuContent from './DeskMenuContent.vue'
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
const props = withDefaults(defineProps<Props>(), {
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

const workbench = useWorkbenchStore()
const { history } = useToast()
const hasMessages = computed(() => history.value.length > 0)
const keyword = ref('')
const searchRef = ref<HTMLInputElement | null>(null)
const searchFocused = ref(false)

interface SearchHit {
  key: string
  label: string
  icon: string
  kind: string
  run: () => void
}

const PAGE_HITS: SearchHit[] = [
  { key: 'dashboard', label: '首页总览', icon: 'i-heroicons-squares-2x2', kind: '页面', run: () => emit('navigate', 'dashboard') },
  { key: 'project', label: '项目', icon: 'i-heroicons-folder', kind: '页面', run: () => emit('navigate', 'project') },
  { key: 'todo', label: '待办', icon: 'i-heroicons-check-circle', kind: '页面', run: () => emit('navigate', 'todo') },
  { key: 'tool-manage', label: '工具管理', icon: 'i-heroicons-wrench-screwdriver', kind: '页面', run: () => emit('navigate', 'tool-manage') },
  { key: 'settings', label: '应用设置', icon: 'i-heroicons-cog-6-tooth', kind: '页面', run: () => emit('navigate', 'settings') }
]

const hits = computed<SearchHit[]>(() => {
  const k = keyword.value.trim().toLowerCase()
  const toolHits: SearchHit[] = workbench.enabledTools.value.map((t) => ({
    key: t.toolId,
    label: t.name,
    icon: t.icon || 'i-heroicons-squares-2x2',
    kind: '工具',
    run: () => emit('openTool', t.toolId)
  }))
  const pages = PAGE_HITS.filter((p) => !k || p.label.toLowerCase().includes(k))
  const tools = k ? toolHits.filter((t) => t.label.toLowerCase().includes(k)).slice(0, 6) : []
  return [...pages, ...tools].slice(0, 9)
})

function choose(hit: SearchHit): void {
  hit.run()
  keyword.value = ''
  searchFocused.value = false
  searchRef.value?.blur()
}
/** 延迟关浮层，给 mousedown 选中的候选项留出点击时间 */
let blurTimer: ReturnType<typeof setTimeout> | null = null
function onSearchBlur(): void {
  if (blurTimer) clearTimeout(blurTimer)
  blurTimer = setTimeout(() => {
    searchFocused.value = false
  }, 150)
}
function onSearchFocus(): void {
  if (blurTimer) clearTimeout(blurTimer)
  searchFocused.value = true
}
function onKeydown(e: KeyboardEvent): void {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    searchRef.value?.focus()
  } else if (e.key === 'Escape') {
    keyword.value = ''
    searchFocused.value = false
    searchRef.value?.blur()
  } else if (e.key === 'Enter' && searchFocused.value && hits.value.length) {
    e.preventDefault()
    choose(hits.value[0])
  }
}
onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  if (blurTimer) clearTimeout(blurTimer)
})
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

    <!-- 全局搜索：工具 + 页面，Ctrl/⌘ + K 聚焦 -->
    <div class="ds-search ds-no-drag">
      <UIcon name="i-heroicons-magnifying-glass" :size="15" />
      <input
        ref="searchRef"
        v-model="keyword"
        placeholder="搜索工具或页面…"
        @focus="onSearchFocus"
        @blur="onSearchBlur"
      />
      <span class="ds-kbd">⌘K</span>
      <div v-if="searchFocused && keyword.trim()" class="ds-search-pop in-search ds-no-drag">
        <button v-for="h in hits" :key="h.key" @mousedown.prevent="choose(h)">
          <UIcon :name="h.icon" :size="14" />
          <span class="truncate">{{ h.label }}</span>
          <span class="kind">{{ h.kind }}</span>
        </button>
        <div v-if="!hits.length" class="ds-search-empty">没有匹配的工具或页面</div>
      </div>
    </div>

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
  </header>
</template>
