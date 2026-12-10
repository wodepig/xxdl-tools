import { app } from 'electron'
import { getDb } from './connection'
import { withTransaction } from './transaction'
import { TOOL_IDS, TOOL_META, validateToolIds, prefixOf } from '../../shared/tools'
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_HISTORY_RECORDS
} from '../../shared/types/workbench'
import {
  DEFAULT_WORKBENCH_MENU_ITEMS,
  DEFAULT_WORKBENCH_CATEGORIES
} from '../../shared/types/workbench-menu'
import { PROJECT_DICT_SEED } from '../../shared/types/lead'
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
CREATE TABLE IF NOT EXISTS menu_items (
  id            TEXT PRIMARY KEY,
  label         TEXT NOT NULL,
  icon          TEXT NOT NULL,
  route_name    TEXT,
  parent_id     TEXT,
  group_name    TEXT NOT NULL DEFAULT 'main'
                CHECK (group_name IN ('main','future','system')),
  sort_order    INTEGER NOT NULL DEFAULT 0,
  visible       INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0,1)),
  disabled      INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0,1)),
  badge         TEXT,
  accent_color  TEXT,
  builtin       INTEGER NOT NULL DEFAULT 0 CHECK (builtin IN (0,1)),
  customized    INTEGER NOT NULL DEFAULT 0 CHECK (customized IN (0,1)),
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_menu_items_group_order
  ON menu_items(group_name, sort_order, id);
CREATE TABLE IF NOT EXISTS menu_categories (
  code          TEXT PRIMARY KEY,
  label         TEXT NOT NULL,
  icon          TEXT NOT NULL,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  show_in_menu  INTEGER NOT NULL DEFAULT 1 CHECK (show_in_menu IN (0,1)),
  builtin       INTEGER NOT NULL DEFAULT 0 CHECK (builtin IN (0,1)),
  customized    INTEGER NOT NULL DEFAULT 0 CHECK (customized IN (0,1)),
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_menu_categories_order
  ON menu_categories(sort_order, code);

-- 工具私有配置与目录历史的统一表（v4 收敛：替代旧的每工具两张表）
CREATE TABLE IF NOT EXISTS tool_config (
  tool_id TEXT PRIMARY KEY,
  data_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tool_dir_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tool_id TEXT NOT NULL,
  slot TEXT NOT NULL,
  path TEXT NOT NULL,
  used_at INTEGER NOT NULL,
  meta_json TEXT,
  UNIQUE (tool_id, slot, path)
);
CREATE INDEX IF NOT EXISTS idx_tool_dir_history
  ON tool_dir_history (tool_id, slot, used_at DESC);
CREATE INDEX IF NOT EXISTS idx_tool_dir_history_tool
  ON tool_dir_history (tool_id);

-- 工作台待办（独立新表；todo_* 命名空间已在 reserved_namespaces 预留）
-- 只建表不写 seed、不进 migrate()，SCHEMA_VERSION 保持 4。
CREATE TABLE IF NOT EXISTS todo_item (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done')),
  priority TEXT NOT NULL DEFAULT 'mid' CHECK (priority IN ('high','mid','low')),
  due_at INTEGER,
  project_id TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_deleted INTEGER NOT NULL DEFAULT 0 CHECK (is_deleted IN (0,1)),
  deleted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  completed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_todo_item_list
  ON todo_item (is_deleted, status, sort_order, created_at);
CREATE INDEX IF NOT EXISTS idx_todo_item_project
  ON todo_item (project_id, is_deleted);

-- 项目与工作管理（project_* 命名空间，reserved_namespaces 已预留）
-- 全部 CREATE TABLE IF NOT EXISTS：由 ensureSchema() 幂等建立，不进 migrate() / seedGlobal()。
CREATE TABLE IF NOT EXISTS project (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'default' CHECK (kind IN ('default','local')),
  root_path TEXT,
  category TEXT NOT NULL DEFAULT '',
  color TEXT,
  status TEXT NOT NULL DEFAULT 'planning'
    CHECK (status IN ('planning','active','completed','paused')),
  description TEXT NOT NULL DEFAULT '',
  start_at INTEGER,
  end_at INTEGER,
  actual_start_at INTEGER,
  actual_end_at INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0,1)),
  archived_at INTEGER,
  is_deleted INTEGER NOT NULL DEFAULT 0 CHECK (is_deleted IN (0,1)),
  deleted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_project_list
  ON project (is_deleted, is_archived, sort_order, id);

CREATE TABLE IF NOT EXISTS project_task (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','in_progress','completed','cancelled')),
  priority INTEGER NOT NULL DEFAULT 0,
  progress INTEGER NOT NULL DEFAULT 0,
  start_at INTEGER,
  end_at INTEGER,
  actual_start_at INTEGER,
  actual_end_at INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  /** 项目内创建序号（1 起，只增不减，删除留空号） */
  seq INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0,1)),
  archived_at INTEGER,
  module_id TEXT,
  kind TEXT NOT NULL DEFAULT 'task'
    CHECK (kind IN ('task','feature','bug','improvement','tech')),
  is_deleted INTEGER NOT NULL DEFAULT 0 CHECK (is_deleted IN (0,1)),
  deleted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_project_task_project
  ON project_task (project_id, sort_order, id);

