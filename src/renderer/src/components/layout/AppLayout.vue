<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { ipcClient } from '../../ipc/client'
import { useSettingsStore } from '../../stores/settingsStore'
import { useToolsStore } from '../../stores/toolsStore'
import AppTopBar from './AppTopBar.vue'
import AppSidebar from './AppSidebar.vue'
import UpdateDialog from './UpdateDialog.vue'
import DataDirSetupDialog from './DataDirSetupDialog.vue'

console.log('[AppLayout.vue] Script setup executing')

const router = useRouter()
const route = useRoute()
const settingsStore = useSettingsStore()
const toolsStore = useToolsStore()
const { activeCategory, setCategory } = toolsStore

// 工具详情页：隐藏应用工具栏，扩大工具可用区域
const isToolPage = computed(() => route.name === 'tool')
/** 当前打开的工具 id（用于侧边栏高亮/固定当前工具） */
const activeToolId = computed(() => (route.name === 'tool' ? String(route.params.id ?? '') : ''))

// 上报「上次打开」：写入 tool_state.last_opened_at / open_count，供后续 Dashboard 使用
watch(
  activeToolId,
  (id) => {
    if (id) void ipcClient.workbench.toolOpened(id)
  },
  { immediate: true }
)

function handleBack(): void {
  router.push('/')
}

// 数据目录首次配置引导
const showDataSetup = ref(false)
const defaultDataDir = ref('')

console.log('[AppLayout.vue] Stores initialized')

// 从 settingsStore 同步到本地 ref
const sidebarCollapsed = ref(settingsStore.sidebarCollapsed.value)
const sidebarPinned = ref(settingsStore.sidebarPinned.value)

// 同步到 settingsStore & 持久化
watch(sidebarCollapsed, (val) => {
  settingsStore.sidebarCollapsed.value = val
  ipcClient.setSettings({ sidebarCollapsed: val })
})

watch(sidebarPinned, (val) => {
  settingsStore.sidebarPinned.value = val
  ipcClient.setSettings({ sidebarPinned: val })
})

// 应用主题到 html 元素
function applyTheme(theme: string): void {
  if (theme === 'system') {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
    document.documentElement.setAttribute('data-theme', prefersDark ? 'dark' : 'light')
  } else {
    document.documentElement.setAttribute('data-theme', theme)
  }
}

// 启动时从主进程加载配置
onMounted(async () => {
  console.log('[AppLayout.vue] onMounted - loading settings')
  try {
    const settings = await ipcClient.getSettings()
    console.log('[AppLayout.vue] Settings loaded:', settings)
    settingsStore.theme.value = settings.theme
    settingsStore.sidebarCollapsed.value = settings.sidebarCollapsed
    settingsStore.sidebarPinned.value = settings.sidebarPinned
    sidebarCollapsed.value = settings.sidebarCollapsed
    sidebarPinned.value = settings.sidebarPinned
  } catch (e) {
    console.error('[AppLayout.vue] Failed to load settings:', e)
  }
  applyTheme(settingsStore.theme.value)
  console.log('[AppLayout.vue] onMounted completed, theme applied:', settingsStore.theme.value)

  // 首次使用：检测数据目录是否已配置，未配置则弹出引导
  try {
    const configured = await ipcClient.isDataDirConfigured()
    if (!configured) {
      defaultDataDir.value = await ipcClient.getDataDir()
      showDataSetup.value = true
    }
  } catch (e) {
    console.error('[AppLayout.vue] Failed to check data dir configured:', e)
  }
})

function closeDataSetup(): void {
  showDataSetup.value = false
}

// 监听主题变化
watch(() => settingsStore.theme.value, (newTheme) => {
  applyTheme(newTheme)
})

// 响应式：窗口变窄时自动折叠侧边栏
function checkWidth(): void {
  if (window.innerWidth < 1100) {
    sidebarCollapsed.value = true
  }
}

onMounted(() => {
  checkWidth()
  window.addEventListener('resize', checkWidth)
})

onUnmounted(() => {
  window.removeEventListener('resize', checkWidth)
})

function handleSelect(category: string): void {
  setCategory(category)
  if (router.currentRoute.value.path !== '/') {
    router.push('/')
  }
}

function handleOpenSettings(): void {
  router.push('/settings')
}

function handleToggleTheme(): void {
  settingsStore.toggleTheme()
  ipcClient.setSettings({ theme: settingsStore.theme.value })
  applyTheme(settingsStore.theme.value)
}

function toggleCollapse(): void {
  sidebarCollapsed.value = !sidebarCollapsed.value
  // 展开时自动取消固定
  if (!sidebarCollapsed.value) {
    sidebarPinned.value = false
  }
}

function togglePin(): void {
  sidebarPinned.value = !sidebarPinned.value
}

// ─────────── 工具级固定 ───────────
/** 从侧边栏固定面板打开工具时，保持侧边栏展开（便于连续切换） */
let keepSidebarOnNextNavigation = false

function handleOpenTool(toolId: string): void {
  if (!toolId) return
  if (route.name === 'tool' && route.params.id === toolId) return
  keepSidebarOnNextNavigation = true
  router.push(`/tools/${toolId}`)
}

function handleUnpinTool(toolId: string): void {
  void settingsStore.toggleToolPinned(toolId)
}

function handleToggleCurrentPin(): void {
  if (activeToolId.value) void settingsStore.toggleToolPinned(activeToolId.value)
}

// 路由变化：进入工具页面时自动收起侧边栏（除非固定 / 从侧边栏打开）
router.afterEach((to) => {
  if (keepSidebarOnNextNavigation) {
    keepSidebarOnNextNavigation = false
    return
  }
  if (to.name === 'tool' && !sidebarPinned.value) {
    sidebarCollapsed.value = true
  }
})
</script>

<template>
  <div class="flex h-screen w-screen flex-col overflow-hidden" :style="{ backgroundColor: 'var(--bg-base)' }">
    <AppTopBar
      v-if="!isToolPage"
      @open-settings="handleOpenSettings"
      @toggle-theme="handleToggleTheme"
      @minimize="ipcClient.minimize()"
      @maximize="ipcClient.maximize()"
      @close="ipcClient.close()"
    />
    <div class="flex flex-1 overflow-hidden">
      <AppSidebar
        :collapsed="sidebarCollapsed"
        :pinned="sidebarPinned"
        :active-category="activeCategory"
        :is-tool-page="isToolPage"
        :pinned-tool-ids="settingsStore.pinnedTools.value"
        :active-tool-id="activeToolId"
        @select="handleSelect"
        @open-tool="handleOpenTool"
        @unpin-tool="handleUnpinTool"
        @toggle-current-pin="handleToggleCurrentPin"
        @back="handleBack"
        @minimize="ipcClient.minimize()"
        @maximize="ipcClient.maximize()"
        @close="ipcClient.close()"
        @toggle-collapse="toggleCollapse"
        @toggle-pin="togglePin"
      />
      <main class="flex-1 overflow-auto" :style="{ backgroundColor: 'var(--bg-base)' }">
        <router-view />
      </main>
    </div>
    <UpdateDialog />
    <DataDirSetupDialog
      :visible="showDataSetup"
      :default-dir="defaultDataDir"
      @close="closeDataSetup"
      @configured="closeDataSetup"
    />
  </div>
</template>
