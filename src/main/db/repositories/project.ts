import type { SQLInputValue } from 'node:sqlite'
import { getDb } from '../connection'
import { withTransaction } from '../transaction'
import { mlog } from '../../utils/logger'
import { PROJECT_TASK_LIST_LIMIT, PROJECT_TASK_LIST_MAX_LIMIT } from '../../../shared/types/project'
import type {
  Project,
  ProjectTask,
  ProjectModule,
  ProjectPrompt,
  ProjectAsset,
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
  PromptFlagsPatch,
  ProjectView,
  ProjectSummary,
  ListModulesParams,
  ListPromptsParams
} from '../../../shared/types/project'

/**
 * 项目与工作管理仓储（project_* 七张表）。
 *
 * 约定：
 *  - 所有值参数绑定，表名/列名只来自代码常量，不接受客户端字符串。
 *  - 领域对象 camelCase ↔ 数据库 snake_case，转换集中在本文件。
 *  - 软删除：is_deleted / is_archived 只打标记；上级状态通过查询时 EXISTS 判断，
 *    不批量改写子记录，保证恢复父级时子项原有状态不被覆盖。
 *  - project_prompt 直接挂任务，删除任务时随任务物理删除；模块软删除，失效模块由查询侧判断。
 *  - project_dict / project_link 本期只建表，本文件不提供读写。
 */

// ——— 行类型 ———

type BaseRow = {
  id: string
  sort_order: number
  is_archived: number
  archived_at: number | null
  is_deleted: number
  deleted_at: number | null
  created_at: number
  updated_at: number
}

type ProjectRow = BaseRow & {
  name: string
  kind: string
  root_path: string | null
  category: string
  tags_json: string
  color: string | null
  icon: string | null
  status: string
  description: string
  start_at: number | null
  end_at: number | null
  actual_start_at: number | null
  actual_end_at: number | null
}

type TaskRow = BaseRow & {
  project_id: string | null
  module_id: string | null
  kind: string
  seq: number
  title: string
  description: string
  status: string
  priority: number
  progress: number
  start_at: number | null
  end_at: number | null
  actual_start_at: number | null
  actual_end_at: number | null
}

type ModuleRow = {
  id: string
  project_id: string
  name: string
  color: string | null
  sort_order: number
  is_deleted: number
  deleted_at: number | null
  created_at: number
  updated_at: number
}

type PromptRow = {
  id: string
  task_id: string
  project_id: string | null
  title: string
  content: string
  type: string
  sort_order: number
  is_deleted: number
  deleted_at: number | null
  is_completed: number
  created_at: number
  updated_at: number
  /** 回收站列表 JOIN 派生 */
  task_title?: string | null
}

type AssetRow = BaseRow & {
  project_id: string | null
  label: string
  category: string
  content: string
  note: string
  use_count: number
}

// ——— 公共工具 ———

