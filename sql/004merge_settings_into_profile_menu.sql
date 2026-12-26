-- 设置二级菜单合并到左下角悬浮菜单：移除旧的「设置」导航树。
-- 保留用户自建菜单；若它挂在即将移除的内置项下面，则提升为一级菜单。
UPDATE menu_items
SET parent_id = NULL, updated_at = CAST(strftime('%s','now') AS INTEGER) * 1000
WHERE builtin = 0
  AND parent_id IN ('settings', 'settings-app', 'settings-menu-items', 'settings-categories', 'settings-layout');

DELETE FROM menu_items
WHERE builtin = 1
  AND id IN ('settings', 'settings-app', 'settings-menu-items', 'settings-categories', 'settings-layout');
