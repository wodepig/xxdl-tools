import { app } from 'electron'
import { getDb } from './connection'
import { withTransaction } from './transaction'
import { TOOL_IDS, TOOL_META, prefixOf, validateToolIds } from '../../shared/tools'
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_HISTORY_RECORDS
} from '../../shared/types/workbench'
import { mlog, mwarn } from '../utils/logger'

/** 工作台全局表（不带 tool_ 前缀，与工具自动建表命名空间隔离） */
const GLOBAL_DDL = `
CREATE TABLE IF NOT EXISTS schema_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS workbench_config (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tool_registry (
  tool_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  icon TEXT,
  accent_color TEXT,
  configurable INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  route TEXT,
  meta_json TEXT NOT NULL DEFAULT '{}',
  customized INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tool_state (
  tool_id TEXT PRIMARY KEY,
  sort_order INTEGER NOT NULL DEFAULT 0,
  category_override TEXT,
  last_opened_at INTEGER,
  open_count INTEGER NOT NULL DEFAULT 0,
  max_history_override INTEGER,
  layout_json TEXT,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS window_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  x INTEGER,
  y INTEGER,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  maximized INTEGER NOT NULL DEFAULT 0,
  display_id INTEGER,
  updated_at INTEGER NOT NULL
);
`

/** 带业务数据的工具的专属表 */
const EXCLUSIVE_DDL = `
CREATE TABLE IF NOT EXISTS tool_watermark_presets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  data_json TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tool_har_viewer_sessions (
  id TEXT PRIMARY KEY,
  name TEXT,
  path TEXT,
  entry_count INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tool_json_formatter_sessions (
  id TEXT PRIMARY KEY,
  name TEXT,
  content TEXT,
  data_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tool_quick_phrase_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  data_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tool_quick_phrase_items (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES tool_quick_phrase_groups(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  tags_json TEXT NOT NULL DEFAULT '[]',
  data_json TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_qp_items_group ON tool_quick_phrase_items (group_id, sort_order);
CREATE TABLE IF NOT EXISTS tool_quick_phrase_item_stats (
  item_id TEXT PRIMARY KEY REFERENCES tool_quick_phrase_items(id) ON DELETE CASCADE,
  edit_count INTEGER NOT NULL DEFAULT 0,
  copy_count INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL,
  last_used_at INTEGER,
  updated_at INTEGER NOT NULL
);
`

/** 每工具两张基础表（无条件建表，不判断 configurable） */
function toolTablesDdl(prefix: string): string {
  return `
CREATE TABLE IF NOT EXISTS "${prefix}_config" (
  tool_id TEXT PRIMARY KEY,
  data_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS "${prefix}_dir_history" (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tool_id TEXT NOT NULL,
  slot TEXT NOT NULL,
  path TEXT NOT NULL,
  used_at INTEGER NOT NULL,
  meta_json TEXT,
  UNIQUE (tool_id, slot, path)
);
CREATE INDEX IF NOT EXISTS "idx_${prefix}_dir_history"
  ON "${prefix}_dir_history" (tool_id, slot, used_at DESC);
`
}

