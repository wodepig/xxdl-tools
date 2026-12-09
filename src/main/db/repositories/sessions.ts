import { getDb } from '../connection'

/**
 * HAR / JSON 格式化工具的会话表。
 *
 * 渲染层 persist() 是把整份 { sessions, activeId, indent } 交给 setToolData，
 * 所以 toolConfig 在写入时把 sessions 拆到这里、读取时再合并回去，
 * 渲染层与 IPC 契约完全不用改。
 *
 * 2026-12-09 起会话表不再有 data_json：id / name / path / entry_count / content /
 * 时间戳都是真实列，读路径按列重建对象（原先 data_json 与这些列完全重复）。
 */

type SessionTable = { table: string; hasPath: boolean }

const TABLES: Record<string, SessionTable> = {
  'har-viewer': { table: 'tool_har_viewer_sessions', hasPath: true },
  'json-formatter': { table: 'tool_json_formatter_sessions', hasPath: false }
}

type HarSessionRow = {
  id: string
  name: string | null
  path: string | null
  entry_count: number
  created_at: number
  updated_at: number
}

type JsonSessionRow = {
  id: string
  name: string | null
  content: string | null
  created_at: number
  updated_at: number
}

export function isSessionTool(toolId: string): boolean {
  return toolId in TABLES
}

/** 按写入顺序读回全部会话（rowid 即 INSERT 顺序） */
export function listSessions(toolId: string): Record<string, unknown>[] {
  const cfg = TABLES[toolId]
  if (!cfg) return []

  if (cfg.hasPath) {
    const rows = getDb()
      .prepare(`SELECT * FROM ${cfg.table} ORDER BY rowid`)
      .all() as unknown as HarSessionRow[]
    return rows.map((row) => ({
      id: row.id,
      name: row.name ?? '',
      path: row.path ?? '',
      entryCount: row.entry_count ?? 0,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }))
  }

  const rows = getDb()
    .prepare(`SELECT * FROM ${cfg.table} ORDER BY rowid`)
    .all() as unknown as JsonSessionRow[]
  return rows.map((row) => ({
    id: row.id,
    name: row.name ?? '',
    content: row.content ?? '',
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }))
}

/** 整份覆盖会话（配合外层事务，保证与 _config 写入原子） */
export function replaceSessions(toolId: string, sessions: unknown[]): void {
  const cfg = TABLES[toolId]
  if (!cfg) return
  const db = getDb()
  db.prepare(`DELETE FROM ${cfg.table}`).run()
  const t = Date.now()
  const stmt = cfg.hasPath
    ? db.prepare(
        `INSERT INTO ${cfg.table}
         (id, name, path, entry_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
    : db.prepare(
        `INSERT INTO ${cfg.table}
         (id, name, content, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`
      )

  sessions.forEach((raw, index) => {
    const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
    const id = String(obj.id ?? `${toolId}-${t}-${index}`)
    const name = obj.name == null ? null : String(obj.name)
    // 会话自身的时间戳优先（旧实现 JSON 分支恒写 t，会把原始时间冲掉）
    const created = Number(obj.createdAt ?? t)
    const updated = Number(obj.updatedAt ?? t)
    const createdAt = Number.isFinite(created) ? created : t
    const updatedAt = Number.isFinite(updated) ? updated : t
    if (cfg.hasPath) {
      const entryCount = Number(obj.entryCount ?? 0)
      stmt.run(
        id,
        name,
        obj.path == null ? null : String(obj.path),
        Number.isFinite(entryCount) ? entryCount : 0,
        createdAt,
        updatedAt
      )
    } else {
      stmt.run(id, name, obj.content == null ? null : String(obj.content), createdAt, updatedAt)
    }
  })
}

export function clearSessions(toolId: string): void {
  const cfg = TABLES[toolId]
  if (!cfg) return
  getDb().prepare(`DELETE FROM ${cfg.table}`).run()
}
