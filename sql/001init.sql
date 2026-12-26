-- xxdl-tools 数据库初始基线。
--
-- 本文件只在没有任何应用表/索引的空数据库上执行一次；
-- 已运行的数据库以 schema_migrations 中的文件名和 SHA-256 为准确认是否执行。
-- 发布后不可修改、删除或重命名；后续变更请新增 002xxx.sql、003xxx.sql。

-- 迁移执行历史（由执行器在完成本文件后写入自己的记录）
CREATE TABLE schema_migrations (
  filename TEXT PRIMARY KEY,
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  executed_at INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL CHECK (duration_ms >= 0),
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0)
);

-- 表结构（来自 2026-12-26 当前 workbench.db 的实际 sqlite_schema）
CREATE TABLE menu_categories (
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

CREATE TABLE menu_items (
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
, route_query TEXT);

CREATE TABLE project (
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
, tags_json TEXT NOT NULL DEFAULT '[]');

CREATE TABLE project_asset (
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

CREATE TABLE project_dict (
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

CREATE TABLE project_lead (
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

CREATE TABLE project_link (
  id TEXT PRIMARY KEY,
  from_type TEXT NOT NULL CHECK (from_type IN ('work_item','change')),
  from_id TEXT NOT NULL,
  to_type TEXT NOT NULL CHECK (to_type IN ('asset','phrase')),
  to_id TEXT NOT NULL,
  to_group_id TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (from_type, from_id, to_type, to_id)
);

CREATE TABLE project_module (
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

CREATE TABLE project_prompt (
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
, is_deleted INTEGER NOT NULL DEFAULT 0, deleted_at INTEGER);

CREATE TABLE project_task (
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
  is_deleted INTEGER NOT NULL DEFAULT 0 CHECK (is_deleted IN (0,1)),
  deleted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
, kind TEXT NOT NULL DEFAULT 'task');

CREATE TABLE schema_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE todo_item (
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
, reminded_at INTEGER, due_has_time INTEGER NOT NULL DEFAULT 0);

CREATE TABLE tool_config (
  tool_id TEXT PRIMARY KEY,
  data_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE tool_dir_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tool_id TEXT NOT NULL,
  slot TEXT NOT NULL,
  path TEXT NOT NULL,
  used_at INTEGER NOT NULL,
  meta_json TEXT,
  UNIQUE (tool_id, slot, path)
);

CREATE TABLE tool_har_viewer_sessions (
  id TEXT PRIMARY KEY,
  name TEXT,
  path TEXT,
  entry_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE tool_json_formatter_sessions (
  id TEXT PRIMARY KEY,
  name TEXT,
  content TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE tool_quick_phrase_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE tool_quick_phrase_item_stats (
  item_id TEXT PRIMARY KEY REFERENCES tool_quick_phrase_items(id) ON DELETE CASCADE,
  edit_count INTEGER NOT NULL DEFAULT 0,
  copy_count INTEGER NOT NULL DEFAULT 0,
  last_edited_at INTEGER,
  last_copied_at INTEGER,
  last_used_at INTEGER,
  updated_at INTEGER NOT NULL
);

CREATE TABLE tool_quick_phrase_items (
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

CREATE TABLE tool_registry (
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

CREATE TABLE tool_state (
  tool_id TEXT PRIMARY KEY,
  sort_order INTEGER NOT NULL DEFAULT 0,
  category_override TEXT,
  last_opened_at INTEGER,
  open_count INTEGER NOT NULL DEFAULT 0,
  max_history_override INTEGER,
  layout_json TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE tool_watermark_presets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  data_json TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE window_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  x INTEGER,
  y INTEGER,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  maximized INTEGER NOT NULL DEFAULT 0,
  display_id INTEGER,
  updated_at INTEGER NOT NULL
);

CREATE TABLE workbench_config (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 索引
CREATE INDEX idx_menu_categories_order
  ON menu_categories(sort_order, code);

CREATE INDEX idx_menu_items_group_order
  ON menu_items(group_name, sort_order, id);

CREATE INDEX idx_menu_items_parent_order
    ON menu_items(parent_id, sort_order, id);

CREATE INDEX idx_project_asset_project
  ON project_asset (project_id, is_deleted, sort_order);

CREATE INDEX idx_project_asset_use
  ON project_asset (use_count DESC, updated_at DESC);

CREATE INDEX idx_project_lead_project
  ON project_lead (project_id, is_deleted, sort_order);

CREATE INDEX idx_project_lead_status
  ON project_lead (status, is_deleted);

CREATE INDEX idx_project_list
  ON project (is_deleted, is_archived, sort_order, id);

CREATE INDEX idx_project_module_project
  ON project_module (project_id, is_deleted, sort_order);

CREATE INDEX idx_project_prompt_active
    ON project_prompt (task_id, is_deleted, sort_order, id);

CREATE INDEX idx_project_prompt_project
  ON project_prompt (project_id, updated_at);

CREATE INDEX idx_project_prompt_task
  ON project_prompt (task_id, sort_order, id);

CREATE INDEX idx_project_task_module
    ON project_task (module_id, sort_order, id);

CREATE INDEX idx_project_task_project
  ON project_task (project_id, sort_order, id);

CREATE INDEX idx_project_task_seq
    ON project_task (project_id, seq);

CREATE INDEX idx_qp_items_group ON tool_quick_phrase_items (group_id, sort_order);

CREATE INDEX idx_todo_item_due
    ON todo_item (is_deleted, status, due_at);

CREATE INDEX idx_todo_item_list
  ON todo_item (is_deleted, status, sort_order, created_at);

CREATE INDEX idx_todo_item_project
  ON todo_item (project_id, is_deleted);

CREATE INDEX idx_tool_dir_history
  ON tool_dir_history (tool_id, slot, used_at DESC);

CREATE INDEX idx_tool_dir_history_tool
  ON tool_dir_history (tool_id);

-- 内置菜单、分类、字典与工具注册表默认值
INSERT INTO menu_items (id, label, icon, route_name, route_query, parent_id, group_name, sort_order, visible, disabled, badge, accent_color, builtin, customized, created_at, updated_at) VALUES
  ('dashboard', '工作台', 'i-heroicons-squares-2x2', 'dashboard', NULL, NULL, 'main', 0, 1, 0, NULL, '#6366f1', 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('project-list', '项目列表', 'i-heroicons-squares-2x2', 'project', '{"view":"active","tab":"projects"}', 'project', 'main', 0, 1, 0, NULL, NULL, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('project-assets', '资料库', 'i-heroicons-bookmark-square', 'project', '{"view":"active","tab":"assets"}', 'project', 'main', 1, 1, 0, NULL, NULL, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('tools', '工具管理', 'i-heroicons-wrench-screwdriver', 'tool-manage', NULL, NULL, 'main', 1, 1, 0, NULL, NULL, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('project', '项目', 'i-heroicons-folder', 'project', NULL, NULL, 'main', 2, 1, 0, NULL, '#8b5cf6', 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('project-archived', '归档', 'i-heroicons-archive-box', 'project', '{"view":"archived","tab":"projects"}', 'project', 'main', 2, 1, 0, NULL, NULL, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('project-trash', '回收站', 'i-heroicons-trash', 'project', '{"view":"trash","tab":"projects"}', 'project', 'main', 3, 1, 0, NULL, NULL, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('tasks', '任务', 'i-heroicons-clipboard-document-list', 'tasks', NULL, NULL, 'main', 3, 1, 0, NULL, '#4f6ef7', 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('todo', '待办', 'i-heroicons-check-circle', 'todo', NULL, NULL, 'main', 3, 1, 0, NULL, '#10b981', 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('settings', '设置', 'i-heroicons-cog-6-tooth', NULL, NULL, NULL, 'system', 20, 1, 0, NULL, NULL, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('settings-app', '应用设置', 'i-heroicons-cog-6-tooth', 'settings', NULL, 'settings', 'system', 21, 1, 0, NULL, NULL, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('settings-menu-items', '菜单项管理', 'i-heroicons-bars-3-bottom-left', 'settings-menu-items', NULL, 'settings', 'system', 22, 1, 0, NULL, NULL, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('settings-categories', '工具分类维护', 'i-heroicons-tag', 'settings-categories', NULL, 'settings', 'system', 23, 1, 0, NULL, NULL, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('settings-layout', '菜单栏显示', 'i-heroicons-adjustments-horizontal', 'settings-layout', NULL, 'settings', 'system', 24, 1, 0, NULL, NULL, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000);

INSERT INTO menu_categories (code, label, icon, sort_order, show_in_menu, builtin, customized, created_at, updated_at) VALUES
  ('development', '开发工具', 'i-heroicons-code-bracket', 100, 1, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('image', '图片处理', 'i-heroicons-photo', 200, 1, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('text', '文本处理', 'i-heroicons-document-text', 300, 1, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('security', '安全加密', 'i-heroicons-shield-check', 400, 1, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('data', '数据转换', 'i-heroicons-arrows-right-left', 500, 1, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('design', '设计创作', 'i-heroicons-sparkles', 600, 1, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000);

INSERT INTO project_dict (type, code, label, icon, sort_order, builtin, customized, created_at, updated_at) VALUES
  ('asset_category', 'role', '角色', 'i-heroicons-user-circle', 100, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('asset_category', 'rule', '规则', 'i-heroicons-no-symbol', 200, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('asset_category', 'format', '格式', 'i-heroicons-document-text', 300, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('asset_category', 'context', '上下文', 'i-heroicons-book-open', 400, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('asset_category', 'other', '其他', 'i-heroicons-ellipsis-horizontal-circle', 500, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('asset_tag', '设计', '设计', 'i-heroicons-paint-brush', 100, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('asset_tag', '参考', '参考', 'i-heroicons-book-open', 200, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('asset_tag', '链接', '链接', 'i-heroicons-link', 300, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('asset_tag', '截图', '截图', 'i-heroicons-photo', 400, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('asset_tag', '规范', '规范', 'i-heroicons-clipboard-document-check', 500, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('asset_tag', '接口', '接口', 'i-heroicons-arrows-right-left', 600, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('lead_priority', 'high', '高', 'i-heroicons-arrow-up', 100, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('lead_priority', 'mid', '中', 'i-heroicons-minus', 200, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('lead_priority', 'low', '低', 'i-heroicons-arrow-down', 300, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('lead_source', 'social', '社媒', 'i-heroicons-chat-bubble-left-right', 100, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('lead_source', 'feedback', '反馈', 'i-heroicons-chat-bubble-bottom-center-text', 200, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('lead_source', 'idea', '灵感', 'i-heroicons-light-bulb', 300, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('lead_source', 'competitor', '竞品', 'i-heroicons-presentation-chart-bar', 400, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('lead_source', 'ref', '参考', 'i-heroicons-book-open', 500, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('lead_status', 'new', '新线索', 'i-heroicons-sparkles', 100, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('lead_status', 'following', '跟进中', 'i-heroicons-arrow-path', 200, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('lead_status', 'converted', '已转化', 'i-heroicons-check-badge', 300, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('lead_status', 'dropped', '已搁置', 'i-heroicons-archive-box', 400, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('project_tag', '工作台', '工作台', 'i-heroicons-squares-2x2', 100, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('project_tag', '前端', '前端', 'i-heroicons-code-bracket', 200, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('project_tag', '后端', '后端', 'i-heroicons-server', 300, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('project_tag', '自用', '自用', 'i-heroicons-user', 400, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('project_tag', '工具', '工具', 'i-heroicons-wrench-screwdriver', 500, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('project_tag', '设计', '设计', 'i-heroicons-paint-brush', 600, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('project_tag', '文档', '文档', 'i-heroicons-document-text', 700, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('project_tag', '实验', '实验', 'i-heroicons-beaker', 800, 1, 0, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000);

-- 工作台初始设置（不复制用户定制）
INSERT INTO workbench_config (key, value_json, updated_at) VALUES
  ('max_history_records', '20', CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('app_settings', '{"theme":"light","profile":{"displayName":"本地工作台","signature":"offline · local","avatar":null,"workspaceName":"工作台","workspaceAvatar":null},"accentColor":null,"surfaceTone":"neutral","pinnedTools":[],"pinnedTasks":[],"sidebarCollapsed":false,"sidebarPinned":false,"menuPosition":"left","menuDensity":"detailed","showToolCategories":true,"todoReminders":true}', CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('data_dir_setup_dismissed', 'false', CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('workbench_layout', '{}', CAST(strftime('%s','now') AS INTEGER) * 1000);

-- 仅保留确定性的基线元数据；created_at/app_version/schema_version 属于运行时旧事实，不再写入
INSERT INTO schema_meta (key, value, updated_at) VALUES
  ('registry_meta_version', '1', CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('reserved_namespaces', 'dashboard_*,todo_*,project_*,menu_*', CAST(strftime('%s','now') AS INTEGER) * 1000);

-- 工具注册表和默认排序/状态（运行时打开次数、最近时间、自定义布局不写入）
INSERT INTO tool_registry (tool_id, name, category, icon, accent_color, configurable, enabled, route, meta_json, customized, created_at) VALUES
  ('base64', 'Base64 编解码', 'security', 'i-heroicons-hashtag', '#ec4899', 0, 1, '/tools/base64', '{"description":"Base64 编码/解码，支持图片转 Base64","tags":["安全"],"rating":4.7}', 0, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('fenxi-tools', '分析云素材工具', 'data', 'i-heroicons-circle-stack', '#8b5cf6', 0, 1, '/tools/fenxi-tools', '{"description":"五步走：选工作目录 → 配 .env 连库 → 导入清单建素材目录 → 编辑 req.json → 查库汇总输出占位符模板","tags":["数据","业务"],"rating":4.5}', 0, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('file-rename', '文件批量重命名', 'image', 'i-heroicons-pencil-square', '#8b5cf6', 0, 1, '/tools/file-rename', '{"description":"递归遍历目录批量改名，支持前后缀追加、变量模板重排、查找替换，带改前改后预览","tags":["图片","文件"],"rating":4.5}', 0, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('har-viewer', 'HAR 查看', 'development', 'i-heroicons-wifi', '#06b6d4', 0, 1, '/tools/har-viewer', '{"description":"打开并解析 HAR 文件，多文件同时查看请求/响应详情与耗时瀑布","tags":["开发"],"rating":4.8}', 0, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('image-hosting', '图床工具', 'image', 'i-heroicons-cloud-arrow-up', '#06b6d4', 0, 1, '/tools/image-hosting', '{"description":"配置阿里云 OSS，粘贴图片自动上传，查看最近上传列表","tags":["图片","图床"],"rating":4}', 0, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('image-watermark', '批量图片加水印', 'image', 'i-heroicons-paint-brush', '#06b6d4', 0, 1, '/tools/image-watermark', '{"description":"递归遍历目录批量给图片加水印，复用 DOCX/PPT 水印预设，支持覆盖/复制/输出到新目录","tags":["图片","水印"],"rating":4.5}', 0, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('json-formatter', 'JSON 格式化', 'development', 'i-heroicons-braces', '#6366f1', 0, 1, '/tools/json-formatter', '{"description":"JSON 格式化、压缩、校验与语法高亮，支持多会话管理","tags":["开发"],"rating":4.9}', 0, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('quick-phrase', '快捷短语批量管理', 'text', 'i-heroicons-chat-bubble-left-right', '#6366f1', 0, 1, '/tools/quick-phrase', '{"description":"分组管理常用短语，支持变量占位符、热度排序、批量操作与导入导出，一个分组对应一个 JSON 文件","tags":["文本","效率"],"rating":4.8}', 0, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('timestamp', '时间戳转换', 'development', 'i-heroicons-clock', '#10b981', 0, 1, '/tools/timestamp', '{"description":"Unix 时间戳与日期互转，支持多种格式输出","tags":["开发"],"rating":4.8}', 0, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('video-watermark', '批量视频加水印', 'image', 'i-heroicons-video-camera', '#f43f5e', 0, 1, '/tools/video-watermark', '{"description":"批量给视频加水印，复用同一份水印预设，支持平铺与全屏移动水印，输出统一 MP4","tags":["视频","水印"],"rating":4.5}', 0, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('watermark', 'DOCX/PPT 水印添加', 'image', 'i-heroicons-photo', '#06b6d4', 0, 1, '/tools/watermark', '{"description":"给 Word/PPT 文档中的图片批量添加文字或图片水印","tags":["图片","文档"],"rating":4}', 0, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('watermark-manager', '水印管理', 'image', 'i-heroicons-swatch', '#06b6d4', 0, 1, '/tools/watermark-manager', '{"description":"集中维护水印预设：内容组、透明度、平铺间距、旋转与缩放，两处加水印工具共用","tags":["水印","预设"],"rating":4.5}', 0, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('yingdao-study', '影刀学习时长', 'development', 'i-heroicons-play-circle', '#f59e0b', 0, 1, '/tools/yingdao-study', '{"description":"影刀学习时长回溯计算，自动生成请求并发送","tags":["开发","业务"],"rating":4.5}', 0, CAST(strftime('%s','now') AS INTEGER) * 1000);

INSERT INTO tool_state (tool_id, sort_order, category_override, last_opened_at, open_count, max_history_override, layout_json, updated_at) VALUES
  ('timestamp', 0, NULL, NULL, 0, NULL, NULL, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('json-formatter', 1, NULL, NULL, 0, NULL, NULL, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('har-viewer', 2, NULL, NULL, 0, NULL, NULL, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('base64', 3, NULL, NULL, 0, NULL, NULL, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('yingdao-study', 4, NULL, NULL, 0, NULL, NULL, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('watermark-manager', 5, NULL, NULL, 0, NULL, NULL, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('watermark', 6, NULL, NULL, 0, NULL, NULL, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('file-rename', 7, NULL, NULL, 0, NULL, NULL, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('image-watermark', 8, NULL, NULL, 0, NULL, NULL, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('video-watermark', 9, NULL, NULL, 0, NULL, NULL, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('image-hosting', 10, NULL, NULL, 0, NULL, NULL, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('fenxi-tools', 11, NULL, NULL, 0, NULL, NULL, CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('quick-phrase', 12, NULL, NULL, 0, NULL, NULL, CAST(strftime('%s','now') AS INTEGER) * 1000);
