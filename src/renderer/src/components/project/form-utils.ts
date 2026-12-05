import {
  PROJECT_KINDS,
  PROJECT_KIND_LABELS,
  PROJECT_STATUSES,
  PROJECT_STATUS_LABELS,
  WORK_STATUSES,
  WORK_STATUS_LABELS,
  PRIORITIES,
  PRIORITY_LABELS,
  CHANGE_TYPES,
  CHANGE_TYPE_LABELS,
  ASSET_CATEGORIES,
  ASSET_CATEGORY_LABELS
} from '../../../../shared/types/project'

/** 表单共用的常量选项与日期转换，避免在多个 .vue 里重复写映射 */

export const KIND_OPTIONS = PROJECT_KINDS.map((v) => ({ value: v, label: PROJECT_KIND_LABELS[v] }))
export const STATUS_OPTIONS = PROJECT_STATUSES.map((v) => ({ value: v, label: PROJECT_STATUS_LABELS[v] }))
export const WORK_STATUS_OPTIONS = WORK_STATUSES.map((v) => ({ value: v, label: WORK_STATUS_LABELS[v] }))
export const PRIORITY_OPTIONS = PRIORITIES.map((v) => ({ value: String(v), label: PRIORITY_LABELS[v] }))
export const CHANGE_TYPE_OPTIONS = CHANGE_TYPES.map((v) => ({ value: v, label: CHANGE_TYPE_LABELS[v] }))
export const ASSET_CATEGORY_OPTIONS = ASSET_CATEGORIES.map((v) => ({
  value: v,
  label: ASSET_CATEGORY_LABELS[v]
}))

/** 毫秒时间戳 → <input type="date"> 的 YYYY-MM-DD（本地时区） */
export function tsToDateInput(ts: number | null): string {
  if (ts === null || ts === undefined) return ''
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** <input type="date"> → 毫秒时间戳（当天 00:00 本地时区） */
export function dateInputToTs(v: string): number | null {
  if (!v) return null
  const [y, m, d] = v.split('-').map(Number)
  if (!y || !m || !d) return null
  const t = new Date(y, m - 1, d).getTime()
  return Number.isNaN(t) ? null : t
}

export function formatDate(ts: number | null): string {
  return tsToDateInput(ts) || '—'
}

export function formatDateTime(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
