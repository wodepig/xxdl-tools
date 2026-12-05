import type { DatabaseSync } from 'node:sqlite'
import { getDb } from './connection'
import { withTransaction } from './transaction'
import { TOOL_IDS, prefixOf } from '../../shared/tools'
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
 *  - v3：menu_items.parent_id 由 ensureSchema() 幂等补列；这里清掉已下线的
 *    workbench-settings 内置项，并把 settings 父菜单的跳转置空（改由子菜单承载）。
 *  - v4：工具私有配置 / 目录历史由「每工具两张表」收敛为 tool_config /
 *    tool_dir_history 两张统一表。统一表由 ensureSchema() 建好，这里把旧表数据
 *    INSERT OR IGNORE 搬过去，成功后 DROP 旧表。单事务，失败可整批重试。
 */
export const SCHEMA_VERSION = 4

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
  },
  {
    version: 3,
    up: (db: DatabaseSync) => {
      // 旧的工作台设置整页已被 4 个设置子页面取代：连同用户改过的行一起清掉
      db.prepare("DELETE FROM menu_items WHERE id = 'workbench-settings'").run()
      // 自定义菜单项如果曾指向旧页，去掉失效跳转，避免出现点了没反应的死入口
      db.prepare("UPDATE menu_items SET route_name = NULL WHERE route_name = 'workbench-settings'").run()
      // settings 由「直接跳应用设置」改为「设置菜单父项」，应用设置成为它的第一个子项
      db.prepare(
        "UPDATE menu_items SET route_name = NULL, parent_id = NULL WHERE id = 'settings'"
      ).run()
      mlog('db', 'v3 迁移：设置菜单改为父节点，旧 workbench-settings 内置项已移除')
    }
  },
  {
    version: 4,
    up: (db: DatabaseSync) => {
      // 单事务：搬运 + 删旧表要么全成功，要么整体回滚，下次启动重试。
      // INSERT OR IGNORE 保证幂等：UNIQUE(tool_id,...) 冲突时保留先到者，重复执行不报错。
      withTransaction(() => {
        let migratedConfig = 0
        let migratedHistory = 0
        let droppedTables = 0

        for (const id of TOOL_IDS) {
          const prefix = prefixOf(id)
          const configTable = `${prefix}_config`
          const historyTable = `${prefix}_dir_history`

          // 只处理确实存在的旧表（全新库没有旧表，直接跳过）
          const configExists = db
            .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
            .get(configTable)
          if (configExists) {
            const res = db
              .prepare(
                `INSERT OR IGNORE INTO tool_config (tool_id, data_json, updated_at)
                 SELECT tool_id, data_json, updated_at FROM "${configTable}"`
              )
              .run()
            migratedConfig += Number(res.changes ?? 0)
          }

          const historyExists = db
            .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
            .get(historyTable)
          if (historyExists) {
            const res = db
              .prepare(
                `INSERT OR IGNORE INTO tool_dir_history
                   (tool_id, slot, path, used_at, meta_json)
                 SELECT tool_id, slot, path, used_at, meta_json FROM "${historyTable}"
                 ORDER BY used_at ASC, id ASC`
              )
              .run()
            migratedHistory += Number(res.changes ?? 0)
          }

          // 数据已落统一表，删掉旧表（IF EXISTS 幂等）
          if (configExists) {
            db.exec(`DROP TABLE "${configTable}"`)
            droppedTables++
          }
          if (historyExists) {
            db.exec(`DROP TABLE "${historyTable}"`)
            droppedTables++
          }
        }

        mlog(
          'db',
          `v4 迁移：配置 ${migratedConfig} 行 / 目录历史 ${migratedHistory} 行已并入统一表，删除旧表 ${droppedTables} 张`
        )
      })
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
