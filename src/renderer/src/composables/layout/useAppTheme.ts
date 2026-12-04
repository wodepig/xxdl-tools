import { onMounted, watch } from 'vue'
import { useSettingsStore } from '../../stores/settingsStore'

/**
 * 主题加载 / 应用 / 切换，从 AppLayout.vue 抽出。
 * 设置（含菜单布局）统一由 settingsStore 单例初始化加载，
 * 这里只负责把主题应用到 DOM，不再重复 getSettings() 覆盖其它字段。
 */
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

  onMounted(() => {
    // 主题值由 settingsStore.loadSettings() 单例初始化时灌入；这里只等它就绪后应用
    void settingsStore.loadSettings().then(() => applyTheme(settingsStore.theme.value))
  })

  watch(() => settingsStore.theme.value, (t) => applyTheme(t))

  function toggleTheme(): void {
    // settingsStore.toggleTheme() 内部已统一 saveSettings()（含主题），不再重复写 IPC
    void settingsStore.toggleTheme()
    applyTheme(settingsStore.theme.value)
  }

  return { toggleTheme }
}
