import { getDb } from '../connection'
import { withTransaction } from '../transaction'
import { getAppSettings } from './workbenchConfig'
import { listWorkbenchTools } from './toolRegistry'
import {
  DEFAULT_WORKBENCH_MENU_ITEMS,
  DEFAULT_WORKBENCH_CATEGORIES,
  WORKBENCH_MENU_ROUTE_WHITELIST
} from '../../../shared/types/workbench-menu'
import type {
  WorkbenchMenuItem,
  WorkbenchCategory,
  WorkbenchMenuGroup,
  WorkbenchMenuRouteName,
  WorkbenchMenuLayout
} from '../../../shared/types/workbench-menu'

/**
 * 工作台菜单项 / 工具分类的读写入口。
 *
 * 单一真源：menu_items / menu_categories 两张表；布局配置仍在
 * workbench_config.app_settings（这里只读聚合，不写）。
 * 分类表只存展示元数据，工具归属始终在 tool_state.category_override。
 */

type MenuItemRow = {
  id: string
  label: string
  icon: string
  route_name: string | null
  route_query: string | null
  parent_id: string | null
  group_name: string
  sort_order: number
  visible: number
  disabled: number
  badge: string | null
  accent_color: string | null
  builtin: number
  customized: number
  created_at: number
  updated_at: number
}

type CategoryRow = {
  code: string
  label: string
  icon: string
  sort_order: number
  show_in_menu: number
  builtin: number
  customized: number
  created_at: number
  updated_at: number
}

/** IPC 层校验后传入的菜单项；id 为 '' 表示新建（由主进程生成） */
export interface MenuItemInput {
  id: string
  label: string
  icon: string
  routeName: WorkbenchMenuRouteName | null
  parentId: string | null
  group: WorkbenchMenuGroup
  sortOrder: number
  visible: boolean
  disabled: boolean
  badge: string | null
  accentColor: string | null
}

/** IPC 层校验后传入的分类；code 为 '' 表示新建（由主进程生成） */
export interface CategoryInput {
  code: string
  label: string
  icon: string
  sortOrder: number
  showInMenu: boolean
}

/** route_query 是内置元数据 JSON；坏数据一律按「无 query」处理，不影响菜单可用性 */
function parseRouteQuery(raw: string | null): Record<string, string> | null {
  if (!raw) return null
  try {
    const o: unknown = JSON.parse(raw)
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
      if (typeof v === 'string' && k.length <= 32 && v.length <= 64) out[k] = v
    }
    return Object.keys(out).length ? out : null
  } catch {
    return null
  }
}

function toMenuItem(row: MenuItemRow): WorkbenchMenuItem {
  return {
    id: row.id,
    label: row.label,
    icon: row.icon,
    routeName: (row.route_name ?? null) as WorkbenchMenuRouteName | null,
    routeQuery: parseRouteQuery(row.route_query ?? null),
    parentId: row.parent_id ?? null,
    group: row.group_name as WorkbenchMenuGroup,
    sortOrder: row.sort_order,
    visible: !!row.visible,
    disabled: !!row.disabled,
    badge: row.badge ?? null,
    accentColor: row.accent_color ?? null,
    builtin: !!row.builtin,
    customized: !!row.customized
  }
}

function toCategory(row: CategoryRow, toolCount: number): WorkbenchCategory {
  return {
    code: row.code,
    label: row.label,
    icon: row.icon,
    sortOrder: row.sort_order,
    showInMenu: !!row.show_in_menu,
    builtin: !!row.builtin,
    customized: !!row.customized,
    toolCount
  }
}

/** 自定义 id 由主进程生成，不接受客户端任意指定 */
function newId(prefix: string, seq: number): string {
  return `${prefix}-${Date.now().toString(36)}-${seq.toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 7)}`
}

const DEFAULT_MENU_MAP = new Map(DEFAULT_WORKBENCH_MENU_ITEMS.map((m) => [m.id, m]))
const DEFAULT_CATEGORY_MAP = new Map(DEFAULT_WORKBENCH_CATEGORIES.map((c) => [c.code, c]))

