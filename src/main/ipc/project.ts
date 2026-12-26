import { ipcMain } from 'electron'
import { PROJECT_IPC } from '../../shared/types/project'
import {
  PROJECT_KINDS,
  PROJECT_STATUSES,
  WORK_STATUSES,
  PRIORITIES,
  TASK_KINDS,
  CHANGE_TYPES,
  ASSET_CATEGORIES,
  PROJECT_VIEWS,
  PROJECT_TASK_LIST_LIMIT,
  PROJECT_TASK_LIST_MAX_LIMIT
} from '../../shared/types/project'
import type {
  ProjectView,
  ProjectDraft,
  ProjectPatch,
  ProjectTaskDraft,
  ProjectTaskPatch,
  ProjectModuleDraft,
  ProjectModulePatch,
  ProjectPromptDraft,
  ProjectPromptPatch,
  ProjectAssetDraft,
  ProjectAssetPatch,
  ProjectFlagsPatch,
  PromptFlagsPatch
} from '../../shared/types/project'
import { optionalIconName } from '../../shared/icons'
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
  listModules,
  createModule,
  updateModule,
  deleteModule,
  listPrompts,
  createPrompt,
  updatePrompt,
  deletePrompt,
  setPromptFlags,
  getPromptCounts,
  listAssets,
  getAssetsByIds,
  createAsset,
  updateAsset,
  setAssetFlags,
  bumpAssetUseCount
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
function listLimit(v: unknown, fallback: number, max: number): number {
  return isInt(v) && v >= 1 ? Math.min(v, max) : fallback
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
  const icon = optionalIconName(raw.icon)
  if (icon === undefined) return null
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
    icon,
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
  if ('icon' in raw) {
    const i = optionalIconName(raw.icon)
    if (i === undefined) return null
    patch.icon = i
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
  const moduleId = 'moduleId' in raw ? optionalPath(raw.moduleId) : null
  if (moduleId === undefined) return null
  const status = oneOf(raw.status, WORK_STATUSES) ? raw.status : undefined
  if (!status) return null
  const kind = raw.kind === undefined ? 'task' : oneOf(raw.kind, TASK_KINDS) ? raw.kind : null
  if (!kind) return null
  const priority =
    isInt(raw.priority) && (PRIORITIES as readonly number[]).includes(raw.priority)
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
    moduleId: moduleId ?? null,
    title,
    description,
    kind,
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
  if ('moduleId' in raw) {
    const m = optionalPath(raw.moduleId)
    if (m === undefined) return null
    patch.moduleId = m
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
  if ('kind' in raw) {
    if (!oneOf(raw.kind, TASK_KINDS)) return null
    patch.kind = raw.kind
  }
  if ('status' in raw) {
    if (!oneOf(raw.status, WORK_STATUSES)) return null
    patch.status = raw.status
  }
  if ('priority' in raw) {
    if (!isInt(raw.priority) || !(PRIORITIES as readonly number[]).includes(raw.priority))
      return null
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

function parseModuleDraft(raw: unknown): ProjectModuleDraft | null {
  if (!isObj(raw)) return null
  const projectId = 'projectId' in raw ? optionalPath(raw.projectId) : null
  if (!projectId) return null
  const moduleName = name(raw.name, TITLE_MAX)
  if (!moduleName) return null
  const color = optionalColor(raw.color)
  if (color === undefined) return null
  return {
    projectId,
    name: moduleName,
    color: color ?? null,
    sortOrder: optionalInt(raw.sortOrder, 0, 999999) ?? 0
  }
}

function parseModulePatch(raw: unknown): ProjectModulePatch | null {
  if (!isObj(raw)) return null
  const patch: ProjectModulePatch = {}
  if ('name' in raw) {
    const n = name(raw.name, TITLE_MAX)
    if (!n) return null
    patch.name = n
  }
  if ('color' in raw) {
    const c = optionalColor(raw.color)
    if (c === undefined) return null
    patch.color = c
  }
  if ('sortOrder' in raw) {
    const v = optionalInt(raw.sortOrder, 0, 999999)
    if (v === undefined) return null
    patch.sortOrder = v
  }
  return patch
}

function parsePromptDraft(raw: unknown): ProjectPromptDraft | null {
  if (!isObj(raw)) return null
  // 提示词支持不输入标题：空串合法，仅限制长度上限
  const title = str(raw.title).trim()
  if (title.length > TITLE_MAX) return null
  const content = text(raw.content)
  if (content === null) return null
  if (!oneOf(raw.type, CHANGE_TYPES)) return null
  return {
    taskId: '',
    title,
    content,
    type: raw.type,
    sortOrder: optionalInt(raw.sortOrder, 0, 999999) ?? 0
  }
}

function parsePromptPatch(raw: unknown): ProjectPromptPatch | null {
  if (!isObj(raw)) return null
  const patch: ProjectPromptPatch = {}
  if ('title' in raw) {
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
  if ('isCompleted' in raw) {
    if (typeof raw.isCompleted !== 'boolean') return null
    patch.isCompleted = raw.isCompleted
  }
  return patch
}

function parseAssetDraft(raw: unknown): ProjectAssetDraft | null {
  if (!isObj(raw)) return null
  const label = name(raw.label, TITLE_MAX)
  if (!label) return null
  const projectId = 'projectId' in raw ? optionalPath(raw.projectId) : null
  if (projectId === undefined) return null
  if (!oneOf(raw.category, ASSET_CATEGORIES)) return null
  const content = text(raw.content)
  if (content === null) return null
  const note = text(raw.note)
  if (note === null) return null
  return {
    projectId: projectId ?? null,
    label,
    category: raw.category,
    content,
    note,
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
  if ('content' in raw) {
    const t = text(raw.content)
    if (t === null) return null
    patch.content = t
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

/** 提示词回收站只接受 deleted / purge：不接受 archived */
function parsePromptFlags(raw: unknown): PromptFlagsPatch | null {
  if (!isObj(raw)) return null
  const deleted = 'deleted' in raw ? optionalBool(raw.deleted) : undefined
  const purge = 'purge' in raw ? optionalBool(raw.purge) : undefined
  if (deleted === undefined && 'deleted' in raw) return null
  if (purge === undefined && 'purge' in raw) return null
  if (deleted === undefined && purge === undefined) return null
  return { deleted, purge }
}

function promptViewOf(v: unknown): 'active' | 'trash' {
  return v === 'trash' ? 'trash' : 'active'
}

/** 工作项 / 任务的跨项目一致性：taskId 非空时，其任务的 projectId 必须与传入一致 */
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
    return id
      ? getProjectSummary(id)
      : { taskCount: 0, completedCount: 0, promptCount: 0, moduleCount: 0 }
  })

  // 任务
  ipcMain.handle(PROJECT_IPC.GET_TASKS, (_e, raw?: unknown) => {
    const o = isObj(raw) ? raw : {}
    return listTasks({
      projectId: 'projectId' in o ? str(o.projectId) || null : null,
      moduleId: 'moduleId' in o ? str(o.moduleId) || null : null,
      view: viewOf(o.view),
      limit: listLimit(o.limit, PROJECT_TASK_LIST_LIMIT, PROJECT_TASK_LIST_MAX_LIMIT)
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

  // 模块
  ipcMain.handle(PROJECT_IPC.LIST_MODULES, (_e, raw?: unknown) => {
    const o = isObj(raw) ? raw : {}
    return listModules({
      projectId: 'projectId' in o ? str(o.projectId) || null : null,
      includeDeleted: isBool(o.includeDeleted) ? o.includeDeleted : false
    })
  })
  ipcMain.handle(PROJECT_IPC.CREATE_MODULE, (_e, raw: unknown) => {
    const draft = parseModuleDraft(isObj(raw) ? raw.draft : undefined)
    return draft ? { ok: true, item: createModule(draft) } : fail('模块参数不合法')
  })
  ipcMain.handle(PROJECT_IPC.UPDATE_MODULE, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : undefined)
    const patch = parseModulePatch(isObj(raw) ? raw.patch : undefined)
    if (!id || !patch) return fail('模块参数不合法')
    const item = updateModule(id, patch)
    return item ? { ok: true, item } : fail('模块不存在')
  })
  ipcMain.handle(PROJECT_IPC.DELETE_MODULE, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : undefined)
    return id && deleteModule(id) ? { ok: true } : fail('模块不存在')
  })

  // 提示词
  ipcMain.handle(PROJECT_IPC.LIST_PROMPTS, (_e, raw?: unknown) => {
    const o = isObj(raw) ? raw : {}
    return listPrompts({
      taskId: 'taskId' in o ? str(o.taskId) || null : null,
      projectId: 'projectId' in o ? str(o.projectId) || null : null,
      view: promptViewOf(o.view)
    })
  })
  ipcMain.handle(PROJECT_IPC.CREATE_PROMPT, (_e, raw: unknown) => {
    const o = isObj(raw) ? raw : {}
    const taskId = idOf(o.taskId)
    const draft = parsePromptDraft(o.draft)
    if (!taskId || !draft) return fail('提示词参数不合法')
    const item = createPrompt({ ...draft, taskId })
    return item ? { ok: true, item } : fail('任务不存在')
  })
  ipcMain.handle(PROJECT_IPC.UPDATE_PROMPT, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : undefined)
    const patch = parsePromptPatch(isObj(raw) ? raw.patch : undefined)
    if (!id || !patch) return fail('提示词参数不合法')
    const item = updatePrompt(id, patch)
    return item ? { ok: true, item } : fail('提示词不存在')
  })
  ipcMain.handle(PROJECT_IPC.DELETE_PROMPT, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : undefined)
    return id && deletePrompt(id) ? { ok: true } : fail('提示词不存在')
  })
  ipcMain.handle(PROJECT_IPC.SET_PROMPT_FLAGS, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : undefined)
    const patch = parsePromptFlags(isObj(raw) ? raw.patch : undefined)
    if (!id || !patch) return fail('参数不合法')
    return setPromptFlags(id, patch) ? { ok: true } : fail('操作失败')
  })
  // 任务列表提示词统计：无参只读聚合，失败时返回空对象而非抛错
  ipcMain.handle(PROJECT_IPC.GET_PROMPT_COUNTS, () => {
    try {
      return getPromptCounts()
    } catch {
      return {} as Record<string, number>
    }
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
  ipcMain.handle(PROJECT_IPC.GET_ASSETS_BY_IDS, (_e, raw: unknown) => {
    if (!Array.isArray(raw) || raw.length > 200) return []
    const ids: string[] = []
    const seen = new Set<string>()
    for (const value of raw) {
      const id = idOf(value)
      if (!id) return []
      if (!seen.has(id)) {
        seen.add(id)
        ids.push(id)
      }
    }
    return getAssetsByIds(ids)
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
  // 资料被 @ 插入后累加使用次数（热度排序用）
  ipcMain.handle(PROJECT_IPC.BUMP_ASSET_USE, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : undefined)
    if (!id) return fail('资料不存在')
    try {
      bumpAssetUseCount(id)
      return { ok: true }
    } catch {
      return fail('使用次数更新失败')
    }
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