/** 主进程生成 id，不接受客户端指定 */
export function newProjectId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`
}

function now(): number {
  return Date.now()
}

function parseTags(json: string): string[] {
  try {
    const v: unknown = JSON.parse(json)
    return Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : []
  } catch {
    return []
  }
}

/** 视图对应的「自身 + 上级」有效条件。alias 为子表别名，view 仅来自枚举白名单 */
function effectiveCondition(alias: string, view: ProjectView): string {
  if (view === 'trash') {
    return `(${alias}.is_deleted = 1 OR EXISTS (SELECT 1 FROM project p WHERE p.id = ${alias}.project_id AND p.is_deleted = 1))`
  }
  if (view === 'archived') {
    return `(${alias}.is_deleted = 0
      AND NOT EXISTS (SELECT 1 FROM project p WHERE p.id = ${alias}.project_id AND p.is_deleted = 1)
      AND (${alias}.is_archived = 1
        OR EXISTS (SELECT 1 FROM project p WHERE p.id = ${alias}.project_id AND p.is_archived = 1)))`
  }
  return `(${alias}.is_deleted = 0 AND ${alias}.is_archived = 0
    AND NOT EXISTS (SELECT 1 FROM project p WHERE p.id = ${alias}.project_id
      AND (p.is_deleted = 1 OR p.is_archived = 1)))`
}

/** 项目自身（无上级）的视图条件 */
function projectCondition(alias: string, view: ProjectView): string {
  if (view === 'trash') return `${alias}.is_deleted = 1`
  if (view === 'archived') return `${alias}.is_deleted = 0 AND ${alias}.is_archived = 1`
  return `${alias}.is_deleted = 0 AND ${alias}.is_archived = 0`
}

/**
 * 动态 UPDATE：列名映射写死在调用处，只拼 `col = ?`，值全部参数绑定。
 * 返回 null 表示没有可更新字段。
 */
function buildUpdate<T extends object>(
  patch: T,
  columns: Readonly<Record<keyof T & string, string>>
): { sql: string; values: SQLInputValue[] } | null {
  const parts: string[] = []
  const values: SQLInputValue[] = []
  for (const key of Object.keys(columns) as (keyof T & string)[]) {
    if (!(key in patch)) continue
    const value = patch[key]
    if (value === undefined) continue
    parts.push(`${columns[key]} = ?`)
    values.push(serializeColumn(value))
  }
  if (!parts.length) return null
  parts.push('updated_at = ?')
  values.push(now())
  return { sql: parts.join(', '), values }
}

/**
 * 写入值归一化：数组字段（tags）转 JSON 字符串，其余必须是 SQLite 允许的标量。
 * IPC 层已完成字段收窄，这里只做类型兜底，杜绝 unknown 直接进 prepare().run()。
 */
function serializeColumn(value: unknown): SQLInputValue {
  if (value === null || value === undefined) return null
  if (Array.isArray(value)) return JSON.stringify(value)
  if (typeof value === 'string' || typeof value === 'number') return value
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'bigint') return value
  return null
}

// ——— 行 → 领域对象 ———

function toProject(r: ProjectRow): Project {
  return {
    id: r.id,
    name: r.name,
    kind: r.kind as Project['kind'],
    rootPath: r.root_path,
    category: r.category,
    tags: parseTags(r.tags_json),
    color: r.color,
    icon: r.icon,
    status: r.status as Project['status'],
    description: r.description,
    startAt: r.start_at,
    endAt: r.end_at,
    actualStartAt: r.actual_start_at,
    actualEndAt: r.actual_end_at,
    sortOrder: r.sort_order,
    isArchived: !!r.is_archived,
    archivedAt: r.archived_at,
    isDeleted: !!r.is_deleted,
    deletedAt: r.deleted_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }
}

function toTask(r: TaskRow): ProjectTask {
  return {
    id: r.id,
    projectId: r.project_id,
    moduleId: r.module_id,
    seq: r.seq,
    title: r.title,
    description: r.description,
    kind: (r.kind as ProjectTask['kind']) || 'task',
    status: r.status as ProjectTask['status'],
    priority: r.priority as ProjectTask['priority'],
    progress: r.progress,
    startAt: r.start_at,
    endAt: r.end_at,
    actualStartAt: r.actual_start_at,
    actualEndAt: r.actual_end_at,
    sortOrder: r.sort_order,
    isArchived: !!r.is_archived,
    archivedAt: r.archived_at,
    isDeleted: !!r.is_deleted,
    deletedAt: r.deleted_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }
}

function toModule(r: ModuleRow): ProjectModule {
  return {
    id: r.id,
    projectId: r.project_id,
    name: r.name,
    color: r.color,
    sortOrder: r.sort_order,
    isDeleted: !!r.is_deleted,
    deletedAt: r.deleted_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }
}

function toPrompt(r: PromptRow): ProjectPrompt {
  return {
    id: r.id,
    taskId: r.task_id,
    projectId: r.project_id,
    title: r.title,
    content: r.content,
    type: r.type as ProjectPrompt['type'],
    sortOrder: r.sort_order,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    isDeleted: !!r.is_deleted,
    deletedAt: r.deleted_at,
    isCompleted: !!r.is_completed,
    ...(r.task_title !== undefined ? { taskTitle: r.task_title ?? '' } : {})
  }
}

function toAsset(r: AssetRow): ProjectAsset {
  return {
    id: r.id,
    projectId: r.project_id,
    label: r.label,
    category: r.category as ProjectAsset['category'],
    content: r.content,
    note: r.note,
    sortOrder: r.sort_order,
    useCount: r.use_count,
    isArchived: !!r.is_archived,
    archivedAt: r.archived_at,
    isDeleted: !!r.is_deleted,
    deletedAt: r.deleted_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }
}

// ——— 列映射 ———

const PROJECT_COLUMNS: Readonly<Record<keyof ProjectDraft & string, string>> = {
  name: 'name',
  kind: 'kind',
  rootPath: 'root_path',
  category: 'category',
  tags: 'tags_json',
  color: 'color',
  icon: 'icon',
  status: 'status',
  description: 'description',
  startAt: 'start_at',
  endAt: 'end_at',
  actualStartAt: 'actual_start_at',
  actualEndAt: 'actual_end_at',
  sortOrder: 'sort_order'
}

const TASK_COLUMNS: Readonly<Record<keyof ProjectTaskDraft & string, string>> = {
  projectId: 'project_id',
  moduleId: 'module_id',
  title: 'title',
  description: 'description',
  kind: 'kind',
  status: 'status',
  priority: 'priority',
  progress: 'progress',
  startAt: 'start_at',
  endAt: 'end_at',
  actualStartAt: 'actual_start_at',
  actualEndAt: 'actual_end_at',
  sortOrder: 'sort_order'
}

const MODULE_COLUMNS: Readonly<Record<keyof ProjectModuleDraft & string, string>> = {
  projectId: 'project_id',
  name: 'name',
  color: 'color',
  sortOrder: 'sort_order'
}

const PROMPT_COLUMNS: Readonly<Record<keyof ProjectPromptPatch & string, string>> = {
  taskId: 'task_id',
  title: 'title',
  content: 'content',
  type: 'type',
  sortOrder: 'sort_order',
  isCompleted: 'is_completed'
}

const ASSET_COLUMNS: Readonly<Record<keyof ProjectAssetDraft & string, string>> = {
  projectId: 'project_id',
  label: 'label',
  category: 'category',
  content: 'content',
  note: 'note',
  sortOrder: 'sort_order'
}

// ——— 项目 ———

export function listProjects(view: ProjectView = 'active'): Project[] {
  const db = getDb()
  const rows = db
    .prepare(
      `SELECT * FROM project WHERE ${projectCondition('project', view)} ORDER BY sort_order, id`
    )
    .all() as unknown as ProjectRow[]
  return rows.map(toProject)
}

export function getProject(id: string): Project | null {
  const row = getDb().prepare('SELECT * FROM project WHERE id = ?').get(id) as
    ProjectRow | undefined
  return row ? toProject(row) : null
}

export function createProject(draft: ProjectDraft): Project {
  const t = now()
  const id = newProjectId('prj')
  getDb()
    .prepare(
      `INSERT INTO project
       (id, name, kind, root_path, category, tags_json, color, icon, status, description,
        start_at, end_at, actual_start_at, actual_end_at, sort_order,
        is_archived, archived_at, is_deleted, deleted_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, 0, NULL, ?, ?)`
    )
    .run(
      id,
      draft.name,
      draft.kind,
      draft.rootPath,
      draft.category,
      JSON.stringify(draft.tags ?? []),
      draft.color,
      draft.icon,
      draft.status,
      draft.description,
      draft.startAt,
      draft.endAt,
      draft.actualStartAt,
      draft.actualEndAt,
      draft.sortOrder,
      t,
      t
    )
  mlog('project', `新建项目 ${id} · ${draft.name}`)
  return getProject(id)!
}

export function updateProject(id: string, patch: ProjectPatch): Project | null {
  const built = buildUpdate(patch, PROJECT_COLUMNS)
  if (!built) return getProject(id)
  const res = getDb()
    .prepare(`UPDATE project SET ${built.sql} WHERE id = ?`)
    .run(...built.values, id)
  return Number(res.changes ?? 0) > 0 ? getProject(id) : null
}

/** 归档 / 移入回收站 / 恢复 / 彻底删除（purge 仅回收站内允许，由 IPC 层校验） */
export function setProjectFlags(id: string, patch: ProjectFlagsPatch): boolean {
  const db = getDb()
  if (patch.purge) {
    return withTransaction(() => {
      const row = db.prepare('SELECT is_deleted FROM project WHERE id = ?').get(id) as
        { is_deleted: number } | undefined
      if (!row || !row.is_deleted) return false
      // 彻底删除：连带物理清除该项目下的子记录（个人使用，不留孤儿）
      db.prepare(
        'DELETE FROM project_change WHERE work_item_id IN (SELECT id FROM project_work_item WHERE project_id = ?)'
      ).run(id)
      db.prepare('DELETE FROM project_work_item WHERE project_id = ?').run(id)
      db.prepare('DELETE FROM project_task WHERE project_id = ?').run(id)
      db.prepare('DELETE FROM project_asset WHERE project_id = ?').run(id)
      db.prepare('DELETE FROM project WHERE id = ?').run(id)
      return true
    })
  }
  const parts: string[] = []
  const values: SQLInputValue[] = []
  if (patch.archived !== undefined) {
    parts.push('is_archived = ?', 'archived_at = ?')
    values.push(patch.archived ? 1 : 0, patch.archived ? now() : null)
  }
  if (patch.deleted !== undefined) {
    parts.push('is_deleted = ?', 'deleted_at = ?')
    values.push(patch.deleted ? 1 : 0, patch.deleted ? now() : null)
  }
  if (!parts.length) return false
  parts.push('updated_at = ?')
  values.push(now(), id)
  const res = db.prepare(`UPDATE project SET ${parts.join(', ')} WHERE id = ?`).run(...values)
  return Number(res.changes ?? 0) > 0
}

export function getProjectSummary(projectId: string): ProjectSummary {
  const db = getDb()
  const active = effectiveCondition('t', 'active')
  const count = (sql: string): number => {
    const row = db.prepare(sql).get(projectId) as { n: number } | undefined
    return Number(row?.n ?? 0)
  }
  return {
    taskCount: count(
      `SELECT COUNT(*) AS n FROM project_task t WHERE t.project_id = ? AND ${active}`
    ),
    completedCount: count(
      `SELECT COUNT(*) AS n FROM project_task t WHERE t.project_id = ? AND ${active} AND t.status = 'completed'`
    ),
    promptCount: count(
      `SELECT COUNT(*) AS n FROM project_prompt p
       WHERE p.project_id = ? AND p.is_deleted = 0
         AND EXISTS (SELECT 1 FROM project_task t WHERE t.id = p.task_id AND t.is_deleted = 0)`
    ),
    moduleCount: count(
      `SELECT COUNT(*) AS n FROM project_module m WHERE m.project_id = ? AND m.is_deleted = 0`
    )
  }
}

// ——— 任务 ———

export function listTasks(
  params: {
    projectId?: string | null
    moduleId?: string | null
    view?: ProjectView
    limit?: number
  } = {}
): ProjectTask[] {
  const view = params.view ?? 'active'
  const limit =
    typeof params.limit === 'number' && Number.isFinite(params.limit) && params.limit >= 1
      ? Math.min(Math.trunc(params.limit), PROJECT_TASK_LIST_MAX_LIMIT)
      : PROJECT_TASK_LIST_LIMIT
  const where: string[] = [effectiveCondition('t', view)]
  const values: SQLInputValue[] = []
  if (params.projectId) {
    where.push('t.project_id = ?')
    values.push(params.projectId)
  }
  if (params.moduleId) {
    where.push('t.module_id = ?')
    values.push(params.moduleId)
  }
  const sql = `SELECT t.* FROM project_task t WHERE ${where.join(' AND ')} ORDER BY t.sort_order, t.id LIMIT ?`
  const rows = getDb()
    .prepare(sql)
    .all(...values, limit) as unknown as TaskRow[]
  return rows.map(toTask)
}

export function getTask(id: string): ProjectTask | null {
  const row = getDb().prepare('SELECT * FROM project_task WHERE id = ?').get(id) as
    TaskRow | undefined
  return row ? toTask(row) : null
}

export function createTask(draft: ProjectTaskDraft): ProjectTask {
  const t = now()
  const id = newProjectId('tsk')
  const seq = nextTaskSeq(draft.projectId)
  getDb()
    .prepare(
      `INSERT INTO project_task
       (id, project_id, module_id, title, description, kind, status, priority, progress,
        start_at, end_at, actual_start_at, actual_end_at, sort_order, seq,
        is_archived, archived_at, is_deleted, deleted_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, 0, NULL, ?, ?)`
    )
    .run(
      id,
      draft.projectId,
      draft.moduleId,
      draft.title,
      draft.description,
      draft.kind,
      draft.status,
      draft.priority,
      draft.progress,
      draft.startAt,
      draft.endAt,
      draft.actualStartAt,
      draft.actualEndAt,
      draft.sortOrder,
      seq,
      t,
      t
    )
  return getTask(id)!
}

/** 项目内序号：取同组 MAX + 1（未绑定项目的任务单独一组） */
function nextTaskSeq(projectId: string | null): number {
  const db = getDb()
  const row = (
    projectId
      ? db
          .prepare('SELECT COALESCE(MAX(seq), 0) AS m FROM project_task WHERE project_id = ?')
          .get(projectId)
      : db
          .prepare('SELECT COALESCE(MAX(seq), 0) AS m FROM project_task WHERE project_id IS NULL')
          .get()
  ) as { m: number } | undefined
  return Number(row?.m ?? 0) + 1
}

export function updateTask(id: string, patch: ProjectTaskPatch): ProjectTask | null {
  const current = getTask(id)
  if (!current) return null
  const built = buildUpdate(patch, TASK_COLUMNS)
  // 换项目时重排序号：目标项目取新号，源项目留空号（编号只增不减）
  const targetProject = patch.projectId !== undefined ? patch.projectId : current.projectId
  const moved = targetProject !== current.projectId
  if (!built && !moved) return current
  const sets: string[] = built ? [built.sql] : []
  const values: SQLInputValue[] = built ? [...built.values] : []
  if (moved) {
    sets.push('seq = ?')
    values.push(nextTaskSeq(targetProject))
  }
  const res = getDb()
    .prepare(`UPDATE project_task SET ${sets.join(', ')} WHERE id = ?`)
    .run(...values, id)
  return Number(res.changes ?? 0) > 0 ? getTask(id) : null
}

export function setTaskFlags(id: string, patch: ProjectFlagsPatch): boolean {
  const db = getDb()
  if (patch.purge) {
    return withTransaction(() => {
      const row = db.prepare('SELECT is_deleted FROM project_task WHERE id = ?').get(id) as
        { is_deleted: number } | undefined
      if (!row || !row.is_deleted) return false
      db.prepare('DELETE FROM project_prompt WHERE task_id = ?').run(id)
      db.prepare('DELETE FROM project_task WHERE id = ?').run(id)
      return true
    })
  }
  const parts: string[] = []
  const values: SQLInputValue[] = []
  if (patch.archived !== undefined) {
    parts.push('is_archived = ?', 'archived_at = ?')
    values.push(patch.archived ? 1 : 0, patch.archived ? now() : null)
  }
  if (patch.deleted !== undefined) {
    parts.push('is_deleted = ?', 'deleted_at = ?')
    values.push(patch.deleted ? 1 : 0, patch.deleted ? now() : null)
  }
  if (!parts.length) return false
  parts.push('updated_at = ?')
  values.push(now(), id)
  const res = db.prepare(`UPDATE project_task SET ${parts.join(', ')} WHERE id = ?`).run(...values)
  return Number(res.changes ?? 0) > 0
}

// ——— 模块 ———

export function listModules(params: ListModulesParams = {}): ProjectModule[] {
  const cond = params.includeDeleted ? '1 = 1' : 'm.is_deleted = 0'
  const sql = params.projectId
    ? `SELECT m.* FROM project_module m WHERE m.project_id = ? AND ${cond} ORDER BY m.sort_order, m.id`
    : `SELECT m.* FROM project_module m WHERE ${cond} ORDER BY m.project_id, m.sort_order, m.id`
  const rows = (params.projectId
    ? getDb().prepare(sql).all(params.projectId)
    : getDb().prepare(sql).all()) as unknown as ModuleRow[]
  return rows.map(toModule)
}

export function getModule(id: string): ProjectModule | null {
  const row = getDb().prepare('SELECT * FROM project_module WHERE id = ?').get(id) as
    ModuleRow | undefined
  return row ? toModule(row) : null
}

export function createModule(draft: ProjectModuleDraft): ProjectModule {
  const t = now()
  const id = newProjectId('mod')
  getDb()
    .prepare(
      `INSERT INTO project_module
       (id, project_id, name, color, sort_order, is_deleted, deleted_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, NULL, ?, ?)`
    )
    .run(id, draft.projectId, draft.name, draft.color, draft.sortOrder, t, t)
  return getModule(id)!
}

export function updateModule(id: string, patch: ProjectModulePatch): ProjectModule | null {
  const built = buildUpdate(patch, MODULE_COLUMNS)
  if (!built) return getModule(id)
  const res = getDb()
    .prepare(`UPDATE project_module SET ${built.sql} WHERE id = ?`)
    .run(...built.values, id)
  return Number(res.changes ?? 0) > 0 ? getModule(id) : null
}

/** 模块软删除：任务上的 module_id 不清理，查询侧判断模块存活 */
export function deleteModule(id: string): boolean {
  const res = getDb()
    .prepare(
      'UPDATE project_module SET is_deleted = 1, deleted_at = ?, updated_at = ? WHERE id = ? AND is_deleted = 0'
    )
    .run(now(), now(), id)
  return Number(res.changes ?? 0) > 0
}

// ——— 提示词（直接挂任务） ———

export function listPrompts(params: ListPromptsParams = {}): ProjectPrompt[] {
  const view = params.view ?? 'active'
  const where: string[] = [view === 'trash' ? 'p.is_deleted = 1' : 'p.is_deleted = 0']
  const values: SQLInputValue[] = []
  if (params.taskId) {
    where.push('p.task_id = ?')
    values.push(params.taskId)
  }
  if (params.projectId) {
    where.push('p.project_id = ?')
    values.push(params.projectId)
  }
  // 父任务软删除后，其提示词不进入 active 列表；回收站里也随任务一起恢复
  where.push('COALESCE(t.is_deleted, 0) = 0')
  const sql =
    view === 'trash'
      ? `SELECT p.*, t.title AS task_title
       FROM project_prompt p
       LEFT JOIN project_task t ON t.id = p.task_id
       WHERE ${where.join(' AND ')}
       ORDER BY p.is_completed ASC, p.deleted_at DESC, p.sort_order, p.created_at, p.id`
      : `SELECT p.*
       FROM project_prompt p
       LEFT JOIN project_task t ON t.id = p.task_id
       WHERE ${where.join(' AND ')}
       ORDER BY p.is_completed ASC, p.sort_order, p.created_at, p.id`
  const rows = getDb()
    .prepare(sql)
    .all(...values) as unknown as PromptRow[]
  return rows.map(toPrompt)
}

export function getPrompt(id: string): ProjectPrompt | null {
  const row = getDb().prepare('SELECT * FROM project_prompt WHERE id = ?').get(id) as
    PromptRow | undefined
  return row ? toPrompt(row) : null
}

/** 创建提示词：project_id 由任务带出，任务不存在直接返回 null（IPC 层给错误提示） */
export function createPrompt(draft: ProjectPromptDraft): ProjectPrompt | null {
  const task = getDb()
    .prepare('SELECT project_id FROM project_task WHERE id = ?')
    .get(draft.taskId) as { project_id: string | null } | undefined
  if (!task) return null
  const t = now()
  const id = newProjectId('prm')
  getDb()
    .prepare(
      `INSERT INTO project_prompt
       (id, task_id, project_id, title, content, type, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      id,
      draft.taskId,
      task.project_id,
      draft.title,
      draft.content,
      draft.type,
      draft.sortOrder,
      t,
      t
    )
  return getPrompt(id)
}