/** 内置项是否偏离默认展示字段（visible/disabled/showInMenu 属运行态，不参与） */
function menuCustomized(def: WorkbenchMenuItem | undefined, i: MenuItemInput): boolean {
  if (!def) return false
  return (
    def.label !== i.label ||
    def.icon !== i.icon ||
    def.routeName !== i.routeName ||
    def.parentId !== i.parentId ||
    def.group !== i.group ||
    def.sortOrder !== i.sortOrder ||
    def.badge !== i.badge ||
    def.accentColor !== i.accentColor
  )
}

function categoryCustomized(def: WorkbenchCategory | undefined, i: CategoryInput): boolean {
  if (!def) return false
  return def.label !== i.label || def.icon !== i.icon || def.sortOrder !== i.sortOrder
}

// ——— 读 ———

export function listMenuItems(): WorkbenchMenuItem[] {
  const rows = getDb()
    .prepare('SELECT * FROM menu_items ORDER BY group_name, sort_order, id')
    .all() as unknown as MenuItemRow[]
  return rows.map(toMenuItem)
}

/** 分类的 toolCount 按 effectiveCategory 实时统计（不入库） */
export function listCategories(): WorkbenchCategory[] {
  const rows = getDb()
    .prepare('SELECT * FROM menu_categories ORDER BY sort_order, code')
    .all() as unknown as CategoryRow[]
  const counts = new Map<string, number>()
  for (const t of listWorkbenchTools()) {
    counts.set(t.effectiveCategory, (counts.get(t.effectiveCategory) ?? 0) + 1)
  }
  return rows.map((r) => toCategory(r, counts.get(r.code) ?? 0))
}

/** GET_MENUS 用：布局只读聚合自 app_settings，写入走 settings:set */
export function getMenuLayout(): WorkbenchMenuLayout {
  const s = getAppSettings()
  return { position: s.menuPosition, density: s.menuDensity }
}

export function menuItemExists(id: string): boolean {
  return !!getDb().prepare('SELECT 1 FROM menu_items WHERE id = ?').get(id)
}

/** 分类是否存在（供 toolState.setToolLayout 校验 category_override） */
export function categoryExists(code: string): boolean {
  if (!code || code === 'all') return false
  return !!getDb().prepare('SELECT 1 FROM menu_categories WHERE code = ?').get(code)
}

// ——— 写 ———

/**
 * 只支持一级 / 两级菜单：父子成环、指向不存在项、出现三级嵌套的 parent_id 一律清空。
 * 在整批写入后调用，保证无论客户端传了什么组合，DB 里都不会出现孤儿或三级菜单。
 */
function normalizeParentLinks(db: ReturnType<typeof getDb>, t: number): void {
  const rows = db.prepare('SELECT id, parent_id FROM menu_items').all() as unknown as {
    id: string
    parent_id: string | null
  }[]
  const byId = new Map(rows.map((r) => [r.id, r]))
  const clear = db.prepare('UPDATE menu_items SET parent_id = NULL, updated_at = ? WHERE id = ?')
  for (const r of rows) {
    const pid = r.parent_id
    if (!pid) continue
    const parent = byId.get(pid)
    if (!parent || pid === r.id || parent.parent_id) clear.run(t, r.id)
  }
}

/**
 * 整批替换菜单项：
 *  - 内置项（builtin=1）永不删除；不在提交列表里则保持 DB 现值不动。
 *  - 自定义项（builtin=0）不在提交列表里则删除。
 *  - 新建项 id 由主进程生成，回传全量给渲染层覆盖，保证下次提交 id 稳定。
 *  - customized 由主进程按「是否偏离内置默认展示字段」计算，不接受客户端写入。
 */