CREATE TABLE IF NOT EXISTS project_module (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  name TEXT NOT NULL,
  color TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_deleted INTEGER NOT NULL DEFAULT 0 CHECK (is_deleted IN (0,1)),
  deleted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_project_module_project
  ON project_module (project_id, is_deleted, sort_order);

-- 提示词直接挂在任务上（工作项层已移除）；project_id 冗余用于按项目汇总
CREATE TABLE IF NOT EXISTS project_prompt (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  project_id TEXT,
  title TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT 'other'
    CHECK (type IN ('bug_fix','requirement','optimization','tech_adjust','other')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_project_prompt_task
  ON project_prompt (task_id, sort_order, id);
CREATE INDEX IF NOT EXISTS idx_project_prompt_project
  ON project_prompt (project_id, updated_at);

CREATE TABLE IF NOT EXISTS project_asset (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  label TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'other'
    CHECK (category IN ('role','rule','format','context','other')),
  content TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  use_count INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0,1)),
  archived_at INTEGER,
  is_deleted INTEGER NOT NULL DEFAULT 0 CHECK (is_deleted IN (0,1)),
  deleted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_project_asset_project
  ON project_asset (project_id, is_deleted, sort_order);
CREATE INDEX IF NOT EXISTS idx_project_asset_use
  ON project_asset (use_count DESC, updated_at DESC);

CREATE TABLE IF NOT EXISTS project_dict (
  type TEXT NOT NULL,
  code TEXT NOT NULL,
  label TEXT NOT NULL,
  icon TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  builtin INTEGER NOT NULL DEFAULT 0 CHECK (builtin IN (0,1)),
  customized INTEGER NOT NULL DEFAULT 0 CHECK (customized IN (0,1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (type, code)
);

-- 连接表：本期只建表、不写入、不查询，为后续 @ 与快捷短语打通预留
CREATE TABLE IF NOT EXISTS project_link (
  id TEXT PRIMARY KEY,
  from_type TEXT NOT NULL CHECK (from_type IN ('work_item','change')),
  from_id TEXT NOT NULL,
  to_type TEXT NOT NULL CHECK (to_type IN ('asset','phrase')),
  to_id TEXT NOT NULL,
  to_group_id TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (from_type, from_id, to_type, to_id)
);

-- 项目线索（独立新表；project_* 命名空间已预留）
-- 只进 GLOBAL_DDL 幂等建表，不进 migrate() / 不写迁移记录，SCHEMA_VERSION 保持 4。
CREATE TABLE IF NOT EXISTS project_lead (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  title TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'idea'
    CHECK (source IN ('social','feedback','idea','competitor','ref')),
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new','following','converted','dropped')),
  priority TEXT NOT NULL DEFAULT 'mid' CHECK (priority IN ('high','mid','low')),
  converted_task_id TEXT,
  converted_at INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_deleted INTEGER NOT NULL DEFAULT 0 CHECK (is_deleted IN (0,1)),
  deleted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_project_lead_project
  ON project_lead (project_id, is_deleted, sort_order);
CREATE INDEX IF NOT EXISTS idx_project_lead_status
  ON project_lead (status, is_deleted);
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
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tool_json_formatter_sessions (
  id TEXT PRIMARY KEY,
  name TEXT,
  content TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tool_quick_phrase_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tool_quick_phrase_items (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES tool_quick_phrase_groups(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0,1)),
  favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_qp_items_group ON tool_quick_phrase_items (group_id, sort_order);
CREATE TABLE IF NOT EXISTS tool_quick_phrase_item_stats (
  item_id TEXT PRIMARY KEY REFERENCES tool_quick_phrase_items(id) ON DELETE CASCADE,
  edit_count INTEGER NOT NULL DEFAULT 0,
  copy_count INTEGER NOT NULL DEFAULT 0,
  last_edited_at INTEGER,
  last_copied_at INTEGER,
  last_used_at INTEGER,
  updated_at INTEGER NOT NULL
);
`

/**
 * 工作台菜单项 / 工具分类首次 seed。
 * 全部 INSERT OR IGNORE：内置项存在即跳过，用户编辑（customized=1）、
 * 显隐、排序、新增的自定义项都不会在每次启动时被覆盖。
 * 调用方必须已处于 withTransaction() 内，与其余 seed 共用同一事务。
 */
function seedWorkbenchMenus(t: number): void {
  const db = getDb()
  const putMenu = db.prepare(
    `INSERT OR IGNORE INTO menu_items
     (id, label, icon, route_name, route_query, parent_id, group_name, sort_order, visible, disabled,
      badge, accent_color, builtin, customized, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`
  )
  for (const m of DEFAULT_WORKBENCH_MENU_ITEMS) {
    putMenu.run(
      m.id,
      m.label,
      m.icon,
      m.routeName,
      m.routeQuery ? JSON.stringify(m.routeQuery) : null,
      m.parentId,
      m.group,
      m.sortOrder,
      m.visible ? 1 : 0,
      m.disabled ? 1 : 0,
      m.badge,
      m.accentColor,
      t,
      t
    )
  }
  const putCategory = db.prepare(
    `INSERT OR IGNORE INTO menu_categories
     (code, label, icon, sort_order, show_in_menu, builtin, customized, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, 0, ?, ?)`
  )
  for (const c of DEFAULT_WORKBENCH_CATEGORIES) {
    putCategory.run(c.code, c.label, c.icon, c.sortOrder, c.showInMenu ? 1 : 0, t, t)
  }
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
    // 纯字符串登记：dashboard_* 仍为后续预留；
    // todo_* / project_* / menu_* 已落地（不参与工具自动建表命名空间）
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

    seedWorkbenchMenus(t)

    // 分类 / 标记字典：检查 project_dict 是否已存在相关项，缺则生成。
    // INSERT OR IGNORE 保证幂等；customized=1 的用户项与已有内置项都不会被覆盖。
    const putDict = db.prepare(
      `INSERT OR IGNORE INTO project_dict
       (type, code, label, icon, sort_order, builtin, customized, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, 0, ?, ?)`
    )
    for (const d of PROJECT_DICT_SEED) {
      putDict.run(d.type, d.code, d.label, d.icon ?? null, d.sortOrder, t, t)
    }

    // 「任务」默认菜单已由「待办」取代：清掉未自定义的历史内置行，
    // 让任何数据目录（含切换后的旧库）都收敛到新默认值，不需要迁移。
    db.prepare("DELETE FROM menu_items WHERE id = 'task' AND customized = 0").run()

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

/** 幂等建表 + seed（每次启动、每次切换数据目录都会执行） */
export function ensureSchema(): void {
  const db = getDb()
  const problems = validateToolIds()
  if (problems.length) mwarn('db', 'TOOL_IDS 自检未通过', problems)

  // 资料库改为文本片段库（2026-12-08）：旧表有 ref_path / 无 content，直接重建
  {
    const exists = db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'project_asset'").get()
    if (exists) {
      const cols = db.prepare('PRAGMA table_info(project_asset)').all() as unknown as { name: string }[]
      const isLegacy = cols.some((c) => c.name === 'ref_path') || !cols.some((c) => c.name === 'content')
      if (isLegacy) {
        db.exec('DROP TABLE IF EXISTS project_asset')
        mwarn('db', '已重建 project_asset（资料库改为文本片段库）')
      }
    }
  }
  db.exec(GLOBAL_DDL)

  // 快捷短语三表：2026-12-09 起去掉 data_json 快照，改为拆分列（pinned / favorite / last_edited_at / …）。
  // 旧库按用户确认直接重建、数据丢弃，并清掉该工具的配置与目录历史，避免快捷键指向已删条目。
  // 判定条件必须是「表存在且仍有 data_json 列」：重建后的新表没有该列，重复启动不会再次清空。
  {
    const legacyTables = [
      'tool_quick_phrase_item_stats', // 子表先删，避免外键/级联挡住
      'tool_quick_phrase_items',
      'tool_quick_phrase_groups'
    ]
    let rebuilt = 0
    for (const table of legacyTables) {
      const exists = db
        .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(table)
      if (!exists) continue
      const cols = db.prepare(`PRAGMA table_info(${table})`).all() as unknown as {
        name: string
      }[]
      if (!cols.some((c) => c.name === 'data_json')) continue
      db.exec(`DROP TABLE IF EXISTS ${table}`)
      rebuilt++
    }
    if (rebuilt > 0) {
      db.prepare("DELETE FROM tool_config WHERE tool_id = 'quick-phrase'").run()
      db.prepare("DELETE FROM tool_dir_history WHERE tool_id = 'quick-phrase'").run()
      // v4 之前的每工具旧表：一并删掉，避免紧随其后的 v4 迁移又把失效快捷键/目录历史搬回统一表
      const prefix = prefixOf('quick-phrase')
      for (const legacy of [`${prefix}_config`, `${prefix}_dir_history`]) {
        db.exec(`DROP TABLE IF EXISTS "${legacy}"`)
      }
      mwarn(
        'db',
        `已重建快捷短语三表（data_json → 拆分列，${rebuilt} 张），旧短语、快捷键与偏好已按约定清空`
      )
    }
  }

  // HAR / JSON 格式化会话表：2026-12-09 去掉与列完全重复的 data_json。
  // 旧会话按用户确认直接清空，同时删掉这两个工具的配置（activeId / indent）与目录历史，
  // 避免 activeId 指向已不存在的会话。判据同样是「表存在且仍有 data_json 列」。
  {
    const legacyTables = ['tool_har_viewer_sessions', 'tool_json_formatter_sessions']
    let dropped = 0
    for (const table of legacyTables) {
      const exists = db
        .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(table)
      if (!exists) continue
      const cols = db.prepare(`PRAGMA table_info(${table})`).all() as unknown as {
        name: string
      }[]
      if (!cols.some((c) => c.name === 'data_json')) continue
      db.exec(`DROP TABLE IF EXISTS "${table}"`)
      dropped++
    }
    if (dropped > 0) {
      const dropConfig = db.prepare('DELETE FROM tool_config WHERE tool_id = ?')
      const dropHistory = db.prepare('DELETE FROM tool_dir_history WHERE tool_id = ?')
      for (const toolId of ['har-viewer', 'json-formatter']) {
        dropConfig.run(toolId)
        dropHistory.run(toolId)
      }
      mwarn('db', `已重建 HAR / JSON 会话表（去掉 data_json，${dropped} 张），旧会话与相关配置已清空`)
    }
  }

  db.exec(EXCLUSIVE_DDL)
  // 兼容已建好的库：补齐工作台展示元数据列
  ensureColumn('menu_items', 'parent_id', 'TEXT')
  // 项目二级菜单的导航 query（JSON 字符串）；内置项元数据，客户端不可写
  ensureColumn('menu_items', 'route_query', 'TEXT')
  // 项目标签：老库没有 tags_json，补齐后由仓储读写（无索引，直接可用）
  ensureColumn('project', 'tags_json', "TEXT NOT NULL DEFAULT '[]'")
  // 索引必须晚于补列：老库的 menu_items 原本没有 parent_id
  db.exec(`CREATE INDEX IF NOT EXISTS idx_menu_items_parent_order
    ON menu_items(parent_id, sort_order, id)`)
  ensureColumn('tool_registry', 'meta_json', "TEXT NOT NULL DEFAULT '{}'")
  ensureColumn('tool_registry', 'customized', 'INTEGER NOT NULL DEFAULT 0')
  // 任务域扁平化（2026-12-08）：工作项层已移除，提示词改挂任务。
  // 不写迁移、不升 SCHEMA_VERSION：直接幂等删表，旧数据不保留（用户已确认）。
  const legacy = ['project_change', 'project_work_item']
  // 资料库改为文本片段库（2026-12-08）：旧的 ref_path/行号字段不再使用，直接重建
  for (const table of legacy) {
    const row = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)
    if (row) {
      db.exec(`DROP TABLE IF EXISTS ${table}`)
      mwarn('db', `已移除旧表 ${table}（任务域扁平化）`)
    }
  }
  ensureColumn('project_task', 'module_id', 'TEXT')
  // 任务类型（2026-12-09）：老任务默认普通任务；CHECK 只在新库建表时生效
  ensureColumn('project_task', 'kind', "TEXT NOT NULL DEFAULT 'task'")
  // 索引必须晚于补列：老库的 project_task 原本没有 module_id
  db.exec(`CREATE INDEX IF NOT EXISTS idx_project_task_module
    ON project_task (module_id, sort_order, id)`)

  // 提示词软删除（2026-12-09）：删除进提示词回收站，可恢复；统计口径全部排除已删除
  ensureColumn('project_prompt', 'is_deleted', 'INTEGER NOT NULL DEFAULT 0')
  ensureColumn('project_prompt', 'deleted_at', 'INTEGER')
  // 索引必须晚于补列：老库的 project_prompt 原本没有 is_deleted
  db.exec(`CREATE INDEX IF NOT EXISTS idx_project_prompt_active
    ON project_prompt (task_id, is_deleted, sort_order, id)`)

  // 待办到期提醒（2026-12-09）：reminded_at 记录最后一次提醒时间，按本地日期去重
  ensureColumn('todo_item', 'reminded_at', 'INTEGER')
  // 待办截止时间（2026-12-09）：0=仅日期（due_at 为当天 00:00），1=精确到分钟
  ensureColumn('todo_item', 'due_has_time', 'INTEGER NOT NULL DEFAULT 0')
  db.exec(`CREATE INDEX IF NOT EXISTS idx_todo_item_due
    ON todo_item (is_deleted, status, due_at)`)

  // 任务序号（2026-12-08）：项目内 1 起，只增不减；老库按创建时间一次性回填
  ensureColumn('project_task', 'seq', 'INTEGER NOT NULL DEFAULT 0')
  db.exec(`CREATE INDEX IF NOT EXISTS idx_project_task_seq
    ON project_task (project_id, seq)`)
  const seqFilled = db
    .prepare(
      `SELECT COUNT(*) AS n FROM project_task t
       WHERE t.seq = 0
         AND EXISTS (SELECT 1 FROM project_task x WHERE x.id = t.id)`
    )
    .get() as { n: number } | undefined
  if (Number(seqFilled?.n ?? 0) > 0) {
    db.exec(`UPDATE project_task SET seq = (
      SELECT COUNT(*) FROM project_task t2
      WHERE COALESCE(t2.project_id, '') = COALESCE(project_task.project_id, '')
        AND (t2.created_at < project_task.created_at
             OR (t2.created_at = project_task.created_at AND t2.id <= project_task.id))
    ) WHERE seq = 0`)
    mlog('db', `已为 ${seqFilled?.n ?? 0} 个历史任务回填序号`)
  }
  // 资料库分类改口径（2026-12-08）：清掉旧的 business/field/api/config，由 seedGlobal 补新值
  {
    const removed = db
      .prepare("DELETE FROM project_dict WHERE type = 'asset_category' AND code NOT IN ('role','rule','format','context','other')")
      .run()
    if (Number(removed.changes ?? 0) > 0) {
      mlog('db', `已清理 ${removed.changes} 条旧资料分类字典`)
    }
  }
  seedGlobal()
  mlog('db', `ensureSchema 完成 · ${TOOL_IDS.length} 个工具 · config/dir_history 已收敛为统一表`)
}