export function updatePrompt(id: string, patch: ProjectPromptPatch): ProjectPrompt | null {
  const built = buildUpdate(patch, PROMPT_COLUMNS)
  if (!built) return getPrompt(id)
  const res = getDb()
    .prepare(`UPDATE project_prompt SET ${built.sql} WHERE id = ?`)
    .run(...built.values, id)
  return Number(res.changes ?? 0) > 0 ? getPrompt(id) : null
}

/** 软删除：移入提示词回收站；已删除的行重复删除视为成功（幂等） */
export function deletePrompt(id: string): boolean {
  const t = now()
  const res = getDb()
    .prepare(
      `UPDATE project_prompt SET is_deleted = 1, deleted_at = ?, updated_at = ?
       WHERE id = ? AND is_deleted = 0`
    )
    .run(t, t, id)
  if (Number(res.changes ?? 0) > 0) return true
  const row = getDb().prepare('SELECT is_deleted FROM project_prompt WHERE id = ?').get(id) as
    { is_deleted: number } | undefined
  return !!row && row.is_deleted === 1
}

/** 提示词回收站：恢复 / 彻底删除（purge 仅回收站内放行） */
export function setPromptFlags(id: string, patch: PromptFlagsPatch): boolean {
  const db = getDb()
  if (patch.purge) {
    const row = db.prepare('SELECT is_deleted FROM project_prompt WHERE id = ?').get(id) as
      { is_deleted: number } | undefined
    if (!row || !row.is_deleted) return false
    const res = db.prepare('DELETE FROM project_prompt WHERE id = ?').run(id)
    return Number(res.changes ?? 0) > 0
  }
  if (patch.deleted === undefined) return false
  const t = now()
  const res = db
    .prepare(
      `UPDATE project_prompt SET is_deleted = ?, deleted_at = ?, updated_at = ?
       WHERE id = ? AND is_deleted = ${patch.deleted ? 0 : 1}`
    )
    .run(patch.deleted ? 1 : 0, patch.deleted ? t : null, t, id)
  return Number(res.changes ?? 0) > 0
}

