import { ipcMain } from 'electron'
import { PROJECT_IPC } from '../../shared/types/project'
import {
  PROJECT_KINDS,
  PROJECT_STATUSES,
  WORK_STATUSES,
  PRIORITIES,
  CHANGE_TYPES,
  ASSET_CATEGORIES,
  PROJECT_VIEWS
} from '../../shared/types/project'
import type {
  ProjectView,
  ProjectDraft,
  ProjectPatch,
  ProjectTaskDraft,
  ProjectTaskPatch,
  WorkItemDraft,
  WorkItemPatch,
  WorkItemChangeDraft,
  WorkItemChangePatch,
  ProjectAssetDraft,
  ProjectAssetPatch,
  ProjectFlagsPatch
} from '../../shared/types/project'
import {
  listProjects,
  getProject,
  createProject,
  updateProject,
  setProjectFlags,
  getProjectSummary,
  listTasks,
  createTask,
  updateTask,
  setTaskFlags,
  listWorkItems,
  getWorkItem,
  createWorkItem,
  updateWorkItem,
  setWorkItemFlags,
  listChanges,
  getChangeCounts,
  createChange,
  updateChange,
  deleteChange,
  listAssets,
  createAsset,
  updateAsset,
  setAssetFlags,
  getTask as repoGetTask
} from '../db/repositories/project'
import { pickDirectory } from '../utils/pick-directory'
import { isObj, str } from '../utils/ipc-guard'
import { mlog } from '../utils/logger'
import { listProjectDicts } from '../db/repositories/lead'
import { PROJECT_DICT_TYPES } from '../../shared/types/lead'

/**
 * 项目与工作管理 IPC。
 *
 * 逐字段白名单校验：未知字段忽略，非法值整体拒绝；id / 时间戳 / 软删除标记
 * 不接受客户端写入，purge 只在回收站内（isDeleted=1）放行。
 */

// ——— 收窄工具 ———

const NAME_MAX = 200
const TITLE_MAX = 200
const TEXT_MAX = 200_000
const PATH_MAX = 4000
const COLOR_RE = /^#[0-9a-fA-F]{6}$/

function isBool(v: unknown): v is boolean {
  return typeof v === 'boolean'
}
function isInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v)
}
function oneOf<T extends readonly string[]>(v: unknown, list: T): v is T[number] {
  return typeof v === 'string' && (list as readonly string[]).includes(v)
}

function name(v: unknown, max = NAME_MAX): string | null {
  const s = str(v).trim()
  return s.length > 0 && s.length <= max ? s : null
}
function text(v: unknown, max = TEXT_MAX): string | null {
  const s = str(v)
  return s.length <= max ? s : null
}
function optionalPath(v: unknown): string | null | undefined {
  if (v === null || v === undefined || v === '') return null
  const s = str(v).trim()
  return s.length > 0 && s.length <= PATH_MAX ? s : undefined
}
function optionalColor(v: unknown): string | null | undefined {
  if (v === null || v === undefined || v === '') return null
  const s = str(v).trim()
  return COLOR_RE.test(s) ? s : undefined
}
function optionalTimestamp(v: unknown): number | null | undefined {
  if (v === null || v === undefined) return null
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.trunc(v) : undefined
}
function optionalInt(v: unknown, min: number, max: number): number | undefined {
  return isInt(v) && v >= min && v <= max ? v : undefined
}
function optionalBool(v: unknown): boolean | undefined {
  return isBool(v) ? v : undefined
}
function optionalTags(v: unknown): string[] | null {
  if (!Array.isArray(v)) return null
  const out: string[] = []
  for (const item of v) {
    const s = str(item).trim()
    if (!s || s.length > 60) return null
    out.push(s)
  }
  return out.length <= 30 ? out : null
}
function viewOf(v: unknown): ProjectView {
  return oneOf(v, PROJECT_VIEWS) ? v : 'active'
}
function idOf(v: unknown): string | null {
  const s = str(v).trim()
  return s.length > 0 && s.length <= 80 ? s : null
}

/** 校验失败统一返回 ok:false，不抛异常到渲染层 */
function fail<T>(error: string): T {
  return { ok: false, error } as T
}

// ——— 载荷解析 ———

