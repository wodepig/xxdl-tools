import { ipcMain } from 'electron'
import {
  LEAD_IPC,
  LEAD_SOURCES,
  LEAD_STATUSES,
  LEAD_PRIORITIES,
  LEAD_VIEWS
} from '../../shared/types/lead'
import type {
  LeadDraft,
  LeadPatch,
  LeadView,
  LeadStatus,
  LeadSource,
  LeadPriority
} from '../../shared/types/lead'
import {
  listLeads,
  createLead,
  updateLead,
  setLeadDeleted,
  purgeLead,
  convertLead,
  getLeadStats
} from '../db/repositories/lead'
import { isObj, str } from '../utils/ipc-guard'
import { mlog } from '../utils/logger'

/**
 * 项目线索 IPC：逐字段白名单校验，id / 时间戳 / 软删除标记 / 转化结果
 * 都不接受客户端写入。所有 handler 返回结构化结果，异常不外抛。
 */

const TITLE_MAX = 200
const NOTE_MAX = 20_000

function oneOf<T extends readonly string[]>(v: unknown, list: T): v is T[number] {
  return typeof v === 'string' && (list as readonly string[]).includes(v)
}
function isInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v)
}
function title(v: unknown): string | null {
  const s = str(v).trim()
  return s.length > 0 && s.length <= TITLE_MAX ? s : null
}
function note(v: unknown): string | null {
  const s = str(v)
  return s.length <= NOTE_MAX ? s : null
}
function optEnum<T extends readonly string[]>(v: unknown, list: T): T[number] | undefined | null {
  if (v === undefined) return undefined
  if (oneOf(v, list)) return v
  return null
}
function optProjectId(v: unknown): string | null | undefined {
  if (v === undefined) return undefined
  if (v === null || v === '') return null
  const s = str(v).trim()
  return s.length > 0 && s.length <= 200 ? s : undefined
}
function optSort(v: unknown): number | undefined {
  if (v === undefined) return undefined
  return isInt(v) && v >= 0 && v <= 1_000_000 ? v : undefined
}
function idOf(v: unknown): string | null {
  const s = str(v).trim()
  return s.length > 0 && s.length <= 200 ? s : null
}

function parseDraft(raw: unknown): LeadDraft | null {
  if (!isObj(raw)) return null
  const t = title(raw.title)
  if (t === null) return null
  const n = raw.note === undefined ? '' : note(raw.note)
  if (n === null) return null
  const source = optEnum(raw.source, LEAD_SOURCES)
  if (source === null) return null
  const status = optEnum(raw.status, LEAD_STATUSES)
  if (status === null) return null
  const priority = optEnum(raw.priority, LEAD_PRIORITIES)
  if (priority === null) return null
  const projectId = optProjectId(raw.projectId)
  if (projectId === undefined) return null
  const sortOrder = optSort(raw.sortOrder)
  if (sortOrder === undefined && raw.sortOrder !== undefined) return null
  return {
    projectId: projectId ?? null,
    title: t,
    note: n,
    source: (source ?? 'idea') as LeadSource,
    status: (status ?? 'new') as LeadStatus,
    priority: (priority ?? 'mid') as LeadPriority,
    sortOrder: sortOrder ?? 0
  }
}

function parsePatch(raw: unknown): LeadPatch | null {
  if (!isObj(raw)) return null
  const patch: LeadPatch = {}
  if (raw.title !== undefined) {
    const v = title(raw.title)
    if (v === null) return null
    patch.title = v
  }
  if (raw.note !== undefined) {
    const v = note(raw.note)
    if (v === null) return null
    patch.note = v
  }
  if (raw.source !== undefined) {
    const v = optEnum(raw.source, LEAD_SOURCES)
    if (v === undefined || v === null) return null
    patch.source = v as LeadSource
  }
  if (raw.status !== undefined) {
    const v = optEnum(raw.status, LEAD_STATUSES)
    if (v === undefined || v === null) return null
    patch.status = v as LeadStatus
  }
  if (raw.priority !== undefined) {
    const v = optEnum(raw.priority, LEAD_PRIORITIES)
    if (v === undefined || v === null) return null
    patch.priority = v as LeadPriority
  }
  if (raw.projectId !== undefined) {
    const v = optProjectId(raw.projectId)
    if (v === undefined) return null
    patch.projectId = v
  }
  if (raw.sortOrder !== undefined) {
    const v = optSort(raw.sortOrder)
    if (v === undefined) return null
    patch.sortOrder = v
  }
  return patch
}

function parseListParams(raw: unknown): {
  projectId?: string | null
  view?: LeadView
  status?: LeadStatus
} {
  if (!isObj(raw)) return {}
  const out: { projectId?: string | null; view?: LeadView; status?: LeadStatus } = {}
  if (raw.projectId !== undefined) {
    const v = optProjectId(raw.projectId)
    if (v !== undefined) out.projectId = v
  }
  if (oneOf(raw.view, LEAD_VIEWS)) out.view = raw.view as LeadView
  if (oneOf(raw.status, LEAD_STATUSES)) out.status = raw.status as LeadStatus
  return out
}

export function registerLeadHandlers(): void {
  ipcMain.handle(LEAD_IPC.LIST, (_e, raw: unknown) => {
    try {
      return listLeads(parseListParams(raw))
    } catch (e) {
      mlog('lead', `list 失败：${e instanceof Error ? e.message : String(e)}`)
      return []
    }
  })

  ipcMain.handle(LEAD_IPC.CREATE, (_e, raw: unknown) => {
    const draft = parseDraft(isObj(raw) ? raw.draft : null)
    if (!draft) return { ok: false, error: '线索内容不合法' }
    try {
      return { ok: true, item: createLead(draft) }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  })

  ipcMain.handle(LEAD_IPC.UPDATE, (_e, raw: unknown) => {
    if (!isObj(raw)) return { ok: false, error: '参数不合法' }
    const id = idOf(raw.id)
    if (!id) return { ok: false, error: '缺少线索 id' }
    const patch = parsePatch(raw.patch)
    if (!patch) return { ok: false, error: '线索修改内容不合法' }
    try {
      const item = updateLead(id, patch)
      return item ? { ok: true, item } : { ok: false, error: '线索不存在' }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  })

  ipcMain.handle(LEAD_IPC.DELETE, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : undefined)
    if (!id) return { ok: false, error: '缺少线索 id' }
    try {
      return { ok: setLeadDeleted(id, true) }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  })

  ipcMain.handle(LEAD_IPC.RESTORE, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : undefined)
    if (!id) return { ok: false, error: '缺少线索 id' }
    try {
      return { ok: setLeadDeleted(id, false) }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  })

  ipcMain.handle(LEAD_IPC.PURGE, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : undefined)
    if (!id) return { ok: false, error: '缺少线索 id' }
    try {
      return { ok: purgeLead(id) }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  })

  ipcMain.handle(LEAD_IPC.CONVERT, (_e, raw: unknown) => {
    const id = idOf(isObj(raw) ? raw.id : undefined)
    if (!id) return { ok: false, error: '缺少线索 id' }
    try {
      return convertLead(id)
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  })

  ipcMain.handle(LEAD_IPC.STATS, (_e, raw: unknown) => {
    try {
      const params = parseListParams(raw)
      return getLeadStats(params.projectId)
    } catch {
      return {
        total: 0,
        byStatus: { new: 0, following: 0, converted: 0, dropped: 0 },
        converted: 0,
        conversionRate: 0
      }
    }
  })

  mlog('ipc', '项目线索 IPC handler 注册完成')
}
