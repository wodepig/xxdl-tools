import type { DatabaseSync } from 'node:sqlite'
import { getDb } from './connection'
import { mlog } from '../utils/logger'

/**
 * schema 版本管理（PRAGMA user_version + schema_meta 双轨）。
 * v1 的全部表由 ensureSchema() 幂等建立，所以 v1 的 up() 为空；
 * 后续加字段/加表时在这里追加 { version: 2, up: ... } 即可。
 */
export const SCHEMA_VERSION = 1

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
