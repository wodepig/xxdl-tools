import { onBeforeUnmount, onMounted, watch } from 'vue'
import { useSettingsStore } from '../../stores/settingsStore'

/**
 * 主题加载 / 应用 / 切换。
 *
 * 除了 data-theme（亮/暗/跟随系统），还负责：
 *  - data-surface：中性 / 暖灰 / 冷蓝（CSS 变量在 theme-palettes.css）；
 *  - 自定义强调色：写 --ds-accent 与 --ds-accent-fg（自动对比色）；
 *  - 跟随系统时监听 OS 亮/暗变化。
 *
 * 设置值统一由 settingsStore 单例加载；这里不重复 getSettings()。
 */
export function useAppTheme(): {
  toggleTheme: () => void
  resolvedTheme: () => 'light' | 'dark'
} {
  const settingsStore = useSettingsStore()
  const media = window.matchMedia('(prefers-color-scheme: dark)')

  function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
    const m = /^#([0-9a-f]{6})$/i.exec(hex)
    if (!m) return null
    const n = parseInt(m[1], 16)
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
  }

  /** WCAG 相对亮度：浅色强调色配深色文字，深色强调色配白字 */
  function contrastText(hex: string): string {
    const rgb = hexToRgb(hex)
    if (!rgb) return '#fff'
    const channel = (v: number): number => {
      const s = v / 255
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
    }
    const luminance = 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b)
    return luminance > 0.58 ? '#0b0d12' : '#fff'
  }

  function applyAppearance(): void {
    const root = document.documentElement
    const mode = settingsStore.theme.value
    const effective = mode === 'system' ? (media.matches ? 'dark' : 'light') : mode
    root.setAttribute('data-theme', effective)
    root.setAttribute('data-surface', settingsStore.surfaceTone.value)

    const accent = settingsStore.accentColor.value
    if (accent) {
      root.style.setProperty('--ds-accent', accent)
      root.style.setProperty('--ds-accent-fg', contrastText(accent))
    } else {
      root.style.removeProperty('--ds-accent')
      root.style.removeProperty('--ds-accent-fg')
    }
  }

  function onSystemThemeChange(): void {
    if (settingsStore.theme.value === 'system') applyAppearance()
  }

  onMounted(async () => {
    await settingsStore.loadSettings()
    applyAppearance()
    media.addEventListener('change', onSystemThemeChange)
  })

  onBeforeUnmount(() => {
    media.removeEventListener('change', onSystemThemeChange)
  })

  watch(
    () => [
      settingsStore.theme.value,
      settingsStore.accentColor.value,
      settingsStore.surfaceTone.value
    ],
    () => applyAppearance()
  )

  function toggleTheme(): void {
    void settingsStore.toggleTheme()
  }

  /** 供界面展示当前实际亮暗（system 解析后） */
  function resolvedTheme(): 'light' | 'dark' {
    const mode = settingsStore.theme.value
    if (mode === 'system') return media.matches ? 'dark' : 'light'
    return mode
  }

  return { toggleTheme, resolvedTheme }
}
