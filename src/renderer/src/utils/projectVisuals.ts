import type { CSSProperties } from 'vue'
import { resolveIcon } from './icons'

/** 仅返回当前本地图标集合里真实可渲染的项目图标名。 */
export function projectIconName(icon?: string | null): string {
  return icon && resolveIcon(icon) ? icon : ''
}

/** 项目标识色允许 #RRGGBB；缺失或非法时跟随主题强调色。 */
export function projectAccentColor(color?: string | null): string {
  return color && /^#[0-9a-fA-F]{6}$/.test(color) ? color : 'var(--ds-accent)'
}

/** 项目图标 / 首字徽章：前景取标识色，底色取同色浅底。 */
export function projectIconStyle(color?: string | null): CSSProperties {
  const accent = projectAccentColor(color)
  return {
    color: accent,
    backgroundColor: accent.startsWith('#')
      ? `${accent}1f`
      : 'color-mix(in srgb, var(--ds-accent) 12%, transparent)'
  }
}

export function initialsOfName(name: string | null | undefined): string {
  return (name ?? '').trim().slice(0, 2).toUpperCase() || '项'
}
