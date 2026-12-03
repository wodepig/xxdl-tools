import { getDb } from '../connection'
import { withTransaction } from '../transaction'
import { prefixOf, DIR_SLOTS, TOOL_IDS } from '../../../shared/tools'
import type { ToolId } from '../../../shared/tools'
import { createToolTables } from '../schema'
import type { DirHistoryEntry } from '../../../shared/types/workbench'
import { getMaxHistoryRecords } from './workbenchConfig'

/**
 * 目录选择历史。
 *
 * 双通道采集：
 * 1) 主动：select-dir / pick-dir 成功后调 recordDir()，记录「每次选择」；
 * 2) 被动兜底：toolConfig.set() 后调 captureDirHistory()，从配置里的散落字段取「上次值」。
 * 两条路径共用同一张表，UNIQUE(tool_id, slot, path) 去重并按 max_history_records 裁剪。
 */

const ensured = new Set<string>(TOOL_IDS)

function ensureTable(toolId: string): string {
  if (!ensured.has(toolId)) {
    createToolTables(toolId)
    ensured.add(toolId)
  }
  return `"${prefixOf(toolId)}_dir_history"`
}

export function recordDir(
  toolId: string,
  slot: string,
  path: string,
  meta?: unknown
): void {
  if (!toolId || !slot || !path || typeof path !== 'string') return
  const trimmed = path.trim()
  if (!trimmed) return
  const table = ensureTable(toolId)
  const max = getMaxHistoryRecords(toolId)
  withTransaction(() => {
    const db = getDb()
    const t = Date.now()
    db.prepare(
      `INSERT INTO ${table} (tool_id, slot, path, used_at, meta_json)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(tool_id, slot, path) DO UPDATE SET
         used_at = excluded.used_at, meta_json = excluded.meta_json`
    ).run(
      toolId,
      slot,
      trimmed,
      t,
      meta === undefined ? null : JSON.stringify(meta)
    )
    // 只保留每个 (tool_id, slot) 下最近的 max 条
    db.prepare(
      `DELETE FROM ${table} WHERE id IN (
         SELECT id FROM ${table} WHERE tool_id = ? AND slot = ?
         ORDER BY used_at DESC, id DESC LIMIT -1 OFFSET ?
       )`
    ).run(toolId, slot, max)
  })
}

export function listDirHistory(toolId: string, slot?: string): DirHistoryEntry[] {
  const table = ensureTable(toolId)
  const sql = slot
    ? `SELECT * FROM ${table} WHERE tool_id = ? AND slot = ? ORDER BY used_at DESC, id DESC`
    : `SELECT * FROM ${table} WHERE tool_id = ? ORDER BY used_at DESC, id DESC`
  const rows = slot
    ? (getDb().prepare(sql).all(toolId, slot) as unknown as DirHistoryEntry[])
    : (getDb().prepare(sql).all(toolId) as unknown as DirHistoryEntry[])
  return rows
}

export function clearDirHistory(toolId: string): void {
  getDb().prepare(`DELETE FROM ${ensureTable(toolId)} WHERE tool_id = ?`).run(toolId)
}

/** 从点路径取值，支持 `a.b`、`a[].b`、`a[]` 三种写法 */
function extractPaths(root: unknown, slot: string): string[] {
  const parts = slot.replace(/\[\]/g, '').split('.').filter(Boolean)
  let current: unknown = root
  for (const part of parts) {
    if (Array.isArray(current)) {
      current = current.map((item) =>
        item && typeof item === 'object'
          ? (item as Record<string, unknown>)[part]
          : undefined
      )
    } else if (current && typeof current === 'object') {
      current = (current as Record<string, unknown>)[part]
    } else {
      return []
    }
  }
  const values = Array.isArray(current) ? current : [current]
  const out: string[] = []
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) out.push(value.trim())
  }
  return out
}

/** 被动兜底：配置写入后按 DIR_SLOTS 采集目录字段 */
export function captureDirHistory(toolId: string, data: unknown): void {
  const slots = DIR_SLOTS[toolId as ToolId]
  if (!slots || !data || typeof data !== 'object') return
  withTransaction(() => {
    for (const slot of slots) {
      for (const path of extractPaths(data, slot)) {
        recordDir(toolId, slot, path)
      }
    }
  })
}
