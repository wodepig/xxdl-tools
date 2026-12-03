import { getDb } from '../connection'
import { withTransaction } from '../transaction'
import { prefixOf, TOOL_IDS } from '../../../shared/tools'
import { createToolTables } from '../schema'
import { isSessionTool, listSessions, replaceSessions, clearSessions } from './sessions'
import { captureDirHistory } from './dirHistory'

/**
 * 工具私有配置（data:get / data:set / data:delete 的底层实现）。
 *
 * 契约冻结：
 *  - 读不到 / 空 → 返回 {}
 *  - set 是整对象覆盖（不是浅合并）
 *  - delete 之后读回 {}
 *  - 写入成功后被动采集目录历史
 * HAR / JSON 格式化两个工具额外把 sessions 拆到专属表，渲染层零感知。
 */

const ensured = new Set<string>(TOOL_IDS)

function ensureTable(toolId: string): string {
  if (!ensured.has(toolId)) {
    createToolTables(toolId)
    ensured.add(toolId)
  }
  return `"${prefixOf(toolId)}_config"`
}

type ConfigRow = { data_json: string }

function parseObject(json: string | undefined): Record<string, unknown> {
  if (!json) return {}
  try {
    const value = JSON.parse(json) as unknown
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

export function getToolConfig<T = Record<string, unknown>>(toolId: string): T {
  const row = getDb()
    .prepare(`SELECT data_json FROM ${ensureTable(toolId)} WHERE tool_id = ?`)
    .get(toolId) as unknown as ConfigRow | undefined
  const stored = parseObject(row?.data_json)

  if (isSessionTool(toolId)) {
    const sessions = listSessions(toolId)
    // 与旧 readJSON「文件不存在返回 {}」保持一致
    if (sessions.length === 0 && Object.keys(stored).length === 0) return {} as T
    return { ...stored, sessions } as T
  }
  return stored as T
}

export function setToolConfig<T = Record<string, unknown>>(toolId: string, data: T): void {
  const table = ensureTable(toolId)
  const obj: Record<string, unknown> =
    data && typeof data === 'object' && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : {}

  withTransaction(() => {
    const db = getDb()
    const t = Date.now()
    let toStore: unknown = obj

    if (isSessionTool(toolId)) {
      const sessions = Array.isArray(obj.sessions) ? obj.sessions : []
      const rest = { ...obj }
      delete rest.sessions
      toStore = rest
      replaceSessions(toolId, sessions)
    }

    db.prepare(
      `INSERT INTO ${table} (tool_id, data_json, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(tool_id) DO UPDATE SET
         data_json = excluded.data_json, updated_at = excluded.updated_at`
    ).run(toolId, JSON.stringify(toStore), t)

    captureDirHistory(toolId, obj)
  })
}

export function deleteToolConfig(toolId: string): void {
  const table = ensureTable(toolId)
  withTransaction(() => {
    getDb()
      .prepare(`UPDATE ${table} SET data_json = '{}', updated_at = ? WHERE tool_id = ?`)
      .run(Date.now(), toolId)
    if (isSessionTool(toolId)) clearSessions(toolId)
  })
}

/** 批量清空用：单事务内把所有工具配置重置为空对象 */
export function resetAllToolConfigs(toolIds: readonly string[]): void {
  withTransaction(() => {
    for (const id of toolIds) deleteToolConfig(id)
  })
}