function parseProjectDraft(raw: unknown): ProjectDraft | null {
  if (!isObj(raw)) return null
  const n = name(raw.name)
  if (!n) return null
  const kind = oneOf(raw.kind, PROJECT_KINDS) ? raw.kind : undefined
  if (!kind) return null
  const rootPath = optionalPath(raw.rootPath)
  if (rootPath === undefined) return null
  const color = optionalColor(raw.color)
  if (color === undefined) return null
  const status = oneOf(raw.status, PROJECT_STATUSES) ? raw.status : undefined
  if (!status) return null
  const description = text(raw.description)
  if (description === null) return null
  // default 项目不允许 rootPath，local 项目必须有 rootPath
  if (kind === 'default' && rootPath !== null) return null
  if (kind === 'local' && rootPath === null) return null
  const times = ['startAt', 'endAt', 'actualStartAt', 'actualEndAt'].map((k) =>
    optionalTimestamp(raw[k])
  )
  if (times.some((t) => t === undefined)) return null
  const sortOrder = optionalInt(raw.sortOrder, 0, 999999) ?? 0
  const tags = 'tags' in raw ? optionalTags(raw.tags) : []
  if (tags === null) return null
  return {
    name: n,
    kind,
    rootPath,
    category: str(raw.category).trim().slice(0, 60),
    tags,
    color,
    status,
    description,
    startAt: times[0] as number | null,
    endAt: times[1] as number | null,
    actualStartAt: times[2] as number | null,
    actualEndAt: times[3] as number | null,
    sortOrder
  }
}

/** patch 复用 draft 解析：把缺省字段补成合法默认值，再只保留客户端实际传入的键 */
function parseProjectPatch(raw: unknown): ProjectPatch | null {
  if (!isObj(raw)) return null
  const patch: ProjectPatch = {}
  if ('name' in raw) {
    const n = name(raw.name)
    if (!n) return null
    patch.name = n
  }
  if ('kind' in raw) {
    if (!oneOf(raw.kind, PROJECT_KINDS)) return null
    patch.kind = raw.kind
  }
  if ('rootPath' in raw) {
    const p = optionalPath(raw.rootPath)
    if (p === undefined) return null
    patch.rootPath = p
  }
  if ('category' in raw) patch.category = str(raw.category).trim().slice(0, 60)
  if ('tags' in raw) {
    const tags = optionalTags(raw.tags)
    if (tags === null) return null
    patch.tags = tags
  }
  if ('color' in raw) {
    const c = optionalColor(raw.color)
    if (c === undefined) return null
    patch.color = c
  }
  if ('status' in raw) {
    if (!oneOf(raw.status, PROJECT_STATUSES)) return null
    patch.status = raw.status
  }
  if ('description' in raw) {
    const t = text(raw.description)
    if (t === null) return null
    patch.description = t
  }
  for (const k of ['startAt', 'endAt', 'actualStartAt', 'actualEndAt'] as const) {
    if (k in raw) {
      const t = optionalTimestamp(raw[k])
      if (t === undefined) return null
      patch[k] = t
    }
  }
  if ('sortOrder' in raw) {
    const v = optionalInt(raw.sortOrder, 0, 999999)
    if (v === undefined) return null
    patch.sortOrder = v
  }
  return patch
}

function parseTaskDraft(raw: unknown): ProjectTaskDraft | null {
  if (!isObj(raw)) return null
  const title = name(raw.title, TITLE_MAX)
  if (!title) return null
  const projectId = 'projectId' in raw ? optionalPath(raw.projectId) : null
  if (projectId === undefined) return null
  const status = oneOf(raw.status, WORK_STATUSES) ? raw.status : undefined
  if (!status) return null
  const priority = isInt(raw.priority) && (PRIORITIES as readonly number[]).includes(raw.priority)
    ? (raw.priority as ProjectTaskDraft['priority'])
    : null
  if (priority === null) return null
  const progress = optionalInt(raw.progress, 0, 100) ?? 0
  const description = text(raw.description)
  if (description === null) return null
  const times = ['startAt', 'endAt', 'actualStartAt', 'actualEndAt'].map((k) =>
    optionalTimestamp(raw[k])
  )
  if (times.some((t) => t === undefined)) return null
  return {
    projectId: projectId ?? null,
    title,
    description,
    status,
    priority,
    progress,
    startAt: times[0] as number | null,
    endAt: times[1] as number | null,
    actualStartAt: times[2] as number | null,
    actualEndAt: times[3] as number | null,
    sortOrder: optionalInt(raw.sortOrder, 0, 999999) ?? 0
  }
}

