import {
  PROJECT_KINDS,
  PROJECT_KIND_LABELS,
  PROJECT_STATUSES,
  PROJECT_STATUS_LABELS,
  WORK_STATUSES,
  WORK_STATUS_LABELS,
  PRIORITIES,
  PRIORITY_LABELS,
  TASK_KINDS,
  TASK_KIND_LABELS,
  TASK_KIND_ICONS,
  CHANGE_TYPES,
  CHANGE_TYPE_LABELS,
  ASSET_CATEGORIES,
  ASSET_CATEGORY_LABELS
} from '../../../../shared/types/project'
import type { ProjectAsset, ProjectStatus, WorkStatus, Priority, TaskKind } from '../../../../shared/types/project'

/** 表单共用的常量选项与日期转换，避免在多个 .vue 里重复写映射 */

export const KIND_OPTIONS = PROJECT_KINDS.map((v) => ({ value: v, label: PROJECT_KIND_LABELS[v] }))
export const STATUS_OPTIONS = PROJECT_STATUSES.map((v) => ({ value: v, label: PROJECT_STATUS_LABELS[v] }))
export const WORK_STATUS_OPTIONS = WORK_STATUSES.map((v) => ({ value: v, label: WORK_STATUS_LABELS[v] }))
export const PRIORITY_OPTIONS = PRIORITIES.map((v) => ({ value: String(v), label: PRIORITY_LABELS[v] }))
/** 表单里 priority 是 number，而 PRIORITY_OPTIONS 的 value 是 string；给自研下拉用这一份 */
export const PRIORITY_SELECT_OPTIONS = PRIORITIES.map((v) => ({ value: v as number, label: PRIORITY_LABELS[v] }))
/** 任务类型点选：图标 + 文案 */
export const TASK_KIND_OPTIONS = TASK_KINDS.map((v) => ({
  value: v,
  label: TASK_KIND_LABELS[v],
  icon: TASK_KIND_ICONS[v]
}))
/** 优先级点选：色点 + 文案 */
export const PRIORITY_CHIP_OPTIONS = PRIORITIES.map((v) => ({
  value: v as number,
  label: PRIORITY_LABELS[v],
  color:
    v === 3 ? 'var(--ds-rose)' : v === 2 ? 'var(--ds-amber)' : v === 1 ? 'var(--ds-sky)' : 'var(--ds-text-3)'
}))
export const CHANGE_TYPE_OPTIONS = CHANGE_TYPES.map((v) => ({ value: v, label: CHANGE_TYPE_LABELS[v] }))
export const ASSET_CATEGORY_OPTIONS = ASSET_CATEGORIES.map((v) => ({
  value: v,
  label: ASSET_CATEGORY_LABELS[v]
}))

/**
 * 从实体 id 派生 6 位短码（取随机尾段），用于跨项目口头指代。
 * 例：tsk-mxbhggvz-ujsc89i → UJSC89
 */
export function shortId(id: string): string {
  const tail = id.split('-').pop() ?? ''
  return tail.slice(-6).toUpperCase()
}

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

/** 语义色映射：状态 / 优先级 → pf-tone-* 类名，双编码（色点 + 文字） */
export function projectStatusTone(s: ProjectStatus): string {
  switch (s) {
    case 'active':
      return 'pf-tone-info'
    case 'completed':
      return 'pf-tone-success'
    case 'paused':
      return 'pf-tone-warning'
    default:
      return 'pf-tone-neutral'
  }
}

export function workStatusTone(s: WorkStatus): string {
  switch (s) {
    case 'in_progress':
      return 'pf-tone-info'
    case 'completed':
      return 'pf-tone-success'
    case 'cancelled':
      return 'pf-tone-muted'
    default:
      return 'pf-tone-neutral'
  }
}

export function priorityTone(p: Priority): string {
  switch (p) {
    case 3:
      return 'pf-tone-danger'
    case 2:
      return 'pf-tone-warning'
    case 1:
      return 'pf-tone-neutral'
    default:
      return 'pf-tone-muted'
  }
}

/** 任务类型 → 语义色类名（与状态/优先级同一套 pf-tone-*） */
export function taskKindTone(k: TaskKind): string {
  switch (k) {
    case 'bug':
      return 'pf-tone-danger'
    case 'feature':
      return 'pf-tone-info'
    case 'improvement':
      return 'pf-tone-warning'
    case 'tech':
      return 'pf-tone-muted'
    default:
      return 'pf-tone-neutral'
  }
}

/** @ 选中条目后插入的文本：资料正文（正文为空时退回名称） */
export function assetMentionText(a: Pick<ProjectAsset, 'label' | 'content'>): string {
  const body = a.content.trim()
  return body || a.label
}

/**
 * 资料库搜索评分。返回 0 表示未命中；所有关键词都必须命中任意字段。
 * 名称权重最高，其次是正文 / 备注 / 分类，空关键词返回 1（展示全部）。
 */
export function scoreProjectAsset(a: ProjectAsset, query: string): number {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!terms.length) return 1
  const label = a.label.toLowerCase()
  const content = a.content.toLowerCase()
  const note = a.note.toLowerCase()
  const category = ASSET_CATEGORY_LABELS[a.category].toLowerCase()
  let total = 0
  for (const term of terms) {
    let best = 0
    if (label === term) best = 100
    else if (label.startsWith(term)) best = 85
    else if (label.includes(term)) best = 70
    if (content.includes(term)) best = Math.max(best, 50)
    if (note.includes(term)) best = Math.max(best, 25)
    if (category.includes(term)) best = Math.max(best, 15)
    if (!best) return 0
    total += best
  }
  return total
}