export function replaceMenuItems(inputs: MenuItemInput[]): WorkbenchMenuItem[] {
  return withTransaction(() => {
    const db = getDb()
    const t = Date.now()
    const existing = db.prepare('SELECT * FROM menu_items').all() as unknown as MenuItemRow[]
    const existingMap = new Map(existing.map((r) => [r.id, r]))

    const upsert = db.prepare(
      `INSERT INTO menu_items
       (id, label, icon, route_name, parent_id, group_name, sort_order, visible, disabled,
        badge, accent_color, builtin, customized, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         label = excluded.label,
         icon = excluded.icon,
         route_name = excluded.route_name,
         parent_id = excluded.parent_id,
         group_name = excluded.group_name,
         sort_order = excluded.sort_order,
         visible = excluded.visible,
         disabled = excluded.disabled,
         badge = excluded.badge,
         accent_color = excluded.accent_color,
         builtin = menu_items.builtin,
         customized = excluded.customized,
         updated_at = excluded.updated_at`
    )

    const keepIds = new Set<string>()
    let seq = 0
    for (const i of inputs) {
      const row = i.id ? existingMap.get(i.id) : undefined
      // 客户端指定的新 id 若已存在则视为更新；否则忽略其取值、由主进程生成
      const id = row ? row.id : newId('menu', seq++)
      const builtin = row ? !!row.builtin : false
      // 内置项不可被客户端「改造」成自定义，也不接受自定义项冒用内置 id
      const customized = builtin ? menuCustomized(DEFAULT_MENU_MAP.get(id), i) : false
      upsert.run(
        id,
        i.label,
        i.icon,
        i.routeName,
        i.parentId,
        i.group,
        i.sortOrder,
        i.visible ? 1 : 0,
        i.disabled ? 1 : 0,
        i.badge,
        i.accentColor,
        builtin ? 1 : 0,
        customized ? 1 : 0,
        row?.created_at ?? t,
        t
      )
      keepIds.add(id)
    }

    // 只删自定义项；内置项即便没出现在提交列表里也保留
    const del = db.prepare('DELETE FROM menu_items WHERE id = ? AND builtin = 0')
    for (const r of existing) {
      if (!r.builtin && !keepIds.has(r.id)) del.run(r.id)
    }
    normalizeParentLinks(db, t)
    return listMenuItems()
  })
}

export function setMenuVisible(id: string, visible: boolean): boolean {
  const result = getDb()
    .prepare('UPDATE menu_items SET visible = ?, updated_at = ? WHERE id = ?')
    .run(visible ? 1 : 0, Date.now(), id)
  return result.changes > 0
}

