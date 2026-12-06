import type { SQLInputValue } from 'node:sqlite'
import { getDb } from '../connection'
import { withTransaction } from '../transaction'
import { mlog } from '../../utils/logger'
import type {
  Project,
  ProjectTask,
  WorkItem,
  WorkItemChange,
  ProjectAsset,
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
  ProjectFlagsPatch,
  ProjectView,
  ProjectSummary
} from '../../../shared/types/project'

/**
 * 项目与工作管理仓储（project_* 七张表）。
 *
 * 约定：
 *  - 所有值参数绑定，表名/列名只来自代码常量，不接受客户端字符串。
 *  - 领域对象 camelCase ↔ 数据库 snake_case，转换集中在本文件。
 *  - 软删除：is_deleted / is_archived 只打标记；上级状态通过查询时 EXISTS 判断，
 *    不批量改写子记录，保证恢复父级时子项原有状态不被覆盖。
 *  - project_change 无独立删除标记，生命周期跟随所属工作项。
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
  status: string
  description: string
  start_at: number | null
  end_at: number | null
  actual_start_at: number | null
  actual_end_at: number | null
}

type TaskRow = BaseRow & {
  project_id: string | null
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

type WorkItemRow = TaskRow & {
  task_id: string | null
  prompt: string
}

type ChangeRow = {
  id: string
  work_item_id: string
  title: string
  content: string
  type: string
  sort_order: number
  created_at: number
  updated_at: number
}

type AssetRow = BaseRow & {
  project_id: string | null
  label: string
  category: string
  ref_path: string
  ref_line_start: number | null
  ref_line_end: number | null
  note: string
  tags_json: string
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
    title: r.title,
    description: r.description,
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

function toWorkItem(r: WorkItemRow): WorkItem {
  return {
    ...toTask(r as TaskRow),
    taskId: r.task_id,
    prompt: r.prompt
  }
}

function toChange(r: ChangeRow): WorkItemChange {
  return {
    id: r.id,
    workItemId: r.work_item_id,
    title: r.title,
    content: r.content,
    type: r.type as WorkItemChange['type'],
    sortOrder: r.sort_order,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }
}

function toAsset(r: AssetRow): ProjectAsset {
  return {
    id: r.id,
    projectId: r.project_id,
    label: r.label,
    category: r.category as ProjectAsset['category'],
    refPath: r.ref_path,
    refLineStart: r.ref_line_start,
    refLineEnd: r.ref_line_end,
    note: r.note,
    tags: parseTags(r.tags_json),
    sortOrder: r.sort_order,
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
  title: 'title',
  description: 'description',
  status: 'status',
  priority: 'priority',
  progress: 'progress',
  startAt: 'start_at',
  endAt: 'end_at',
  actualStartAt: 'actual_start_at',
  actualEndAt: 'actual_end_at',
  sortOrder: 'sort_order'
}

const WORK_ITEM_COLUMNS: Readonly<Record<keyof WorkItemDraft & string, string>> = {
  ...TASK_COLUMNS,
  taskId: 'task_id',
  prompt: 'prompt'
}

const CHANGE_COLUMNS: Readonly<Record<keyof WorkItemChangeDraft & string, string>> = {
  title: 'title',
  content: 'content',
  type: 'type',
  sortOrder: 'sort_order'
}

const ASSET_COLUMNS: Readonly<Record<keyof ProjectAssetDraft & string, string>> = {
  projectId: 'project_id',
  label: 'label',
  category: 'category',
  refPath: 'ref_path',
  refLineStart: 'ref_line_start',
  refLineEnd: 'ref_line_end',
  note: 'note',
  tags: 'tags_json',
  sortOrder: 'sort_order'
}

// ——— 项目 ———

export function listProjects(view: ProjectView = 'active'): Project[] {
  const db = getDb()
  const rows = db
    .prepare(`SELECT * FROM project WHERE ${projectCondition('project', view)} ORDER BY sort_order, id`)
    .all() as unknown as ProjectRow[]
  return rows.map(toProject)
}

export function getProject(id: string): Project | null {
  const row = getDb().prepare('SELECT * FROM project WHERE id = ?').get(id) as
    | ProjectRow
    | undefined
  return row ? toProject(row) : null
}

export function createProject(draft: ProjectDraft): Project {
  const t = now()
  const id = newProjectId('prj')
  getDb()
    .prepare(
      `INSERT INTO project
       (id, name, kind, root_path, category, tags_json, color, status, description,
        start_at, end_at, actual_start_at, actual_end_at, sort_order,
        is_archived, archived_at, is_deleted, deleted_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, 0, NULL, ?, ?)`
    )
    .run(
      id,
      draft.name,
      draft.kind,
      draft.rootPath,
      draft.category,
      JSON.stringify(draft.tags ?? []),
      draft.color,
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
        | { is_deleted: number }
        | undefined
      if (!row || !row.is_deleted) return false
      // 彻底删除：连带物理清除该项目下的子记录（个人使用，不留孤儿）
      db.prepare('DELETE FROM project_change WHERE work_item_id IN (SELECT id FROM project_work_item WHERE project_id = ?)').run(id)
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
  const taskRow = db
    .prepare(`SELECT COUNT(*) AS n FROM project_task t WHERE t.project_id = ? AND ${active}`)
    .get(projectId) as { n: number } | undefined
  const wiActive = effectiveCondition('w', 'active')
  const wiRow = db
    .prepare(`SELECT COUNT(*) AS n FROM project_work_item w WHERE w.project_id = ? AND ${wiActive}`)
    .get(projectId) as { n: number } | undefined
  const doneRow = db
    .prepare(
      `SELECT COUNT(*) AS n FROM project_work_item w
       WHERE w.project_id = ? AND ${wiActive} AND w.status = 'completed'`
    )
    .get(projectId) as { n: number } | undefined
  return {
    taskCount: Number(taskRow?.n ?? 0),
    workItemCount: Number(wiRow?.n ?? 0),
    completedCount: Number(doneRow?.n ?? 0)
  }
}

// ——— 任务 ———

export function listTasks(params: { projectId?: string | null; view?: ProjectView } = {}): ProjectTask[] {
  const view = params.view ?? 'active'
  const cond = effectiveCondition('t', view)
  const sql = params.projectId
    ? `SELECT t.* FROM project_task t WHERE t.project_id = ? AND ${cond} ORDER BY t.sort_order, t.id`
    : `SELECT t.* FROM project_task t WHERE ${cond} ORDER BY t.sort_order, t.id`
  const rows = (
    params.projectId
      ? getDb().prepare(sql).all(params.projectId)
      : getDb().prepare(sql).all()
  ) as unknown as TaskRow[]
  return rows.map(toTask)
}

export function getTask(id: string): ProjectTask | null {
  const row = getDb().prepare('SELECT * FROM project_task WHERE id = ?').get(id) as
    | TaskRow
    | undefined
  return row ? toTask(row) : null
}

export function createTask(draft: ProjectTaskDraft): ProjectTask {
  const t = now()
  const id = newProjectId('tsk')
  getDb()
    .prepare(
      `INSERT INTO project_task
       (id, project_id, title, description, status, priority, progress,
        start_at, end_at, actual_start_at, actual_end_at, sort_order,
        is_archived, archived_at, is_deleted, deleted_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, 0, NULL, ?, ?)`
    )
    .run(
      id,
      draft.projectId,
      draft.title,
      draft.description,
      draft.status,
      draft.priority,
      draft.progress,
      draft.startAt,
      draft.endAt,
      draft.actualStartAt,
      draft.actualEndAt,
      draft.sortOrder,
      t,
      t
    )
  return getTask(id)!
}

export function updateTask(id: string, patch: ProjectTaskPatch): ProjectTask | null {
  const built = buildUpdate(patch, TASK_COLUMNS)
  if (!built) return getTask(id)
  const res = getDb()
    .prepare(`UPDATE project_task SET ${built.sql} WHERE id = ?`)
    .run(...built.values, id)
  return Number(res.changes ?? 0) > 0 ? getTask(id) : null
}

export function setTaskFlags(id: string, patch: ProjectFlagsPatch): boolean {
  const db = getDb()
  if (patch.purge) {
    return withTransaction(() => {
      const row = db.prepare('SELECT is_deleted FROM project_task WHERE id = ?').get(id) as
        | { is_deleted: number }
        | undefined
      if (!row || !row.is_deleted) return false
      db.prepare('DELETE FROM project_change WHERE work_item_id IN (SELECT id FROM project_work_item WHERE task_id = ?)').run(id)
      db.prepare('DELETE FROM project_work_item WHERE task_id = ?').run(id)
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

// ——— 工作项 ———

/** 工作项还要判断 task 上级：task_id 非空时不得指向已删除 / 已归档的任务 */
function workItemCondition(alias: string, view: ProjectView): string {
  const base = effectiveCondition(alias, view)
  if (view === 'trash') return base
  return `${base} AND NOT EXISTS (SELECT 1 FROM project_task k WHERE k.id = ${alias}.task_id
    AND (k.is_deleted = 1 OR k.is_archived = 1))`
}

