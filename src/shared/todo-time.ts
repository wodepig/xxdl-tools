/**
 * 待办时间语义（2026-12-09）。
 *
 * 单一真源：主进程提醒、待办列表/看板、首页看板都调用这里，避免
 * “页面显示今天、提醒按昨天算”这类口径分叉。
 *
 * due_at 是本地时间戳：
 *  - due_has_time = 0：仅日期，due_at 落在当天 00:00；当天全天有效，次日 00:00 起算逾期；
 *  - due_has_time = 1：精确到分钟，过了 due_at 即逾期。
 *
 * 本周边界按自然周（周一 00:00 ~ 下周周一 00:00）。
 */
import type { TodoStatus } from './types/todo'

export const DAY_MS = 86_400_000

export const TODO_BUCKET_ORDER = [
  'overdue',
  'today',
  'week',
  'later',
  'undated',
  'done'
] as const
export type TodoBucket = (typeof TODO_BUCKET_ORDER)[number]

export const TODO_BUCKET_LABELS: Record<TodoBucket, string> = {
  overdue: '已逾期',
  today: '今天',
  week: '本周',
  later: '以后',
  undated: '待定',
  done: '已完成'
}

export interface TodoTimeFields {
  dueAt: number | null
  dueHasTime: boolean
  status: TodoStatus
}

export function startOfLocalDay(ts = Date.now()): number {
  const d = new Date(ts)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** 本周一 00:00（本地） */
export function startOfLocalWeek(ts = Date.now()): number {
  const d = new Date(ts)
  const offset = (d.getDay() + 6) % 7
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - offset).getTime()
}

/** 下周一 00:00（本地），即本周的右开边界 */
export function endOfLocalWeek(ts = Date.now()): number {
  const d = new Date(startOfLocalWeek(ts))
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7).getTime()
}

/** 仅日期没有时间：次日 00:00 才算逾期；有时间：过点即逾期 */
export function isTodoOverdue(t: TodoTimeFields, now = Date.now()): boolean {
  if (t.status === 'done' || t.dueAt === null) return false
  return t.dueHasTime ? t.dueAt < now : t.dueAt < startOfLocalDay(now)
}

/** 截止时间参与排序的 key：仅日期按当天 23:59:59 算，空值最后 */
export function todoDueSortKey(t: TodoTimeFields): number {
  if (t.dueAt === null) return Number.MAX_SAFE_INTEGER
  return t.dueHasTime ? t.dueAt : t.dueAt + DAY_MS - 1
}

/** 看板/列表分组 */
export function todoBucketOf(t: TodoTimeFields, now = Date.now()): TodoBucket {
  if (t.status === 'done') return 'done'
  if (t.dueAt === null) return 'undated'
  if (isTodoOverdue(t, now)) return 'overdue'
  const dayStart = startOfLocalDay(now)
  if (t.dueAt < dayStart + DAY_MS) return 'today'
  if (t.dueAt < endOfLocalWeek(now)) return 'week'
  return 'later'
}

/** 看板拖拽/列头新建：某列对应的截止日期（00:00；调用方再叠加时分） */
export function dueDateForBucket(bucket: TodoBucket, now = Date.now()): number | null {
  if (bucket === 'today') return startOfLocalDay(now)
  if (bucket === 'week') {
    const monday = new Date(startOfLocalWeek(now))
    return new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6).getTime()
  }
  if (bucket === 'later') return endOfLocalWeek(now)
  return null
}

/** 有时间的精确到点；仅日期固定当天 09:00 */
export function todoReminderAt(dueAt: number, dueHasTime: boolean): number {
  if (dueHasTime) return dueAt
  const d = new Date(dueAt)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9, 0, 0, 0).getTime()
}

export interface TodoDueParts {
  /** YYYY-MM-DD；空串表示未设置 */
  date: string
  /** HH:mm；空串表示仅日期 */
  time: string
}

function dateInputOf(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

/** 表单回填：仅日期时 time 为空 */
export function todoDueToParts(dueAt: number | null, dueHasTime: boolean): TodoDueParts {
  if (dueAt === null) return { date: '', time: '' }
  const d = new Date(dueAt)
  return {
    date: dateInputOf(dueAt),
    time: dueHasTime ? `${pad2(d.getHours())}:${pad2(d.getMinutes())}` : ''
  }
}

/** 表单提交：有时间但没日期时自动补今天；日期无效返回 null */
export function todoDueFromParts(
  date: string,
  time: string,
  now = Date.now()
): { dueAt: number | null; dueHasTime: boolean } {
  const dateStr = date.trim() || (time.trim() ? dateInputOf(now) : '')
  if (!dateStr) return { dueAt: null, dueHasTime: false }
  const [y, m, d] = dateStr.split('-').map(Number)
  if (!y || !m || !d) return { dueAt: null, dueHasTime: false }
  let hh = 0
  let mm = 0
  if (time.trim()) {
    const parts = time.trim().split(':').map(Number)
    hh = parts[0] ?? 0
    mm = parts[1] ?? 0
  }
  return {
    dueAt: new Date(y, m - 1, d, hh, mm, 0, 0).getTime(),
    dueHasTime: !!time.trim()
  }
}

function pad2(v: number): string {
  return String(v).padStart(2, '0')
}

function clockOf(ts: number): string {
  const d = new Date(ts)
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

/** 列表/看板短标签：今天 18:00 / 明天 / 12/15 09:30 / 待定 */
export function formatTodoDue(t: TodoTimeFields, now = Date.now()): string {
  if (t.dueAt === null) return '待定'
  const due = new Date(t.dueAt)
  const nowD = new Date(now)
  const diffDays = Math.round(
    (startOfLocalDay(t.dueAt) - startOfLocalDay(now)) / DAY_MS
  )
  let date: string
  if (due.getFullYear() !== nowD.getFullYear()) {
    date = `${due.getFullYear()}/${due.getMonth() + 1}/${due.getDate()}`
  } else if (diffDays === -1) date = '昨天'
  else if (diffDays === 0) date = '今天'
  else if (diffDays === 1) date = '明天'
  else date = `${due.getMonth() + 1}/${due.getDate()}`
  return t.dueHasTime ? `${date} ${clockOf(t.dueAt)}` : date
}

/** 完整时间，用于 title / 转任务提示 */
export function formatTodoDueFull(t: TodoTimeFields): string {
  if (t.dueAt === null) return '待定'
  const d = new Date(t.dueAt)
  const date = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
  return t.dueHasTime ? `${date} ${clockOf(t.dueAt)}` : date
}
