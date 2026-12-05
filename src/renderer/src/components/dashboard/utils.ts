/** 看板组件共用的展示类型与小工具（普通 ts 文件，避免在 <script setup> 里 export interface） */

export interface DonutSegment {
  key: string
  label: string
  value: number
  /** CSS 变量字符串，如 var(--db-series-1) */
  color: string
}

export interface RankItem {
  key: string
  label: string
  value: number
  color?: string
  icon?: string
  /** 工具自身的强调色（数据值，十六进制），不是主题变量 */
  accentColor?: string
  suffix?: string
  disabled?: boolean
}

export interface QuickLink {
  /** 目标路由 */
  key: string
  label: string
  description: string
  icon: string
  tone: 'info' | 'success' | 'warning' | 'danger' | 'neutral' | 'accent'
  count?: number
}

export function clampPercent(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)))
}

export function formatTime(ts: number): string {
  const d = new Date(ts)
  const pad = (v: number): string => String(v).padStart(2, '0')
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function formatRelative(ts: number, now = Date.now()): string {
  const diff = now - ts
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)} 天前`
  return formatTime(ts)
}