export function listWorkItems(
  params: { projectId?: string | null; taskId?: string | null; view?: ProjectView } = {}
): WorkItem[] {
  const view = params.view ?? 'active'
  const cond = workItemCondition('w', view)
  const clauses = [cond]
  const values: SQLInputValue[] = []
  if (params.projectId) {
    clauses.push('w.project_id = ?')
    values.push(params.projectId)
  }
  if (params.taskId) {
    clauses.push('w.task_id = ?')
    values.push(params.taskId)
  }
  const rows = getDb()
    .prepare(
      `SELECT w.* FROM project_work_item w WHERE ${clauses.join(' AND ')}
       ORDER BY w.sort_order, w.id`
    )
    .all(...values) as unknown as WorkItemRow[]
  return rows.map(toWorkItem)
}

export function getWorkItem(id: string): WorkItem | null {
  const row = getDb().prepare('SELECT * FROM project_work_item WHERE id = ?').get(id) as
    | WorkItemRow
    | undefined
  return row ? toWorkItem(row) : null
}

export function createWorkItem(draft: WorkItemDraft): WorkItem {
  const t = now()
  const id = newProjectId('wki')
  getDb()
    .prepare(
      `INSERT INTO project_work_item
       (id, project_id, task_id, title, description, prompt, status, priority, progress,
        start_at, end_at, actual_start_at, actual_end_at, sort_order,
        is_archived, archived_at, is_deleted, deleted_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, 0, NULL, ?, ?)`
    )
    .run(
      id,
      draft.projectId,
      draft.taskId,
      draft.title,
      draft.description,
      draft.prompt,
      draft.status,
      draft.priority,
      draft.progress,
      draft.startAt,
      draft.endAt,
      draft.actualStartAt,
      draft.actualEndAt,
      draft.sortOrder,
      t,
      t
    )
  return getWorkItem(id)!
}