/** 恢复默认：删除所有自定义项，内置项全量回填默认字段与运行态、清 customized */
export function resetMenuItems(): WorkbenchMenuItem[] {
  return withTransaction(() => {
    const db = getDb()
    const t = Date.now()
    db.prepare('DELETE FROM menu_items WHERE builtin = 0').run()
    const put = db.prepare(
      `INSERT INTO menu_items
       (id, label, icon, route_name, route_query, parent_id, group_name, sort_order, visible, disabled,
        badge, accent_color, builtin, customized, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         label = excluded.label, icon = excluded.icon,
         route_name = excluded.route_name, route_query = excluded.route_query,
         parent_id = excluded.parent_id,
         group_name = excluded.group_name,
         sort_order = excluded.sort_order, visible = excluded.visible,
         disabled = excluded.disabled, badge = excluded.badge,
         accent_color = excluded.accent_color, customized = 0,
         updated_at = excluded.updated_at`
    )
    for (const m of DEFAULT_WORKBENCH_MENU_ITEMS) {
      put.run(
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
    return listMenuItems()
  })
}

/** 整批替换分类（不含删除；删除走 deleteCategory 以级联清理工具引用） */
export function replaceCategories(inputs: CategoryInput[]): WorkbenchCategory[] {
  return withTransaction(() => {
    const db = getDb()
    const t = Date.now()
    const existing = db.prepare('SELECT * FROM menu_categories').all() as unknown as CategoryRow[]
    const existingMap = new Map(existing.map((r) => [r.code, r]))

    const upsert = db.prepare(
      `INSERT INTO menu_categories
       (code, label, icon, sort_order, show_in_menu, builtin, customized, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(code) DO UPDATE SET
         label = excluded.label, icon = excluded.icon,
         sort_order = excluded.sort_order, show_in_menu = excluded.show_in_menu,
         builtin = menu_categories.builtin, customized = excluded.customized,
         updated_at = excluded.updated_at`
    )

    let seq = 0
    for (const i of inputs) {
      const row = i.code ? existingMap.get(i.code) : undefined
      const code = row ? row.code : newId('cat', seq++)
      const builtin = row ? !!row.builtin : false
      const customized = builtin ? categoryCustomized(DEFAULT_CATEGORY_MAP.get(code), i) : false
      upsert.run(
        code,
        i.label,
        i.icon,
        i.sortOrder,
        i.showInMenu ? 1 : 0,
        builtin ? 1 : 0,
        customized ? 1 : 0,
        row?.created_at ?? t,
        t
      )
    }
    return listCategories()
  })
}

export interface DeleteCategoryResult {
  ok: boolean
  /** 因该分类被删除而回归默认分类的工具数 */
  affectedToolCount: number
  reason?: string
}

/**
 * 删除自定义分类：单事务内清掉工具引用 + 删分类。
 *  - 内置分类不可删；`all` 是虚拟筛选值，不可删。
 *  - tool_registry.category 不动（seed 每次启动回填 TOOL_META 默认值，无 UI 入口写它）。
 */
export function deleteCategory(code: string): DeleteCategoryResult {
  if (!code || code === 'all') return { ok: false, affectedToolCount: 0, reason: 'invalid-code' }
  return withTransaction(() => {
    const db = getDb()
    const row = db
      .prepare('SELECT builtin FROM menu_categories WHERE code = ?')
      .get(code) as unknown as { builtin: number } | undefined
    if (!row) return { ok: false, affectedToolCount: 0, reason: 'not-found' }
    if (row.builtin) return { ok: false, affectedToolCount: 0, reason: 'builtin' }

    const affected = db
      .prepare('SELECT COUNT(*) AS c FROM tool_state WHERE category_override = ?')
      .get(code) as unknown as { c: number }
    db.prepare(
      'UPDATE tool_state SET category_override = NULL, updated_at = ? WHERE category_override = ?'
    ).run(Date.now(), code)
    db.prepare('DELETE FROM menu_categories WHERE code = ?').run(code)
    return { ok: true, affectedToolCount: Number(affected?.c ?? 0) }
  })
}

/** 恢复默认分类：逐个删除自定义分类（含级联清理），内置项全量回填 */
export function resetCategories(): WorkbenchCategory[] {
  return withTransaction(() => {
    const db = getDb()
    const t = Date.now()
    const customs = db
      .prepare('SELECT code FROM menu_categories WHERE builtin = 0')
      .all() as unknown as { code: string }[]
    for (const c of customs) deleteCategory(c.code)

    const put = db.prepare(
      `INSERT INTO menu_categories
       (code, label, icon, sort_order, show_in_menu, builtin, customized, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, 0, ?, ?)
       ON CONFLICT(code) DO UPDATE SET
         label = excluded.label, icon = excluded.icon,
         sort_order = excluded.sort_order, show_in_menu = excluded.show_in_menu,
         customized = 0, updated_at = excluded.updated_at`
    )
    for (const c of DEFAULT_WORKBENCH_CATEGORIES) {
      put.run(c.code, c.label, c.icon, c.sortOrder, c.showInMenu ? 1 : 0, t, t)
    }
    return listCategories()
  })
}

/** routeName 白名单（IPC 校验与 repository 共用，避免两处硬编码） */
export function isAllowedRouteName(v: unknown): v is WorkbenchMenuRouteName {
  return typeof v === 'string' && (WORKBENCH_MENU_ROUTE_WHITELIST as string[]).includes(v)
}
