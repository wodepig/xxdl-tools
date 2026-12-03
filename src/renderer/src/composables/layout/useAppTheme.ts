import { onMounted, watch } from 'vue'
import { ipcClient } from '../../ipc/client'
import { useSettingsStore } from '../../stores/settingsStore'

/** 主题加载 / 应用 / 切换，从 AppLayout.vue 抽出 */
export function useAppTheme() {
  const settingsStore = useSettingsStore()

  function applyTheme(theme: string): void {
    if (theme === 'system') {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
      document.documentElement.setAttribute('data-theme', prefersDark ? 'dark' : 'light')
    } else {
      document.documentElement.setAttribute('data-theme', theme)
    }
  }

  onMounted(async () => {
    console.log('[AppLayout] onMounted - loading settings')
    try {
      const settings = await ipcClient.getSettings()
      settingsStore.theme.value = settings.theme
      settingsStore.sidebarCollapsed.value = settings.sidebarCollapsed
      settingsStore.sidebarPinned.value = settings.sidebarPinned
    } catch (e) {
      console.error('[AppLayout] Failed to load settings:', e)
    }
    applyTheme(settingsStore.theme.value)
  })

  watch(() => settingsStore.theme.value, (t) => applyTheme(t))

  function toggleTheme(): void {
    settingsStore.toggleTheme()
    void ipcClient.setSettings({ theme: settingsStore.theme.value })
    applyTheme(settingsStore.theme.value)
  }

  return { toggleTheme }
}