/** 任务列表「提示词统计」：按 task_id 聚合，只读；排除回收站与已删除任务 */
export function getPromptCounts(): Record<string, number> {
  const rows = getDb()
    .prepare(
      `SELECT p.task_id, COUNT(*) AS n
       FROM project_prompt p
       JOIN project_task t ON t.id = p.task_id
       WHERE p.is_deleted = 0 AND t.is_deleted = 0
       GROUP BY p.task_id`
    )
    .all() as unknown as { task_id: string; n: number }[]
  const out: Record<string, number> = {}
  for (const r of rows) out[r.task_id] = Number(r.n)
  return out
}

// ——— 资料库 ———

export function listAssets(
  params: { projectId?: string | null; publicOnly?: boolean; view?: ProjectView } = {}
): ProjectAsset[] {
  const view = params.view ?? 'active'
  const cond = effectiveCondition('a', view)
  const clauses = [cond]
  const values: SQLInputValue[] = []
  if (params.projectId) {
    clauses.push('a.project_id = ?')
    values.push(params.projectId)
  }
  if (params.publicOnly) clauses.push('a.project_id IS NULL')
  const rows = getDb()
    .prepare(
      `SELECT a.* FROM project_asset a WHERE ${clauses.join(' AND ')}
       ORDER BY a.sort_order, a.id`
    )
    .all(...values) as unknown as AssetRow[]
  return rows.map(toAsset)
}