function parseTaskPatch(raw: unknown): ProjectTaskPatch | null {
  if (!isObj(raw)) return null
  const patch: ProjectTaskPatch = {}
  if ('projectId' in raw) {
    const p = optionalPath(raw.projectId)
    if (p === undefined) return null
    patch.projectId = p
  }
  if ('title' in raw) {
    const n = name(raw.title, TITLE_MAX)
    if (!n) return null
    patch.title = n
  }
  if ('description' in raw) {
    const t = text(raw.description)
    if (t === null) return null
    patch.description = t
  }
  if ('status' in raw) {
    if (!oneOf(raw.status, WORK_STATUSES)) return null
    patch.status = raw.status
  }
  if ('priority' in raw) {
    if (!isInt(raw.priority) || !(PRIORITIES as readonly number[]).includes(raw.priority)) return null
    patch.priority = raw.priority as ProjectTaskPatch['priority']
  }
  if ('progress' in raw) {
    const v = optionalInt(raw.progress, 0, 100)
    if (v === undefined) return null
    patch.progress = v
  }
  for (const k of ['startAt', 'endAt', 'actualStartAt', 'actualEndAt'] as const) {
    if (k in raw) {
      const t = optionalTimestamp(raw[k])
      if (t === undefined) return null
      patch[k] = t
    }
  }
  if ('sortOrder' in raw) {
    const v = optionalInt(raw.sortOrder, 0, 999999)
    if (v === undefined) return null
    patch.sortOrder = v
  }
  return patch
}

function parseWorkItemDraft(raw: unknown): WorkItemDraft | null {
  const base = parseTaskDraft(raw)
  if (!base || !isObj(raw)) return null
  const prompt = text(raw.prompt)
  if (prompt === null) return null
  const taskId = 'taskId' in raw ? optionalPath(raw.taskId) : null
  if (taskId === undefined) return null
  return { ...base, taskId: taskId ?? null, prompt }
}

function parseWorkItemPatch(raw: unknown): WorkItemPatch | null {
  const base = parseTaskPatch(raw)
  if (!base || !isObj(raw)) return null
  const patch: WorkItemPatch = { ...base }
  if ('prompt' in raw) {
    const p = text(raw.prompt)
    if (p === null) return null
    patch.prompt = p
  }
  if ('taskId' in raw) {
    const t = optionalPath(raw.taskId)
    if (t === undefined) return null
    patch.taskId = t
  }
  return patch
}

function parseChangeDraft(raw: unknown): WorkItemChangeDraft | null {
  if (!isObj(raw)) return null
  // 提示词记录支持不输入标题：空串合法，仅限制长度上限
  const title = str(raw.title).trim()
  if (title.length > TITLE_MAX) return null
  const content = text(raw.content)
  if (content === null) return null
  if (!oneOf(raw.type, CHANGE_TYPES)) return null
  return {
    title,
    content,
    type: raw.type,
    sortOrder: optionalInt(raw.sortOrder, 0, 999999) ?? 0
  }
}

function parseChangePatch(raw: unknown): WorkItemChangePatch | null {
  if (!isObj(raw)) return null
  const patch: WorkItemChangePatch = {}
  if ('title' in raw) {
    // 与 draft 一致：允许清空标题，只校验长度上限
    const t = str(raw.title).trim()
    if (t.length > TITLE_MAX) return null
    patch.title = t
  }
  if ('content' in raw) {
    const t = text(raw.content)
    if (t === null) return null
    patch.content = t
  }
  if ('type' in raw) {
    if (!oneOf(raw.type, CHANGE_TYPES)) return null
    patch.type = raw.type
  }
  if ('sortOrder' in raw) {
    const v = optionalInt(raw.sortOrder, 0, 999999)
    if (v === undefined) return null
    patch.sortOrder = v
  }
  return patch
}

