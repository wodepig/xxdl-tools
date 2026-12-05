/**
 * 工作台看板 —— 主进程 / 渲染层共用契约。
 *
 * 口径：一次 IPC 拿全量聚合，不在渲染层循环查库；只看「日常」(active) 有效数据，
 * 归档 / 回收站与父级已归档或删除的子记录一律排除，与项目页保持一致。
 * 所有统计都是只读派生，不写表、不建表、不改 SCHEMA_VERSION。
 */
import type { ProjectStatus, WorkStatus, ChangeType } from './project'
import type { RecentTool } from './workbench'
import type { TodoItem, TodoStats } from './todo'

export const DASHBOARD_IPC = {
  GET_OVERVIEW: 'dashboard:get-overview'
} as const

/** 分布项：key 为枚举值，label 为展示文案，count 允许为 0（图表需完整序列） */
export interface DashboardCount {
  key: string
  label: string
  count: number
}

/** 项目进度行：看板点击后可下钻到项目详情 */
export interface DashboardProjectRow {
  id: string
  name: string
  status: ProjectStatus
  color: string | null
  description: string
  taskCount: number
  workItemCount: number
  completedCount: number
  /** 按工作项完成率计算的百分比 0-100 */
  progress: number
  updatedAt: number
}

/** 最近重要变更（跟随工作项，工作项不在 active 视图内则不出现） */
export interface DashboardChangeRow {
  id: string
  title: string
  type: ChangeType
  workItemTitle: string
  projectId: string | null
  projectName: string
  createdAt: number
}

/** 近 14 天活跃度：三项都有真实时间戳，不含推测数据 */
export interface DashboardActivityPoint {
  /** YYYY-MM-DD（本地时区） */
  date: string
  /** MM-DD */
  label: string
  /** 当日新建工作项 */
  workItems: number
  /** 当日新增重要变更 */
  changes: number
  /** 当日工具目录历史记录数，作为工具侧操作活跃度 */
  toolOps: number
}

export interface DashboardToolRank {
  toolId: string
  name: string
  icon: string
  accentColor: string
  openCount: number
  lastOpenedAt: number | null
  enabled: boolean
}

export interface DashboardProjectStats {
  active: number
  archived: number
  trashed: number
  /** 完整 4 状态序列，含 0 值 */
  byStatus: DashboardCount[]
  /** active 任务（含未绑定项目） */
  taskTotal: number
  /** active 工作项（含未绑定项目） */
  workItemTotal: number
  /** 完整 4 状态序列，按工作项 status 聚合 */
  byWorkStatus: DashboardCount[]
  /** 已完成 / 全部工作项，0-100 整数 */
  completionRate: number
  assetTotal: number
  changeTotal: number
  unboundTaskCount: number
  unboundWorkItemCount: number
  /** 完整 5 类序列 */
  changeByType: DashboardCount[]
  /** 按 updatedAt 倒序，最多 5 条 */
  recentProjects: DashboardProjectRow[]
  /** 按 createdAt 倒序，最多 5 条 */
  recentChanges: DashboardChangeRow[]
}

export interface DashboardToolStats {
  total: number
  enabled: number
  disabled: number
  categoryCount: number
  totalOpenCount: number
  dirHistoryCount: number
  /** 按有效分类统计工具数量，label 来自 menu_categories 表 */
  byCategory: DashboardCount[]
  /** 累计打开次数 Top N（只取已启用工具） */
  topTools: DashboardToolRank[]
  recentTools: RecentTool[]
  lastOpened: RecentTool | null
}

export interface DashboardOverview {
  generatedAt: number
  projects: DashboardProjectStats
  tools: DashboardToolStats
  /** 独立 todo_item 表的只读派生统计 */
  todos: TodoStats
  /** 首页「今日待办」卡片：未完成优先，最多 8 条 */
  recentTodos: TodoItem[]
  /** 固定 14 天，从最早到今天 */
  activity: DashboardActivityPoint[]
}

/** 供渲染层做图表配色的语义槽位，避免组件里硬编码主题色 */
export const DASHBOARD_SERIES = [
  '--db-series-1',
  '--db-series-2',
  '--db-series-3',
  '--db-series-4',
  '--db-series-5',
  '--db-series-6'
] as const

/** 项目状态 → 语义色 class（定义在 dashboard.css，dark/light 双主题） */
export const DASHBOARD_PROJECT_TONE: Record<ProjectStatus, string> = {
  planning: 'db-tone-info',
  active: 'db-tone-success',
  completed: 'db-tone-accent',
  paused: 'db-tone-warning'
}

/** 工作项状态 → 语义色 class */
export const DASHBOARD_WORK_TONE: Record<WorkStatus, string> = {
  pending: 'db-tone-neutral',
  in_progress: 'db-tone-info',
  completed: 'db-tone-success',
  cancelled: 'db-tone-danger'
}
