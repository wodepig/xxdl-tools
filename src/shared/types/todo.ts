/**
 * 工作台「待办」正式契约。
 *
 * 独立新表 todo_item，不复用 project_task / project_prompt：
 * 项目里的工作项是「手写主提示词的载体」，待办只是轻量勾选清单。
 * 数据落 workbench.db，todo:* 一共 7 个 IPC channel，全部只读 / 白名单写入。
 */

export const TODO_IPC = {
  LIST: 'todo:list',
  CREATE: 'todo:create',
  UPDATE: 'todo:update',
  TOGGLE: 'todo:toggle',
  DELETE: 'todo:delete',
  RESTORE: 'todo:restore',
  PURGE: 'todo:purge'
} as const

export const TODO_STATUSES = ['pending', 'done'] as const
export type TodoStatus = (typeof TODO_STATUSES)[number]

export const TODO_PRIORITIES = ['high', 'mid', 'low'] as const
export type TodoPriority = (typeof TODO_PRIORITIES)[number]

export const TODO_VIEWS = ['active', 'trash'] as const
export type TodoView = (typeof TODO_VIEWS)[number]

export const TODO_STATUS_LABELS: Record<TodoStatus, string> = {
  pending: '待办',
  done: '已完成'
}

export const TODO_PRIORITY_LABELS: Record<TodoPriority, string> = {
  high: '高优先级',
  mid: '中优先级',
  low: '低优先级'
}

/** 一条待办；projectName 为仓储 JOIN 派生，不入库 */
export interface TodoItem {
  id: string
  title: string
  note: string
  status: TodoStatus
  priority: TodoPriority
  /** 截止时间戳（本地时间）；null 表示待定 */
  dueAt: number | null
  /** false = 仅日期（dueAt 为当天 00:00）；true = 精确到分钟 */
  dueHasTime: boolean
  projectId: string | null
  projectName: string | null
  sortOrder: number
  isDeleted: boolean
  createdAt: number
  updatedAt: number
  completedAt: number | null
}

export interface TodoDraft {
  title: string
  note?: string
  status?: TodoStatus
  priority?: TodoPriority
  dueAt?: number | null
  dueHasTime?: boolean
  projectId?: string | null
  sortOrder?: number
}

export interface TodoPatch {
  title?: string
  note?: string
  status?: TodoStatus
  priority?: TodoPriority
  dueAt?: number | null
  dueHasTime?: boolean
  projectId?: string | null
  sortOrder?: number
}

export interface TodoMutationResult<T> {
  ok: boolean
  data?: T
  error?: string
}

export interface TodoOperationResult {
  ok: boolean
  error?: string
}

export interface TodoListParams {
  view?: TodoView
  status?: TodoStatus
}

/** 看板首页用的只读派生统计 */
export interface TodoStats {
  total: number
  pending: number
  done: number
  highPriority: number
  dueToday: number
  overdue: number
  completedThisWeek: number
}
