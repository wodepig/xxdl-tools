/**
 * 工作台「待办」仓储（todo_item 单表）。
 *
 * 约定与 project 仓储一致：
 *  - 值参数全部绑定；列名只来自代码常量，不接受客户端字符串。
 *  - camelCase ↔ snake_case 转换集中在本文件。
 *  - 软删除：is_deleted / deleted_at 打标记；purge 只对已删除行放行。
 *  - projectName 通过 LEFT JOIN project 派生，只用于展示，不入库、不建外键。
 */
import type { SQLInputValue } from 'node:sqlite'
import { getDb } from '../connection'
import { mlog } from '../../utils/logger'
import type {
  TodoItem,
  TodoDraft,
  TodoPatch,
  TodoView,
  TodoStatus,
  TodoPriority,
  TodoStats
} from '../../../shared/types/todo'

type TodoRow = {
  id: string
  title: string
  note: string
  status: string
  priority: string
  due_at: number | null
  project_id: string | null
  project_name: string | null
  sort_order: number
  is_deleted: number
  deleted_at: number | null
  created_at: number
  updated_at: number
  completed_at: number | null
}

const SELECT_SQL = `
  SELECT t.*, p.name AS project_name
  FROM todo_item t
  LEFT JOIN project p ON p.id = t.project_id
`

function now(): number {
  return Date.now()
}

function newTodoId(): string {
  return `todo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`
}

function toTodo(row: TodoRow): TodoItem {
  return {
    id: row.id,
    title: row.title,
    note: row.note ?? '',
    status: row.status as TodoStatus,
    priority: row.priority as TodoPriority,
    dueAt: row.due_at ?? null,
    projectId: row.project_id ?? null,
    projectName: row.project_name ?? null,
    sortOrder: row.sort_order,
    isDeleted: !!row.is_deleted,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at ?? null
  }
}

/** 主进程生成 id，不接受客户端指定 */
export function createTodo(draft: TodoDraft): TodoItem {
  const t = now()
  const id = newTodoId()
  const status = draft.status ?? 'pending'
  getDb()
    .prepare(
      `INSERT INTO todo_item
       (id, title, note, status, priority, due_at, project_id, sort_order,
        is_deleted, deleted_at, created_at, updated_at, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?, ?)`
    )
    .run(
      id,
      draft.title,
      draft.note ?? '',
      status,
      draft.priority ?? 'mid',
      draft.dueAt ?? null,
      draft.projectId ?? null,
      draft.sortOrder ?? 0,
      t,
      t,
      status === 'done' ? t : null
    )
  mlog('todo', `新建待办 ${id} · ${draft.title}`)
  return getTodo(id)!
}

export function getTodo(id: string): TodoItem | null {
  const row = getDb()
    .prepare(`${SELECT_SQL} WHERE t.id = ?`)
    .get(id) as unknown as TodoRow | undefined
  return row ? toTodo(row) : null
}

export function listTodos(view: TodoView = 'active', status?: TodoStatus): TodoItem[] {
  const where = [`t.is_deleted = ${view === 'trash' ? 1 : 0}`]
  const args: SQLInputValue[] = []
  if (status) {
    where.push('t.status = ?')
    args.push(status)
  }
  const rows = getDb()
    .prepare(
      `${SELECT_SQL} WHERE ${where.join(' AND ')}
       ORDER BY CASE WHEN t.status = 'pending' THEN 0 ELSE 1 END,
                CASE WHEN t.due_at IS NULL THEN 1 ELSE 0 END,
                t.due_at ASC,
                CASE t.priority WHEN 'high' THEN 0 WHEN 'mid' THEN 1 ELSE 2 END,
                t.sort_order ASC,
                t.created_at DESC`
    )
    .all(...args) as unknown as TodoRow[]
  return rows.map(toTodo)
}

/** 逐字段白名单 patch；返回更新后的完整对象，未找到时返回 null */
export function updateTodo(id: string, patch: TodoPatch): TodoItem | null {
  const sets: string[] = []
  const args: SQLInputValue[] = []
  const put = (column: string, value: SQLInputValue): void => {
    sets.push(`${column} = ?`)
    args.push(value)
  }
  if (patch.title !== undefined) put('title', patch.title)
  if (patch.note !== undefined) put('note', patch.note)
  if (patch.status !== undefined) {
    put('status', patch.status)
    put('completed_at', patch.status === 'done' ? now() : null)
  }
  if (patch.priority !== undefined) put('priority', patch.priority)
  if (patch.dueAt !== undefined) put('due_at', patch.dueAt)
  if (patch.projectId !== undefined) put('project_id', patch.projectId)
  if (patch.sortOrder !== undefined) put('sort_order', patch.sortOrder)
  if (!sets.length) return getTodo(id)
  const t = now()
  sets.push('updated_at = ?')
  args.push(t, id)
  const res = getDb()
    .prepare(`UPDATE todo_item SET ${sets.join(', ')} WHERE id = ? AND is_deleted = 0`)
    .run(...args)
  if (!res.changes) return null
  return getTodo(id)
}

/** 勾选 / 取消勾选 */
export function toggleTodo(id: string, done: boolean): TodoItem | null {
  return updateTodo(id, { status: done ? 'done' : 'pending' })
}

export function setTodoDeleted(id: string, deleted: boolean): boolean {
  const t = now()
  const res = getDb()
    .prepare(
      `UPDATE todo_item
       SET is_deleted = ?, deleted_at = ?, updated_at = ?
       WHERE id = ? AND is_deleted = ${deleted ? 0 : 1}`
    )
    .run(deleted ? 1 : 0, deleted ? t : null, t, id)
  return !!res.changes
}

/** 彻底删除：只允许回收站内的行 */
export function purgeTodo(id: string): boolean {
  const res = getDb().prepare('DELETE FROM todo_item WHERE id = ? AND is_deleted = 1').run(id)
  return !!res.changes
}

/** 首页看板统计：按本地日期计算「今天到期」「本周完成」，不用 SQLite date()（UTC 会差一天） */
export function getTodoStats(): TodoStats {
  const rows = listTodos('active')
  const d = new Date()
  const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const dayEnd = dayStart + 86400000
  const weekStart = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)).getTime()
  return {
    total: rows.length,
    pending: rows.filter((t) => t.status === 'pending').length,
    done: rows.filter((t) => t.status === 'done').length,
    highPriority: rows.filter((t) => t.status === 'pending' && t.priority === 'high').length,
    dueToday: rows.filter(
      (t) => t.status === 'pending' && t.dueAt !== null && t.dueAt >= dayStart && t.dueAt < dayEnd
    ).length,
    completedThisWeek: rows.filter(
      (t) => t.status === 'done' && t.completedAt !== null && t.completedAt >= weekStart
    ).length
  }
}

/** 首页「今日待办」卡片：未完成优先，最多 limit 条 */
export function recentTodos(limit = 8): TodoItem[] {
  return listTodos('active').slice(0, limit)
}
