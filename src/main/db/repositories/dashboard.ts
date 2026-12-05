import { getDb } from '../connection'
import { listWorkbenchTools } from './toolRegistry'
import { getTodoStats, recentTodos } from './todo'
import {
  PROJECT_STATUSES,
  PROJECT_STATUS_LABELS,
  WORK_STATUSES,
  WORK_STATUS_LABELS,
  CHANGE_TYPES,
  CHANGE_TYPE_LABELS
} from '../../../shared/types/project'
import type { ProjectStatus, ChangeType } from '../../../shared/types/project'
import type { RecentTool } from '../../../shared/types/workbench'
import type {
  DashboardActivityPoint,
  DashboardChangeRow,
  DashboardCount,
  DashboardOverview,
  DashboardProjectRow,
  DashboardToolRank
} from '../../../shared/types/dashboard'

/**
 * 工作台看板聚合仓储（只读）。
 *
 * 约定：
 *  - 与项目页「日常」视图同口径：子表自身未归档/未删除，且上级项目未归档/未删除；
 *    project_id IS NULL 的独立任务 / 工作项 / 公共资料也算在内。
 *  - 数据规模是个人工作台级别，取回 active 行后在内存里做分组，SQL 保持直白可核对。
 *  - 活跃趋势按本地日期分桶，不用 SQLite date()（那是 UTC，会错一天）。
 *  - 不写任何表、不改 SCHEMA_VERSION、不建索引。
 */

const ACTIVITY_DAYS = 14

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function dayKey(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** 子表「日常有效」条件：alias 只来自本文件常量，不接受外部字符串 */
function childActive(alias: string): string {
  return `(${alias}.is_deleted = 0 AND ${alias}.is_archived = 0
    AND NOT EXISTS (SELECT 1 FROM project p WHERE p.id = ${alias}.project_id
      AND (p.is_deleted = 1 OR p.is_archived = 1)))`
}

type ProjectRow = {
  id: string
  name: string
  status: string
  color: string | null
  description: string
  updated_at: number
  is_archived: number
  is_deleted: number
}

type TaskRow = {
  id: string
  project_id: string | null
  status: string
  created_at: number
}

type WorkItemRow = TaskRow & { title: string }

type ChangeRow = {
  id: string
  work_item_id: string
  title: string
  type: string
  created_at: number
}

type CategoryRow = { code: string; label: string }

type DirRow = { used_at: number }

interface ActivityBucket {
  workItems: number
  changes: number
  toolOps: number
}

function buildActivity(
  workItems: WorkItemRow[],
  changes: ChangeRow[],
  dirRows: DirRow[],
  now: number
): DashboardActivityPoint[] {
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)
  const firstTs = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() - (ACTIVITY_DAYS - 1)
  ).getTime()

  const buckets = new Map<string, ActivityBucket>()
  const days: { date: string; label: string }[] = []
  for (let i = ACTIVITY_DAYS - 1; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i)
    const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    days.push({ date, label: date.slice(5) })
    buckets.set(date, { workItems: 0, changes: 0, toolOps: 0 })
  }

  function inc(ts: number, field: keyof ActivityBucket): void {
    const bucket = buckets.get(dayKey(ts))
    if (bucket) bucket[field]++
  }

  for (const row of workItems) if (row.created_at >= firstTs) inc(row.created_at, 'workItems')
  for (const row of changes) if (row.created_at >= firstTs) inc(row.created_at, 'changes')
  for (const row of dirRows) if (row.used_at >= firstTs) inc(row.used_at, 'toolOps')

  return days.map((d) => {
    const b = buckets.get(d.date) ?? { workItems: 0, changes: 0, toolOps: 0 }
    return { date: d.date, label: d.label, ...b }
  })
}