export function getAsset(id: string): ProjectAsset | null {
  const row = getDb().prepare('SELECT * FROM project_asset WHERE id = ?').get(id) as
    AssetRow | undefined
  return row ? toAsset(row) : null
}

/** 按稳定 ID 批量取资料；不过滤视图，归档/软删除的资料仍可支撑旧引用显示与复制。 */
export function getAssetsByIds(ids: string[]): ProjectAsset[] {
  if (ids.length === 0) return []
  const placeholders = ids.map(() => '?').join(',')
  const rows = getDb()
    .prepare(`SELECT * FROM project_asset WHERE id IN (${placeholders}) ORDER BY id`)
    .all(...ids) as unknown as AssetRow[]
  return rows.map(toAsset)
}

export function createAsset(draft: ProjectAssetDraft): ProjectAsset {
  const t = now()
  const id = newProjectId('ast')
  getDb()
    .prepare(
      `INSERT INTO project_asset
       (id, project_id, label, category, content, note, sort_order, use_count,
        is_archived, archived_at, is_deleted, deleted_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, NULL, 0, NULL, ?, ?)`
    )
    .run(
      id,
      draft.projectId,
      draft.label,
      draft.category,
      draft.content,
      draft.note,
      draft.sortOrder,
      t,
      t
    )
  return getAsset(id)!
}

