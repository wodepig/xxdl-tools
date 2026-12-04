import type { DatabaseSync } from 'node:sqlite'
import { getDb } from './connection'
import { mlog } from '../utils/logger'

/**
 * schema 版本管理（PRAGMA user_version + schema_meta 双轨）。
 *
 * 重要：initDatabase() 的顺序是 `ensureSchema() → migrate()`，所以**新表一律由
 * GLOBAL_DDL 的 CREATE TABLE IF NOT EXISTS 建立、seed 放 seedGlobal()**，
 * migration 里绝不建表（否则 seed 会访问尚不存在的表）。
 *  - v1：全部表由 ensureSchema() 幂等建立，up() 为空。
 *  - v2：menu_items / menu_categories 两表同样由 ensureSchema() 建立；
 *    这里只把旧 app_settings 的 sidebarCollapsed 映射为新的 menuDensity，
 *    保证老用户「侧栏收起」的偏好不丢失。
 */
export const SCHEMA_VERSION = 2

export interface Migration {
  version: number
  up: (db: DatabaseSync) => void
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    up: () => {
      /* v1 由 ensureSchema() 建表，此处无需额外动作 */
    }
  },
  {
    version: 2,
    up: (db: DatabaseSync) => {
      const row = db
        .prepare("SELECT value_json FROM workbench_config WHERE key = 'app_settings'")
        .get() as { value_json: string } | undefined
      if (!row) return
      let stored: Record<string, unknown>
      try {
        stored = JSON.parse(row.value_json) as Record<string, unknown>
      } catch {
        return
      }
      // 已写过新字段（例如用户已在工作台设置页调整过），不要覆盖
      if (stored.menuDensity !== undefined) return
      const collapsed = stored.sidebarCollapsed === true
      stored.menuPosition = 'left'
      stored.menuDensity = collapsed ? 'icons' : 'detailed'
      db.prepare(
        `INSERT INTO workbench_config (key, value_json, updated_at) VALUES ('app_settings', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
      ).run(JSON.stringify(stored), Date.now())
      mlog('db', `v2 迁移：menuDensity 由 sidebarCollapsed=${collapsed} 映射为 ${stored.menuDensity}`)
    }
  }
]

export function migrate(): void {
  const db = getDb()
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number } | undefined
  const current = Number(row?.user_version ?? 0)
  if (current > SCHEMA_VERSION) {
    throw new Error(
      `[db] 数据库版本(${current})高于当前程序支持的版本(${SCHEMA_VERSION})，请升级应用`
    )
  }
  for (const m of MIGRATIONS) {
    if (m.version > current) {
      m.up(db)
      db.exec(`PRAGMA user_version = ${m.version}`)
      mlog('db', `schema 迁移至 v${m.version}`)
    }
  }
  db.prepare(
    `INSERT INTO schema_meta (key, value, updated_at) VALUES ('schema_version', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run(String(SCHEMA_VERSION), Date.now())
}
