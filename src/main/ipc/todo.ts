import { ipcMain } from 'electron'
import {
  TODO_IPC,
  TODO_STATUSES,
  TODO_PRIORITIES,
  TODO_VIEWS,
  TODO_LIST_LIMIT,
  TODO_LIST_MAX_LIMIT
} from '../../shared/types/todo'
import type { TodoDraft, TodoPatch, TodoView, TodoStatus, TodoPriority } from '../../shared/types/todo'
import {
  listTodos,
  createTodo,
  updateTodo,
  toggleTodo,
  setTodoDeleted,
  purgeTodo
} from '../db/repositories/todo'
import { isObj, str } from '../utils/ipc-guard'
import { mlog } from '../utils/logger'
import { rescheduleTodoReminders } from '../utils/todo-reminders'

/**
 * 待办 IPC：逐字段白名单校验，id / 时间戳 / 软删除标记不接受客户端写入。
 * 所有 handler 都返回 { ok, data?, error? }，异常不外抛，避免 invoke 永不返回。
 */

const TITLE_MAX = 200
const NOTE_MAX = 20_000

function oneOf<T extends readonly string[]>(v: unknown, list: T): v is T[number] {
  return typeof v === 'string' && (list as readonly string[]).includes(v)
}
function isInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v)
}
function listLimit(v: unknown, fallback: number, max: number): number {
  return isInt(v) && v >= 1 ? Math.min(v, max) : fallback
}
function title(v: unknown): string | null {
  const s = str(v).trim()
  return s.length > 0 && s.length <= TITLE_MAX ? s : null
}
function note(v: unknown): string | null {
  const s = str(v)
  return s.length <= NOTE_MAX ? s : null
}
function optionalEnum<T extends readonly string[]>(v: unknown, list: T): T[number] | undefined | null {
  if (v === undefined) return undefined
  if (v === null) return null
  return oneOf(v, list) ? v : null
}
function optionalTimestamp(v: unknown): number | null | undefined {
  if (v === undefined) return undefined
  if (v === null || v === '') return null
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.trunc(v) : undefined
}
function optionalProjectId(v: unknown): string | null | undefined {
  if (v === undefined) return undefined
  if (v === null || v === '') return null
  const s = str(v).trim()
  return s.length > 0 && s.length <= 200 ? s : undefined
}
function optionalSort(v: unknown): number | undefined {
  if (v === undefined) return undefined
  return isInt(v) && v >= 0 && v <= 1_000_000 ? v : undefined
}
function optionalBool(v: unknown): boolean | undefined {
  return typeof v === 'boolean' ? v : undefined
}
function idOf(v: unknown): string | null {
  const s = str(v).trim()
  return s.length > 0 && s.length <= 200 ? s : null
}

function parseDraft(raw: unknown): TodoDraft | null {
  if (!isObj(raw)) return null
  const t = title(raw.title)
  if (t === null) return null
  const n = raw.note === undefined ? '' : note(raw.note)
  if (n === null) return null
  const status = optionalEnum(raw.status, TODO_STATUSES)
  if (status === null) return null
  const priority = optionalEnum(raw.priority, TODO_PRIORITIES)
  if (priority === null) return null
  const dueAt = optionalTimestamp(raw.dueAt)
  if (dueAt === undefined) return null
  const dueHasTime = 'dueHasTime' in raw ? optionalBool(raw.dueHasTime) : false
  if (dueHasTime === undefined) return null
  const projectId = optionalProjectId(raw.projectId)
  if (projectId === undefined) return null
  const sortOrder = optionalSort(raw.sortOrder)
  if (sortOrder === undefined && raw.sortOrder !== undefined) return null
  return {
    title: t,
    note: n,
    status: (status ?? 'pending') as TodoStatus,
    priority: (priority ?? 'mid') as TodoPriority,
    dueAt: dueAt ?? null,
    dueHasTime: (dueAt ?? null) !== null && dueHasTime === true,
    projectId: projectId ?? null,
    sortOrder: sortOrder ?? 0
  }
}

