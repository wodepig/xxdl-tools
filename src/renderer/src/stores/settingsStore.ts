import { ref } from 'vue'
import { ipcClient } from '../ipc/client'

function useSettingsStoreInternal() {
  const theme = ref<'dark' | 'light' | 'system'>('dark')
  const sidebarCollapsed = ref(false)
  const sidebarPinned = ref(false)
  /** 已固定的工具 id 列表（按固定顺序排列，新固定的追加到末尾） */
  const pinnedTools = ref<string[]>([])
  const loaded = ref(false)

  let loadPromise: Promise<void> | null = null

  async function loadSettings(): Promise<void> {
    console.log('[settingsStore] loadSettings start, loaded:', loaded.value)
    if (loaded.value) return
    if (loadPromise) return loadPromise
    loadPromise = (async () => {
      try {
        const settings = await ipcClient.getSettings()
        console.log('[settingsStore] Settings loaded from IPC:', settings)
        theme.value = settings.theme
        sidebarCollapsed.value = settings.sidebarCollapsed
        sidebarPinned.value = settings.sidebarPinned ?? false
        pinnedTools.value = Array.isArray(settings.pinnedTools) ? [...settings.pinnedTools] : []
        loaded.value = true
        console.log('[settingsStore] Settings applied, theme:', theme.value)
      } catch (err) {
        console.error('[settingsStore] Failed to load settings:', err)
      }
    })()
    return loadPromise
  }

  async function saveSettings(): Promise<void> {
    if (!loaded.value) {
      await loadSettings()
    }
    try {
      await ipcClient.setSettings({
        theme: theme.value,
        sidebarCollapsed: sidebarCollapsed.value,
        sidebarPinned: sidebarPinned.value,
        pinnedTools: [...pinnedTools.value]
      })
    } catch (err) {
      console.error('[settingsStore] Failed to save settings:', err)
    }
  }

  function isToolPinned(toolId: string): boolean {
    return pinnedTools.value.includes(toolId)
  }

  /** 固定/取消固定单个工具；新固定的追加到末尾，侧边栏面板自然往下增长 */
  async function toggleToolPinned(toolId: string): Promise<void> {
    if (!toolId) return
    const idx = pinnedTools.value.indexOf(toolId)
    if (idx >= 0) pinnedTools.value.splice(idx, 1)
    else pinnedTools.value.push(toolId)
    await saveSettings()
  }

  async function toggleTheme() {
    const next: Record<string, 'dark' | 'light' | 'system'> = {
      dark: 'light',
      light: 'system',
      system: 'dark'
    }
    theme.value = next[theme.value]
    await saveSettings()
  }

  function toggleSidebar() {
    sidebarCollapsed.value = !sidebarCollapsed.value
  }

  function toggleSidebarPin() {
    sidebarPinned.value = !sidebarPinned.value
  }

  async function reset() {
    theme.value = 'dark'
    sidebarCollapsed.value = false
    sidebarPinned.value = false
    pinnedTools.value = []
    await saveSettings()
  }

  return {
    theme,
    sidebarCollapsed,
    sidebarPinned,
    pinnedTools,
    loaded,
    loadSettings,
    toggleTheme,
    toggleSidebar,
    toggleSidebarPin,
    isToolPinned,
    toggleToolPinned,
    reset
  }
}

// 单例模式导出
let instance: ReturnType<typeof useSettingsStoreInternal> | null = null
export function useSettingsStore(): ReturnType<typeof useSettingsStoreInternal> {
  if (!instance) {
    console.log('[settingsStore] Creating singleton instance')
    instance = useSettingsStoreInternal()
    // 首次创建时自动从磁盘加载设置
    instance.loadSettings()
  }
  return instance
}