/** 看板首页唯一数据入口：一次调用返回全部 KPI / 分布 / 趋势 / 排行 */
export function getDashboardOverview(): DashboardOverview {
  const db = getDb()
  const now = Date.now()

  // ——— 项目侧：active 视图全量取回后内存分组 ———

  const projectRows = db
    .prepare(
      'SELECT id, name, status, color, description, updated_at, is_archived, is_deleted FROM project'
    )
    .all() as unknown as ProjectRow[]
  const activeProjects = projectRows.filter((p) => p.is_deleted === 0 && p.is_archived === 0)
  const projectNameById = new Map(projectRows.map((p) => [p.id, p.name]))

  const tasks = db
    .prepare(
      `SELECT t.id, t.project_id, t.status, t.created_at FROM project_task t WHERE ${childActive('t')}`
    )
    .all() as unknown as TaskRow[]
  const workItems = db
    .prepare(
      `SELECT w.id, w.project_id, w.status, w.title, w.created_at
       FROM project_work_item w WHERE ${childActive('w')}`
    )
    .all() as unknown as WorkItemRow[]
  const assets = db
    .prepare(`SELECT a.id FROM project_asset a WHERE ${childActive('a')}`)
    .all() as unknown as { id: string }[]
  const changes = db
    .prepare(
      `SELECT c.id, c.work_item_id, c.title, c.type, c.created_at
       FROM project_change c
       JOIN project_work_item w ON w.id = c.work_item_id
       WHERE ${childActive('w')}`
    )
    .all() as unknown as ChangeRow[]

  const byStatus: DashboardCount[] = PROJECT_STATUSES.map((key) => ({
    key,
    label: PROJECT_STATUS_LABELS[key],
    count: activeProjects.filter((p) => p.status === key).length
  }))
  const byWorkStatus: DashboardCount[] = WORK_STATUSES.map((key) => ({
    key,
    label: WORK_STATUS_LABELS[key],
    count: workItems.filter((w) => w.status === key).length
  }))
  const changeByType: DashboardCount[] = CHANGE_TYPES.map((key) => ({
    key,
    label: CHANGE_TYPE_LABELS[key],
    count: changes.filter((c) => c.type === key).length
  }))

  const completedWorkItems = workItems.filter((w) => w.status === 'completed').length
  const completionRate = workItems.length
    ? Math.round((completedWorkItems / workItems.length) * 100)
    : 0

  const recentProjects: DashboardProjectRow[] = activeProjects
    .slice()
    .sort((a, b) => b.updated_at - a.updated_at)
    .slice(0, 5)
    .map((p) => {
      const items = workItems.filter((w) => w.project_id === p.id)
      const completed = items.filter((w) => w.status === 'completed').length
      return {
        id: p.id,
        name: p.name,
        status: p.status as ProjectStatus,
        color: p.color,
        description: p.description,
        taskCount: tasks.filter((t) => t.project_id === p.id).length,
        workItemCount: items.length,
        completedCount: completed,
        progress: items.length ? Math.round((completed / items.length) * 100) : 0,
        updatedAt: p.updated_at
      }
    })

  const workItemTitleById = new Map(workItems.map((w) => [w.id, w.title]))
  const projectIdByWorkItem = new Map(workItems.map((w) => [w.id, w.project_id]))
  const recentChanges: DashboardChangeRow[] = changes
    .slice()
    .sort((a, b) => b.created_at - a.created_at)
    .slice(0, 5)
    .map((c) => {
      const projectId = projectIdByWorkItem.get(c.work_item_id) ?? null
      return {
        id: c.id,
        title: c.title,
        type: c.type as ChangeType,
        workItemTitle: workItemTitleById.get(c.work_item_id) ?? '已移除的工作项',
        projectId,
        projectName: projectId ? (projectNameById.get(projectId) ?? '未绑定项目') : '未绑定项目',
        createdAt: c.created_at
      }
    })

  // ——— 工具侧：复用注册表视图，不重复实现 JOIN ———

  const tools = listWorkbenchTools()
  const categoryRows = db
    .prepare('SELECT code, label FROM menu_categories ORDER BY sort_order, code')
    .all() as unknown as CategoryRow[]
  const categoryLabel = new Map(categoryRows.map((c) => [c.code, c.label]))

  const categoryCounts = new Map<string, number>()
  for (const t of tools) {
    categoryCounts.set(t.effectiveCategory, (categoryCounts.get(t.effectiveCategory) ?? 0) + 1)
  }
  const byCategory: DashboardCount[] = Array.from(categoryCounts.entries())
    .map(([key, count]) => ({ key, label: categoryLabel.get(key) ?? key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))

  const topTools: DashboardToolRank[] = tools
    .filter((t) => t.enabled)
    .slice()
    .sort((a, b) => b.openCount - a.openCount || a.toolId.localeCompare(b.toolId))
    .slice(0, 6)
    .map((t) => ({
      toolId: t.toolId,
      name: t.name,
      icon: t.icon,
      accentColor: t.accentColor,
      openCount: t.openCount,
      lastOpenedAt: t.lastOpenedAt,
      enabled: t.enabled
    }))

  const recentTools: RecentTool[] = tools
    .filter((t) => typeof t.lastOpenedAt === 'number')
    .slice()
    .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))
    .slice(0, 5)
    .map((t) => ({
      toolId: t.toolId,
      name: t.name,
      icon: t.icon,
      accentColor: t.accentColor,
      lastOpenedAt: t.lastOpenedAt ?? 0,
      openCount: t.openCount
    }))

  const dirHistoryCount = Number(
    (
      db.prepare('SELECT COUNT(*) AS total FROM tool_dir_history').get() as unknown as
        | { total: number }
        | undefined
    )?.total ?? 0
  )

  // ——— 近 14 天活跃趋势 ———

  const dirRows = db
    .prepare('SELECT used_at FROM tool_dir_history WHERE used_at >= ?')
    .all(
      new Date(
        new Date(now).getFullYear(),
        new Date(now).getMonth(),
        new Date(now).getDate() - (ACTIVITY_DAYS - 1)
      ).getTime()
    ) as unknown as DirRow[]
  const activity = buildActivity(workItems, changes, dirRows, now)

  return {
    generatedAt: now,
    projects: {
      active: activeProjects.length,
      archived: projectRows.filter((p) => p.is_deleted === 0 && p.is_archived === 1).length,
      trashed: projectRows.filter((p) => p.is_deleted === 1).length,
      byStatus,
      taskTotal: tasks.length,
      workItemTotal: workItems.length,
      byWorkStatus,
      completionRate,
      assetTotal: assets.length,
      changeTotal: changes.length,
      unboundTaskCount: tasks.filter((t) => t.project_id === null).length,
      unboundWorkItemCount: workItems.filter((w) => w.project_id === null).length,
      changeByType,
      recentProjects,
      recentChanges
    },
    tools: {
      total: tools.length,
      enabled: tools.filter((t) => t.enabled).length,
      disabled: tools.filter((t) => !t.enabled).length,
      categoryCount: categoryCounts.size,
      totalOpenCount: tools.reduce((sum, t) => sum + t.openCount, 0),
      dirHistoryCount,
      byCategory,
      topTools,
      recentTools,
      lastOpened: recentTools[0] ?? null
    },
    todos: getTodoStats(),
    recentTodos: recentTodos(8),
    activity
  }
}