export function updateWorkItem(id: string, patch: WorkItemPatch): WorkItem | null {
  const built = buildUpdate(patch, WORK_ITEM_COLUMNS)
  if (!built) return getWorkItem(id)
  const res = getDb()
    .prepare(`UPDATE project_work_item SET ${built.sql} WHERE id = ?`)
    .run(...built.values, id)
  return Number(res.changes ?? 0) > 0 ? getWorkItem(id) : null
}

export function setWorkItemFlags(id: string, patch: ProjectFlagsPatch): boolean {
  const db = getDb()
  if (patch.purge) {
    return withTransaction(() => {
      const row = db.prepare('SELECT is_deleted FROM project_work_item WHERE id = ?').get(id) as
        | { is_deleted: number }
        | undefined
      if (!row || !row.is_deleted) return false
      db.prepare('DELETE FROM project_change WHERE work_item_id = ?').run(id)
      db.prepare('DELETE FROM project_work_item WHERE id = ?').run(id)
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
  const res = db
    .prepare(`UPDATE project_work_item SET ${parts.join(', ')} WHERE id = ?`)
    .run(...values)
  return Number(res.changes ?? 0) > 0
}

// ——— 重要变更 ———

export function listChanges(workItemId: string): WorkItemChange[] {
  const cond = workItemCondition('w', 'active')
  const rows = getDb()
    .prepare(
      `SELECT c.* FROM project_change c
       JOIN project_work_item w ON w.id = c.work_item_id
       WHERE c.work_item_id = ? AND ${cond}
       ORDER BY c.sort_order, c.id`
    )
    .all(workItemId) as unknown as ChangeRow[]
  return rows.map(toChange)
}

/** 任务列表「提示词统计」用：按工作项聚合重要变更条数，只读、不建表 */
export function getChangeCounts(): Record<string, number> {
  const rows = getDb()
    .prepare('SELECT work_item_id, COUNT(*) AS n FROM project_change GROUP BY work_item_id')
    .all() as unknown as { work_item_id: string; n: number }[]
  const out: Record<string, number> = {}
  for (const r of rows) out[r.work_item_id] = Number(r.n) || 0
  return out
}

export function createChange(workItemId: string, draft: WorkItemChangeDraft): WorkItemChange | null {
  if (!getWorkItem(workItemId)) return null
  const t = now()
  const id = newProjectId('chg')
  getDb()
    .prepare(
      `INSERT INTO project_change
       (id, work_item_id, title, content, type, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(id, workItemId, draft.title, draft.content, draft.type, draft.sortOrder, t, t)
  return getChange(id)
}

export function getChange(id: string): WorkItemChange | null {
  const row = getDb().prepare('SELECT * FROM project_change WHERE id = ?').get(id) as
    | ChangeRow
    | undefined
  return row ? toChange(row) : null
}

export function updateChange(id: string, patch: WorkItemChangePatch): WorkItemChange | null {
  const built = buildUpdate(patch, CHANGE_COLUMNS)
  if (!built) return getChange(id)
  const res = getDb()
    .prepare(`UPDATE project_change SET ${built.sql} WHERE id = ?`)
    .run(...built.values, id)
  return Number(res.changes ?? 0) > 0 ? getChange(id) : null
}

export function deleteChange(id: string): boolean {
  const res = getDb().prepare('DELETE FROM project_change WHERE id = ?').run(id)
  return Number(res.changes ?? 0) > 0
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
    | AssetRow
    | undefined
  return row ? toAsset(row) : null
}

export function createAsset(draft: ProjectAssetDraft): ProjectAsset {
  const t = now()
  const id = newProjectId('ast')
  getDb()
    .prepare(
      `INSERT INTO project_asset
       (id, project_id, label, category, ref_path, ref_line_start, ref_line_end, note,
        tags_json, sort_order, is_archived, archived_at, is_deleted, deleted_at,
        created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, 0, NULL, ?, ?)`
    )
    .run(
      id,
      draft.projectId,
      draft.label,
      draft.category,
      draft.refPath,
      draft.refLineStart,
      draft.refLineEnd,
      draft.note,
      JSON.stringify(draft.tags),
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

/** 资料删除走软删除（进回收站）；purge 由 IPC 层校验后物理删除 */
export function setAssetFlags(id: string, patch: ProjectFlagsPatch): boolean {
  const db = getDb()
  if (patch.purge) {
    const row = db.prepare('SELECT is_deleted FROM project_asset WHERE id = ?').get(id) as
      | { is_deleted: number }
      | undefined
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
