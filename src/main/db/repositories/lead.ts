/**
 * 项目线索仓储（project_lead 单表）+ 项目字典读取（project_dict）。
 *
 * 约定与 project / todo 仓储一致：
 *  - 值参数全部绑定；列名只来自代码常量，不接受客户端字符串。
 *  - camelCase ↔ snake_case 转换集中在本文件；软删除打标记，purge 只对已删除行放行。
 *  - 「转为任务」在同一事务内真实插入 project_task 并回写线索状态，
 *    不复用前端草稿，优先级按 LEAD_PRIORITY_TO_TASK 映射。
 */
import type { SQLInputValue } from 'node:sqlite'
import { getDb } from '../connection'
import { withTransaction } from '../transaction'
import { mlog } from '../../utils/logger'
import { createTask, newProjectId } from './project'
import { LEAD_STATUSES, LEAD_PRIORITY_TO_TASK } from '../../../shared/types/lead'
import type {
  ProjectLead,
  LeadDraft,
  LeadPatch,
  LeadStatus,
  LeadSource,
  LeadPriority,
  LeadStats,
  LeadView,
  LeadConvertResult,
  ProjectDictItem,
  ProjectDictType
} from '../../../shared/types/lead'

function now(): number {
  return Date.now()
}

type LeadRow = {
  id: string
  project_id: string | null
  title: string
  note: string
  source: string
  status: string
  priority: string
  converted_task_id: string | null
  converted_at: number | null
  sort_order: number
  is_deleted: number
  deleted_at: number | null
  created_at: number
  updated_at: number
}

type DictRow = {
  type: string
  code: string
  label: string
  icon: string | null
  sort_order: number
  builtin: number
  customized: number
  created_at: number
  updated_at: number
}

function toLead(r: LeadRow): ProjectLead {
  return {
    id: r.id,
    projectId: r.project_id,
    title: r.title,
    note: r.note,
    source: r.source as LeadSource,
    status: r.status as LeadStatus,
    priority: r.priority as LeadPriority,
    convertedTaskId: r.converted_task_id,
    convertedAt: r.converted_at,
    sortOrder: r.sort_order,
    isDeleted: !!r.is_deleted,
    deletedAt: r.deleted_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }
}

function toDict(r: DictRow): ProjectDictItem {
  return {
    type: r.type as ProjectDictType,
    code: r.code,
    label: r.label,
    icon: r.icon,
    sortOrder: r.sort_order,
    builtin: !!r.builtin,
    customized: !!r.customized,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }
}

const LEAD_COLUMNS: Readonly<Record<keyof LeadDraft & string, string>> = {
  projectId: 'project_id',
  title: 'title',
  note: 'note',
  source: 'source',
  status: 'status',
  priority: 'priority',
  sortOrder: 'sort_order'
}

/** 动态 UPDATE：只拼 `col = ?`，值全部参数绑定 */
function buildUpdate(patch: LeadPatch): { sql: string; values: SQLInputValue[] } | null {
  const parts: string[] = []
  const values: SQLInputValue[] = []
  for (const key of Object.keys(LEAD_COLUMNS) as (keyof LeadDraft & string)[]) {
    if (!(key in patch)) continue
    const value = patch[key]
    if (value === undefined) continue
    parts.push(`${LEAD_COLUMNS[key]} = ?`)
    values.push(value === null ? null : (value as SQLInputValue))
  }
  if (!parts.length) return null
  parts.push('updated_at = ?')
  values.push(now())
  return { sql: parts.join(', '), values }
}

// ——— 查询 ———

export function listLeads(
  params: { projectId?: string | null; view?: LeadView; status?: LeadStatus } = {}
): ProjectLead[] {
  const db = getDb()
  const where: string[] = []
  const args: SQLInputValue[] = []
  const view = params.view ?? 'active'
  where.push(view === 'trash' ? 'is_deleted = 1' : 'is_deleted = 0')
  if (params.projectId !== undefined) {
    if (params.projectId === null) where.push('project_id IS NULL')
    else {
      where.push('project_id = ?')
      args.push(params.projectId)
    }
  }
  if (params.status) {
    where.push('status = ?')
    args.push(params.status)
  }
  const rows = db
    .prepare(
      `SELECT * FROM project_lead WHERE ${where.join(' AND ')}
       ORDER BY sort_order, created_at DESC, id`
    )
    .all(...args) as unknown as LeadRow[]
  return rows.map(toLead)
}