function parseAssetDraft(raw: unknown): ProjectAssetDraft | null {
  if (!isObj(raw)) return null
  const label = name(raw.label, TITLE_MAX)
  if (!label) return null
  const refPath = name(raw.refPath, PATH_MAX)
  if (!refPath) return null
  const projectId = 'projectId' in raw ? optionalPath(raw.projectId) : null
  if (projectId === undefined) return null
  if (!oneOf(raw.category, ASSET_CATEGORIES)) return null
  const note = text(raw.note)
  if (note === null) return null
  const tags = 'tags' in raw ? optionalTags(raw.tags) : []
  if (tags === null) return null
  const lineStart = 'refLineStart' in raw ? optionalInt(raw.refLineStart, 1, 9_999_999) ?? null : null
  const lineEnd = 'refLineEnd' in raw ? optionalInt(raw.refLineEnd, 1, 9_999_999) ?? null : null
  if (lineEnd !== null && lineStart !== null && lineEnd < lineStart) return null
  return {
    projectId: projectId ?? null,
    label,
    category: raw.category,
    refPath,
    refLineStart: lineStart,
    refLineEnd: lineEnd,
    note,
    tags,
    sortOrder: optionalInt(raw.sortOrder, 0, 999999) ?? 0
  }
}

function parseAssetPatch(raw: unknown): ProjectAssetPatch | null {
  if (!isObj(raw)) return null
  const patch: ProjectAssetPatch = {}
  if ('projectId' in raw) {
    const p = optionalPath(raw.projectId)
    if (p === undefined) return null
    patch.projectId = p
  }
  if ('label' in raw) {
    const n = name(raw.label, TITLE_MAX)
    if (!n) return null
    patch.label = n
  }
  if ('refPath' in raw) {
    const p = name(raw.refPath, PATH_MAX)
    if (!p) return null
    patch.refPath = p
  }
  if ('category' in raw) {
    if (!oneOf(raw.category, ASSET_CATEGORIES)) return null
    patch.category = raw.category
  }
  if ('note' in raw) {
    const t = text(raw.note)
    if (t === null) return null
    patch.note = t
  }
  if ('tags' in raw) {
    const t = optionalTags(raw.tags)
    if (t === null) return null
    patch.tags = t
  }
  for (const k of ['refLineStart', 'refLineEnd'] as const) {
    if (k in raw) {
      const v = raw[k]
      if (v === null) patch[k] = null
      else {
        const n = optionalInt(v, 1, 9_999_999)
        if (n === undefined) return null
        patch[k] = n
      }
    }
  }
  if ('sortOrder' in raw) {
    const v = optionalInt(raw.sortOrder, 0, 999999)
    if (v === undefined) return null
    patch.sortOrder = v
  }
  return patch
}

function parseFlags(raw: unknown): ProjectFlagsPatch | null {
  if (!isObj(raw)) return null
  const archived = 'archived' in raw ? optionalBool(raw.archived) : undefined
  const deleted = 'deleted' in raw ? optionalBool(raw.deleted) : undefined
  const purge = 'purge' in raw ? optionalBool(raw.purge) : undefined
  if (archived === undefined && 'archived' in raw) return null
  if (deleted === undefined && 'deleted' in raw) return null
  if (purge === undefined && 'purge' in raw) return null
  return { archived, deleted, purge }
}

/** 工作项 / 任务的跨项目一致性：taskId 非空时，其任务的 projectId 必须与传入一致 */
function projectMatchesTask(taskId: string | null, projectId: string | null): boolean {
  if (!taskId) return true
  const task = repoGetTask(taskId)
  if (!task) return false
  return (task.projectId ?? null) === (projectId ?? null)
}

// ——— 注册 ———