export function updateAsset(id: string, patch: ProjectAssetPatch): ProjectAsset | null {
  const built = buildUpdate(patch, ASSET_COLUMNS)
  if (!built) return getAsset(id)
  const res = getDb()
    .prepare(`UPDATE project_asset SET ${built.sql} WHERE id = ?`)
    .run(...built.values, id)
  return Number(res.changes ?? 0) > 0 ? getAsset(id) : null
}

/** @ 提及插入后累加使用次数（热度排序用，失败不影响编辑） */
export function bumpAssetUseCount(id: string): void {
  getDb().prepare('UPDATE project_asset SET use_count = use_count + 1 WHERE id = ?').run(id)
}

/** 资料删除走软删除（进回收站）；purge 由 IPC 层校验后物理删除 */
export function setAssetFlags(id: string, patch: ProjectFlagsPatch): boolean {
  const db = getDb()
  if (patch.purge) {
    const row = db.prepare('SELECT is_deleted FROM project_asset WHERE id = ?').get(id) as
      { is_deleted: number } | undefined
    if (!row || !row.is_deleted) return false
    db.prepare('DELETE FROM project_asset WHERE id = ?').run(id)
    return true
  }
  const parts: string[] = []
  const values: SQLInputValue[] = []
  if (patch.archived !== undefined) {
    parts.push('is_archived = ?', 'archived_at = ?')
    values.push(patch.archived ? 1 : 0, patch.archived ? now() : null)
  }
  if (patch.deleted !== undefined) {
    parts.push('is_deleted = ?', 'deleted_at = ?')
    values.push(patch.deleted ? 1 : 0, patch.deleted ? now() : null)
  }
  if (!parts.length) return false
  parts.push('updated_at = ?')
  values.push(now(), id)
  const res = db.prepare(`UPDATE project_asset SET ${parts.join(', ')} WHERE id = ?`).run(...values)
  return Number(res.changes ?? 0) > 0
}