function parsePatch(raw: unknown): TodoPatch | null {
  if (!isObj(raw)) return null
  const patch: TodoPatch = {}
  if (raw.title !== undefined) {
    const t = title(raw.title)
    if (t === null) return null
    patch.title = t
  }
  if (raw.note !== undefined) {
    const n = note(raw.note)
    if (n === null) return null
    patch.note = n
  }
  if (raw.status !== undefined) {
    const s = oneOf(raw.status, TODO_STATUSES) ? (raw.status as TodoStatus) : null
    if (s === null) return null
    patch.status = s
  }
  if (raw.priority !== undefined) {
    const p = oneOf(raw.priority, TODO_PRIORITIES) ? (raw.priority as TodoPriority) : null
    if (p === null) return null
    patch.priority = p
  }
  if (raw.dueAt !== undefined) {
    const d = optionalTimestamp(raw.dueAt)
    if (d === undefined) return null
    patch.dueAt = d
  }
  if ('dueHasTime' in raw) {
    const b = optionalBool(raw.dueHasTime)
    if (b === undefined) return null
    patch.dueHasTime = b
  }
  // 清空日期时时间标记必须一起清掉
  if (patch.dueAt === null) patch.dueHasTime = false
  if (raw.projectId !== undefined) {
    const p = optionalProjectId(raw.projectId)
    if (p === undefined) return null
    patch.projectId = p
  }
  if (raw.sortOrder !== undefined) {
    const s = optionalSort(raw.sortOrder)
    if (s === undefined) return null
    patch.sortOrder = s
  }
  return patch
}

function wrap<T>(fn: () => T): { ok: boolean; data?: T; error?: string } {
  try {
    return { ok: true, data: fn() }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    mlog('todo', `IPC 操作失败: ${msg}`)
    return { ok: false, error: msg }
  }
}

function wrapBool(fn: () => boolean): { ok: boolean; error?: string } {
  try {
    return { ok: fn() }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    mlog('todo', `IPC 操作失败: ${msg}`)
    return { ok: false, error: msg }
  }
}

export function registerTodoHandlers(): void {
  ipcMain.handle(TODO_IPC.LIST, (_e, raw: unknown) => {
    const params = isObj(raw) ? raw : {}
    const view = (oneOf(params.view, TODO_VIEWS) ? params.view : 'active') as TodoView
    const status = oneOf(params.status, TODO_STATUSES) ? (params.status as TodoStatus) : undefined
    try {
      return listTodos(view, status, listLimit(params.limit, TODO_LIST_LIMIT, TODO_LIST_MAX_LIMIT))
    } catch (e) {
      mlog('todo', `读取待办失败: ${e instanceof Error ? e.message : String(e)}`)
      return []
    }
  })

  ipcMain.handle(TODO_IPC.CREATE, (_e, raw: unknown) => {
    const draft = parseDraft(isObj(raw) ? raw.draft : null)
    if (!draft) return { ok: false, error: '待办标题不能为空或字段不合法' }
    const res = wrap(() => createTodo(draft))
    rescheduleTodoReminders()
    return res
  })

  ipcMain.handle(TODO_IPC.UPDATE, (_e, raw: unknown) => {
    const params = isObj(raw) ? raw : {}
    const id = idOf(params.id)
    const patch = parsePatch(params.patch)
    if (!id || !patch) return { ok: false, error: '参数不合法' }
    const res = wrap(() => updateTodo(id, patch))
    rescheduleTodoReminders()
    return res
  })

  ipcMain.handle(TODO_IPC.TOGGLE, (_e, raw: unknown) => {
    const params = isObj(raw) ? raw : {}
    const id = idOf(params.id)
    if (!id || typeof params.done !== 'boolean') return { ok: false, error: '参数不合法' }
    const res = wrap(() => toggleTodo(id, params.done as boolean))
    rescheduleTodoReminders()
    return res
  })

  ipcMain.handle(TODO_IPC.DELETE, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : null)
    if (!id) return { ok: false, error: '参数不合法' }
    const res = wrapBool(() => setTodoDeleted(id, true))
    rescheduleTodoReminders()
    return res
  })

  ipcMain.handle(TODO_IPC.RESTORE, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : null)
    if (!id) return { ok: false, error: '参数不合法' }
    const res = wrapBool(() => setTodoDeleted(id, false))
    rescheduleTodoReminders()
    return res
  })

  ipcMain.handle(TODO_IPC.PURGE, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : null)
    if (!id) return { ok: false, error: '参数不合法' }
    const res = wrapBool(() => purgeTodo(id))
    rescheduleTodoReminders()
    return res
  })

  mlog('ipc', '待办 IPC handler 注册完成')
}