/** 首次启动的 seed（全部用 INSERT OR IGNORE / upsert，可重复执行） */
function seedGlobal(): void {
  withTransaction(() => {
    const db = getDb()
    const t = Date.now()

    const putMetaOnce = db.prepare(
      'INSERT OR IGNORE INTO schema_meta (key, value, updated_at) VALUES (?, ?, ?)'
    )
    putMetaOnce.run('created_at', String(t), t)
    putMetaOnce.run('app_version', app.getVersion(), t)
    putMetaOnce.run('registry_meta_version', '1', t)
    // 纯字符串登记：dashboard / todo / project / menu 的后续表命名空间，本期一张都不建
    db.prepare(
      `INSERT INTO schema_meta (key, value, updated_at) VALUES ('reserved_namespaces', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    ).run('dashboard_*,todo_*,project_*,menu_*', t)

    const putConfig = db.prepare(
      'INSERT OR IGNORE INTO workbench_config (key, value_json, updated_at) VALUES (?, ?, ?)'
    )
    putConfig.run('max_history_records', String(DEFAULT_HISTORY_RECORDS), t)
    putConfig.run('app_settings', JSON.stringify(DEFAULT_APP_SETTINGS), t)
    putConfig.run('data_dir_setup_dismissed', 'false', t)
    putConfig.run('workbench_layout', '{}', t)

    const placeholders = TOOL_IDS.map(() => '?').join(',')
    db.prepare(`DELETE FROM tool_registry WHERE tool_id NOT IN (${placeholders})`).run(...TOOL_IDS)
    db.prepare(`DELETE FROM tool_state WHERE tool_id NOT IN (${placeholders})`).run(...TOOL_IDS)

    /**
     * 关键：ON CONFLICT 分支**全程不出现 enabled**，用户关掉的工具重启后仍是关闭。
     * 展示元数据只对 customized = 0 的行回填 TOOL_META 默认值，用户编辑过的不覆盖。
     */
    const upsertRegistry = db.prepare(
      `INSERT INTO tool_registry
       (tool_id, name, category, icon, accent_color, configurable, enabled, route, meta_json, customized, created_at)
       VALUES (?, ?, ?, ?, ?, 0, 1, ?, ?, 0, ?)
       ON CONFLICT(tool_id) DO UPDATE SET
         category = excluded.category,
         name = CASE WHEN tool_registry.customized = 0 THEN excluded.name ELSE tool_registry.name END,
         icon = CASE WHEN tool_registry.customized = 0 THEN excluded.icon ELSE tool_registry.icon END,
         accent_color = CASE WHEN tool_registry.customized = 0 THEN excluded.accent_color ELSE tool_registry.accent_color END,
         route = CASE WHEN tool_registry.customized = 0 THEN excluded.route ELSE tool_registry.route END,
         meta_json = CASE WHEN tool_registry.customized = 0 THEN excluded.meta_json ELSE tool_registry.meta_json END`
    )
    const seedState = db.prepare(
      `INSERT OR IGNORE INTO tool_state
       (tool_id, sort_order, category_override, last_opened_at, open_count,
        max_history_override, layout_json, updated_at)
       VALUES (?, ?, NULL, NULL, 0, NULL, NULL, ?)`
    )
    TOOL_IDS.forEach((id, index) => {
      const meta = TOOL_META[id]
      upsertRegistry.run(
        id,
        meta.name,
        meta.category,
        meta.icon,
        meta.accentColor,
        `/tools/${id}`,
        JSON.stringify({
          description: meta.description,
          tags: meta.tags ?? [],
          rating: meta.rating ?? null
        }),
        t
      )
      seedState.run(id, index, t)
    })
  })
}

/**
 * 幂等补列：早期建好的库可能缺少后续新增的列（SQLite 的
 * CREATE TABLE IF NOT EXISTS 不会改已有表结构）。
 */
function ensureColumn(table: string, column: string, definition: string): void {
  const db = getDb()
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as unknown as { name: string }[]
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
    mlog('db', `补列 ${table}.${column}`)
  }
}

/**
 * 为单个工具幂等建两张基础表并 seed 一行空配置。
 * 导出给 repositories 用：遇到 TOOL_IDS 之外的 toolId 也能沿用旧的「任意 id 可存配置」行为。
 */
export function createToolTables(toolId: string): void {
  const db = getDb()
  const prefix = prefixOf(toolId)
  db.exec(toolTablesDdl(prefix))
  db.prepare(
    `INSERT OR IGNORE INTO "${prefix}_config" (tool_id, data_json, updated_at)
     VALUES (?, '{}', ?)`
  ).run(toolId, Date.now())
}

/** 幂等建表 + seed（每次启动、每次切换数据目录都会执行） */
export function ensureSchema(): void {
  const db = getDb()
  const problems = validateToolIds()
  if (problems.length) mwarn('db', 'TOOL_IDS 自检未通过', problems)

  db.exec(GLOBAL_DDL)
  db.exec(EXCLUSIVE_DDL)
  // 兼容已建好的库：补齐工作台展示元数据列与 quick-phrase 三表的完整对象 JSON 列
  ensureColumn('tool_registry', 'meta_json', "TEXT NOT NULL DEFAULT '{}'")
  ensureColumn('tool_registry', 'customized', 'INTEGER NOT NULL DEFAULT 0')
  ensureColumn('tool_quick_phrase_groups', 'data_json', "TEXT NOT NULL DEFAULT '{}'")
  ensureColumn('tool_quick_phrase_items', 'data_json', "TEXT NOT NULL DEFAULT '{}'")
  ensureColumn('tool_quick_phrase_item_stats', 'data_json', "TEXT NOT NULL DEFAULT '{}'")
  for (const id of TOOL_IDS) createToolTables(id)
  seedGlobal()
  mlog('db', `ensureSchema 完成 · ${TOOL_IDS.length} 个工具 · ${TOOL_IDS.length * 2} 张基础表`)
}