export function registerProjectHandlers(): void {
  // 项目
  ipcMain.handle(PROJECT_IPC.GET_PROJECTS, (_e, raw?: unknown) =>
    listProjects(viewOf(isObj(raw) ? raw.view : undefined))
  )
  ipcMain.handle(PROJECT_IPC.GET_PROJECT, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : undefined)
    return id ? getProject(id) : null
  })
  ipcMain.handle(PROJECT_IPC.CREATE_PROJECT, (_e, raw: unknown) => {
    const draft = parseProjectDraft(isObj(raw) ? raw.draft : undefined)
    return draft ? { ok: true, item: createProject(draft) } : fail('项目参数不合法')
  })
  ipcMain.handle(PROJECT_IPC.UPDATE_PROJECT, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : undefined)
    const patch = parseProjectPatch(isObj(raw) ? raw.patch : undefined)
    if (!id || !patch) return fail('项目参数不合法')
    // 若改了 kind / rootPath，校验二者一致性
    if (patch.kind !== undefined || patch.rootPath !== undefined) {
      const current = getProject(id)
      if (!current) return fail('项目不存在')
      const kind = patch.kind ?? current.kind
      const rootPath = patch.rootPath !== undefined ? patch.rootPath : current.rootPath
      if ((kind === 'default' && rootPath !== null) || (kind === 'local' && rootPath === null)) {
        return fail('项目类型与本地路径不匹配')
      }
    }
    const item = updateProject(id, patch)
    return item ? { ok: true, item } : fail('项目不存在')
  })
  ipcMain.handle(PROJECT_IPC.SET_PROJECT_FLAGS, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : undefined)
    const patch = parseFlags(isObj(raw) ? raw.patch : undefined)
    if (!id || !patch) return fail('参数不合法')
    return setProjectFlags(id, patch) ? { ok: true } : fail('操作失败')
  })
  ipcMain.handle(PROJECT_IPC.PICK_PROJECT_DIR, async (_e, raw?: unknown) => {
    const defaultPath = isObj(raw) ? str(raw.defaultPath) : ''
    const path = await pickDirectory({
      title: '选择项目本地目录',
      ...(defaultPath ? { defaultPath } : {})
    })
    return path ? { canceled: false, path } : { canceled: true }
  })
  ipcMain.handle(PROJECT_IPC.GET_PROJECT_SUMMARY, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : undefined)
    return id ? getProjectSummary(id) : { taskCount: 0, workItemCount: 0, completedCount: 0 }
  })

  // 任务
  ipcMain.handle(PROJECT_IPC.GET_TASKS, (_e, raw?: unknown) => {
    const o = isObj(raw) ? raw : {}
    return listTasks({
      projectId: 'projectId' in o ? str(o.projectId) || null : null,
      view: viewOf(o.view)
    })
  })
  ipcMain.handle(PROJECT_IPC.CREATE_TASK, (_e, raw: unknown) => {
    const draft = parseTaskDraft(isObj(raw) ? raw.draft : undefined)
    return draft ? { ok: true, item: createTask(draft) } : fail('任务参数不合法')
  })
  ipcMain.handle(PROJECT_IPC.UPDATE_TASK, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : undefined)
    const patch = parseTaskPatch(isObj(raw) ? raw.patch : undefined)
    if (!id || !patch) return fail('任务参数不合法')
    const item = updateTask(id, patch)
    return item ? { ok: true, item } : fail('任务不存在')
  })
  ipcMain.handle(PROJECT_IPC.SET_TASK_FLAGS, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : undefined)
    const patch = parseFlags(isObj(raw) ? raw.patch : undefined)
    if (!id || !patch) return fail('参数不合法')
    return setTaskFlags(id, patch) ? { ok: true } : fail('操作失败')
  })

  // 工作项
  ipcMain.handle(PROJECT_IPC.GET_WORK_ITEMS, (_e, raw?: unknown) => {
    const o = isObj(raw) ? raw : {}
    return listWorkItems({
      projectId: 'projectId' in o ? str(o.projectId) || null : null,
      taskId: 'taskId' in o ? str(o.taskId) || null : null,
      view: viewOf(o.view)
    })
  })
  ipcMain.handle(PROJECT_IPC.GET_WORK_ITEM, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : undefined)
    return id ? getWorkItem(id) : null
  })
  ipcMain.handle(PROJECT_IPC.CREATE_WORK_ITEM, (_e, raw: unknown) => {
    const draft = parseWorkItemDraft(isObj(raw) ? raw.draft : undefined)
    if (!draft) return fail('工作项参数不合法')
    if (!projectMatchesTask(draft.taskId, draft.projectId)) return fail('任务与项目归属不一致')
    return { ok: true, item: createWorkItem(draft) }
  })
  ipcMain.handle(PROJECT_IPC.UPDATE_WORK_ITEM, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : undefined)
    const patch = parseWorkItemPatch(isObj(raw) ? raw.patch : undefined)
    if (!id || !patch) return fail('工作项参数不合法')
    const current = getWorkItem(id)
    if (!current) return fail('工作项不存在')
    const taskId = patch.taskId !== undefined ? patch.taskId : current.taskId
    const projectId = patch.projectId !== undefined ? patch.projectId : current.projectId
    if (!projectMatchesTask(taskId, projectId)) return fail('任务与项目归属不一致')
    const item = updateWorkItem(id, patch)
    return item ? { ok: true, item } : fail('工作项不存在')
  })
  ipcMain.handle(PROJECT_IPC.SET_WORK_ITEM_FLAGS, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : undefined)
    const patch = parseFlags(isObj(raw) ? raw.patch : undefined)
    if (!id || !patch) return fail('参数不合法')
    return setWorkItemFlags(id, patch) ? { ok: true } : fail('操作失败')
  })
  ipcMain.handle(PROJECT_IPC.COPY_WORK_ITEM_PROMPT, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : undefined)
    const item = id ? getWorkItem(id) : null
    return item ? { ok: true, text: item.prompt } : fail('工作项不存在')
  })

  // 重要变更
  ipcMain.handle(PROJECT_IPC.GET_CHANGES, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.workItemId : undefined)
    return id ? listChanges(id) : []
  })
  // 任务列表提示词统计：无参只读聚合，失败时返回空对象而非抛错
  ipcMain.handle(PROJECT_IPC.GET_CHANGE_COUNTS, () => {
    try {
      return getChangeCounts()
    } catch {
      return {} as Record<string, number>
    }
  })
  ipcMain.handle(PROJECT_IPC.CREATE_CHANGE, (_e, raw: unknown) => {
    const workItemId = idOf(isObj(raw) ? raw.workItemId : undefined)
    const draft = parseChangeDraft(isObj(raw) ? raw.draft : undefined)
    if (!workItemId || !draft) return fail('变更参数不合法')
    const item = createChange(workItemId, draft)
    return item ? { ok: true, item } : fail('工作项不存在')
  })
  ipcMain.handle(PROJECT_IPC.UPDATE_CHANGE, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : undefined)
    const patch = parseChangePatch(isObj(raw) ? raw.patch : undefined)
    if (!id || !patch) return fail('变更参数不合法')
    const item = updateChange(id, patch)
    return item ? { ok: true, item } : fail('变更不存在')
  })
  ipcMain.handle(PROJECT_IPC.DELETE_CHANGE, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : undefined)
    return id && deleteChange(id) ? { ok: true } : fail('变更不存在')
  })

  // 资料库
  ipcMain.handle(PROJECT_IPC.GET_ASSETS, (_e, raw?: unknown) => {
    const o = isObj(raw) ? raw : {}
    return listAssets({
      projectId: 'projectId' in o ? str(o.projectId) || null : null,
      publicOnly: isBool(o.publicOnly) ? o.publicOnly : false,
      view: viewOf(o.view)
    })
  })
  ipcMain.handle(PROJECT_IPC.CREATE_ASSET, (_e, raw: unknown) => {
    const draft = parseAssetDraft(isObj(raw) ? raw.draft : undefined)
    return draft ? { ok: true, item: createAsset(draft) } : fail('资料参数不合法')
  })
  ipcMain.handle(PROJECT_IPC.UPDATE_ASSET, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : undefined)
    const patch = parseAssetPatch(isObj(raw) ? raw.patch : undefined)
    if (!id || !patch) return fail('资料参数不合法')
    const item = updateAsset(id, patch)
    return item ? { ok: true, item } : fail('资料不存在')
  })
  ipcMain.handle(PROJECT_IPC.DELETE_ASSET, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : undefined)
    if (!id) return fail('参数不合法')
    const o = isObj(raw) ? raw : {}
    // restore=true：从回收站恢复；否则按 purge 决定软删除还是物理删除
    const patch = parseFlags(
      o.restore === true ? { deleted: false } : { deleted: true, purge: o.purge === true }
    )
    if (!patch) return fail('参数不合法')
    return setAssetFlags(id, patch) ? { ok: true } : fail('操作失败')
  })

  // 分类 / 标记字典（只读，types 走枚举白名单）
  ipcMain.handle(PROJECT_IPC.GET_DICTS, (_e, raw?: unknown) => {
    const o = isObj(raw) ? raw : {}
    const types = Array.isArray(o.types)
      ? (o.types.filter(
          (t): t is string =>
            typeof t === 'string' && (PROJECT_DICT_TYPES as readonly string[]).includes(t)
        ) as (typeof PROJECT_DICT_TYPES)[number][])
      : undefined
    return listProjectDicts(types && types.length ? types : undefined)
  })

  mlog('project', '项目与工作管理 IPC 已注册')
}
