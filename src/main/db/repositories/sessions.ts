import { getDb } from '../connection'

/**
 * HAR / JSON 格式化工具的会话表。
 *
 * 渲染层 persist() 是把整份 { sessions, activeId, indent } 交给 setToolData，
 * 所以 toolConfig 在写入时把 sessions 拆到这里、读取时再合并回去，
 * 渲染层与 IPC 契约完全不用改。data_json 存整个 session 对象，避免字段丢失。
 */

type SessionTable = { table: string; hasPath: boolean }

const TABLES: Record<string, SessionTable> = {
  'har-viewer': { table: 'tool_har_viewer_sessions', hasPath: true },
  'json-formatter': { table: 'tool_json_formatter_sessions', hasPath: false }
}

type DataRow = { data_json: string }

function parseRow(row: DataRow): Record<string, unknown> | null {
  try {
    const value = JSON.parse(row.data_json) as unknown
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export function isSessionTool(toolId: string): boolean {
  return toolId in TABLES
}

/** 按写入顺序读回全部会话（rowid 即 INSERT 顺序） */
export function listSessions(toolId: string): Record<string, unknown>[] {
  const cfg = TABLES[toolId]
  if (!cfg) return []
  const rows = getDb()
    .prepare(`SELECT data_json FROM ${cfg.table} ORDER BY rowid`)
    .all() as unknown as DataRow[]
  return rows.map(parseRow).filter((v): v is Record<string, unknown> => v !== null)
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
         (id, name, path, entry_count, data_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
    : db.prepare(
        `INSERT INTO ${cfg.table}
         (id, name, content, data_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )

  sessions.forEach((raw, index) => {
    const obj =
      raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
    const id = String(obj.id ?? `${toolId}-${t}-${index}`)
    const name = obj.name == null ? null : String(obj.name)
    const dataJson = JSON.stringify(obj)
    if (cfg.hasPath) {
      const created = Number(obj.createdAt ?? t)
      const updated = Number(obj.updatedAt ?? t)
      stmt.run(
        id,
        name,
        obj.path == null ? null : String(obj.path),
        Number(obj.entryCount ?? 0),
        dataJson,
        Number.isFinite(created) ? created : t,
        Number.isFinite(updated) ? updated : t
      )
    } else {
      stmt.run(
        id,
        name,
        obj.content == null ? null : String(obj.content),
        dataJson,
        t,
        t
      )
    }
  })
}

export function clearSessions(toolId: string): void {
  const cfg = TABLES[toolId]
  if (!cfg) return
  getDb().prepare(`DELETE FROM ${cfg.table}`).run()
}