export function getLead(id: string): ProjectLead | null {
  const row = getDb().prepare('SELECT * FROM project_lead WHERE id = ?').get(id) as
    | LeadRow
    | undefined
  return row ? toLead(row) : null
}

// ——— 写入 ———

export function createLead(draft: LeadDraft): ProjectLead {
  const t = now()
  const id = newProjectId('led')
  getDb()
    .prepare(
      `INSERT INTO project_lead
       (id, project_id, title, note, source, status, priority,
        converted_task_id, converted_at, sort_order,
        is_deleted, deleted_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, 0, NULL, ?, ?)`
    )
    .run(
      id,
      draft.projectId,
      draft.title,
      draft.note,
      draft.source,
      draft.status,
      draft.priority,
      draft.sortOrder,
      t,
      t
    )
  mlog('lead', `记录线索 ${id} · ${draft.title}`)
  return getLead(id)!
}

export function updateLead(id: string, patch: LeadPatch): ProjectLead | null {
  const built = buildUpdate(patch)
  if (!built) return getLead(id)
  const res = getDb()
    .prepare(`UPDATE project_lead SET ${built.sql} WHERE id = ?`)
    .run(...built.values, id)
  if (!res.changes) return null
  return getLead(id)
}

export function setLeadDeleted(id: string, deleted: boolean): boolean {
  const t = now()
  const res = getDb()
    .prepare(
      `UPDATE project_lead
       SET is_deleted = ?, deleted_at = ?, updated_at = ?
       WHERE id = ?${deleted ? '' : ' AND is_deleted = 1'}`
    )
    .run(deleted ? 1 : 0, deleted ? t : null, t, id)
  return res.changes > 0
}

export function purgeLead(id: string): boolean {
  const res = getDb().prepare('DELETE FROM project_lead WHERE id = ? AND is_deleted = 1').run(id)
  return res.changes > 0
}

/** 项目线索统计：转化率 = 已转化 / 全部（不含回收站） */
export function getLeadStats(projectId?: string | null): LeadStats {
  const leads = listLeads({ projectId })
  const byStatus: Record<LeadStatus, number> = {
    new: 0,
    following: 0,
    converted: 0,
    dropped: 0
  }
  for (const l of leads) {
    if (LEAD_STATUSES.includes(l.status)) byStatus[l.status]++
  }
  const total = leads.length
  const converted = byStatus.converted
  return {
    total,
    byStatus,
    converted,
    conversionRate: total ? Math.round((converted / total) * 100) : 0
  }
}

/**
 * 线索转为任务：事务内真实创建 project_task，并把线索状态改为 converted。
 * 已转化 / 回收站内的线索拒绝，避免重复建任务。
 */
export function convertLead(id: string): LeadConvertResult {
  const lead = getLead(id)
  if (!lead) return { ok: false, error: '线索不存在' }
  if (lead.isDeleted) return { ok: false, error: '回收站中的线索不能转为任务' }
  if (lead.status === 'converted') return { ok: false, error: '该线索已转为任务' }

  let taskId = ''
  withTransaction(() => {
    const task = createTask({
      projectId: lead.projectId,
      moduleId: null,
      title: lead.title,
      description: lead.note,
      kind: 'task',
      status: 'pending',
      priority: LEAD_PRIORITY_TO_TASK[lead.priority],
      progress: 0,
      startAt: null,
      endAt: null,
      actualStartAt: null,
      actualEndAt: null,
      sortOrder: lead.sortOrder
    })
    taskId = task.id
    const t = now()
    getDb()
      .prepare(
        `UPDATE project_lead
         SET status = 'converted', converted_task_id = ?, converted_at = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(taskId, t, t, id)
  })
  mlog('lead', `线索 ${id} 转为任务 ${taskId}`)
  return { ok: true, lead: getLead(id)!, taskId }
}

// ——— 字典读取（分类 / 标记） ———

export function listProjectDicts(types?: ProjectDictType[]): ProjectDictItem[] {
  const db = getDb()
  const rows = (
    types && types.length
      ? db
          .prepare(
            `SELECT * FROM project_dict
             WHERE type IN (${types.map(() => '?').join(',')})
             ORDER BY type, sort_order, code`
          )
          .all(...(types as SQLInputValue[]))
      : db.prepare('SELECT * FROM project_dict ORDER BY type, sort_order, code').all()
  ) as unknown as DictRow[]
  return rows.map(toDict)
}
