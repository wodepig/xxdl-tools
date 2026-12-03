import { getDb } from '../connection'
import { TOOL_IDS, TOOL_META, prefixOf } from '../../../shared/tools'
import type { ToolId } from '../../../shared/tools'
import type {
  WorkbenchTool,
  DashboardStats,
  ToolMetaPatch,
  RecentTool
} from '../../../shared/types/workbench'
import { getMaxHistoryRecords } from './workbenchConfig'

/**
 * 工作台工具注册表的读写入口：tool_registry LEFT JOIN tool_state。
 * 运行时工具清单的唯一真源就是这两张表，渲染层不再持有静态展示清单。
 */

type RegistryRow = {
  tool_id: string
  name: string
  category: string
  icon: string | null
  accent_color: string | null
  configurable: number
  enabled: number
  route: string | null
  meta_json: string
  customized: number
  sort_order: number | null
  category_override: string | null
  last_opened_at: number | null
  open_count: number | null
}

interface MetaJson {
  description?: string
  tags?: string[]
  rating?: number | null
}

function parseMeta(raw: unknown): MetaJson {
  if (typeof raw !== 'string') return {}
  try {
    const value = JSON.parse(raw) as MetaJson
    return value && typeof value === 'object' ? value : {}
  } catch {
    return {}
  }
}

function toWorkbenchTool(row: RegistryRow): WorkbenchTool {
  const meta = parseMeta(row.meta_json)
  const categoryOverride = row.category_override ?? null
  const tool: WorkbenchTool = {
    toolId: row.tool_id,
    name: row.name,
    description: typeof meta.description === 'string' ? meta.description : '',
    icon: row.icon ?? '',
    accentColor: row.accent_color ?? '',
    category: row.category,
    categoryOverride,
    effectiveCategory: categoryOverride ?? row.category,
    enabled: !!row.enabled,
    customized: !!row.customized,
    configurable: !!row.configurable,
    route: row.route ?? null,
    sortOrder: row.sort_order ?? 0,
    lastOpenedAt: row.last_opened_at ?? null,
    openCount: row.open_count ?? 0
  }
  if (typeof meta.rating === 'number') tool.rating = meta.rating
  if (Array.isArray(meta.tags)) tool.tags = meta.tags
  return tool
}

/** 单条 LEFT JOIN 取回全量工具，effectiveCategory 已合并用户分类覆盖 */
export function listWorkbenchTools(): WorkbenchTool[] {
  const rows = getDb()
    .prepare(
      `SELECT r.tool_id, r.name, r.category, r.icon, r.accent_color, r.configurable,
              r.enabled, r.route, r.meta_json, r.customized,
              s.sort_order, s.category_override, s.last_opened_at, s.open_count
       FROM tool_registry r
       LEFT JOIN tool_state s ON s.tool_id = r.tool_id
       ORDER BY COALESCE(s.sort_order, 9999), r.tool_id`
    )
    .all() as unknown as RegistryRow[]
  return rows.map(toWorkbenchTool)
}

/** 路由守卫用：注册表里不存在或已关闭都视为不可打开 */
export function isToolEnabled(toolId: string): boolean {
  const row = getDb()
    .prepare('SELECT enabled FROM tool_registry WHERE tool_id = ?')
    .get(toolId) as unknown as { enabled: number } | undefined
  return row ? !!row.enabled : false
}

export function setToolEnabled(toolId: string, enabled: boolean): boolean {
  const result = getDb()
    .prepare('UPDATE tool_registry SET enabled = ? WHERE tool_id = ?')
    .run(enabled ? 1 : 0, toolId)
  return result.changes > 0
}

/**
 * 编辑 / 恢复展示元数据。
 * customized=true 时把 patch 合并进当前值并打上用户标记；
 * customized=false 时从 TOOL_META 全量回填并把标记归 0，让后续 seed 继续托管。
 */
export function setToolMeta(
  toolId: string,
  patch: ToolMetaPatch,
  customized: boolean
): boolean {
  const db = getDb()
  const row = db
    .prepare('SELECT * FROM tool_registry WHERE tool_id = ?')
    .get(toolId) as unknown as RegistryRow | undefined
  if (!row) return false

  const meta = parseMeta(row.meta_json)
  let name = row.name
  let icon = row.icon ?? ''
  let accentColor = row.accent_color ?? ''
  let description = typeof meta.description === 'string' ? meta.description : ''
  let tags: string[] = Array.isArray(meta.tags) ? meta.tags : []
  let rating: number | null = typeof meta.rating === 'number' ? meta.rating : null

  if (customized) {
    if (patch.name !== undefined) name = patch.name
    if (patch.icon !== undefined) icon = patch.icon
    if (patch.accentColor !== undefined) accentColor = patch.accentColor
    if (patch.description !== undefined) description = patch.description
    if (patch.tags !== undefined) tags = patch.tags
    if (patch.rating !== undefined) rating = patch.rating
  } else {
    const def = TOOL_META[toolId as ToolId]
    if (!def) return false
    name = def.name
    icon = def.icon
    accentColor = def.accentColor
    description = def.description
    tags = def.tags ?? []
    rating = def.rating ?? null
  }

  db.prepare(
    `UPDATE tool_registry SET
       name = ?, icon = ?, accent_color = ?, meta_json = ?, customized = ?
     WHERE tool_id = ?`
  ).run(
    name,
    icon,
    accentColor,
    JSON.stringify({ description, tags, rating }),
    customized ? 1 : 0,
    toolId
  )
  return true
}

/** Dashboard 一次性聚合，避免渲染层对 13 个工具循环调用 getDirHistory */
export function getDashboardStats(): DashboardStats {
  const tools = listWorkbenchTools()
  const toolTotal = tools.length
  const enabledCount = tools.filter((t) => t.enabled).length
  const categoryCount = new Set(tools.map((t) => t.effectiveCategory)).size
  const totalOpenCount = tools.reduce((sum, t) => sum + t.openCount, 0)

  // 表名全部来自 prefixOf(TOOL_IDS) 白名单，无外部输入，无注入风险
  const union = TOOL_IDS.map(
    (id) => `SELECT COUNT(*) AS c FROM "${prefixOf(id)}_dir_history"`
  ).join(' UNION ALL ')
  const histRow = getDb()
    .prepare(`SELECT COALESCE(SUM(c), 0) AS total FROM (${union})`)
    .get() as unknown as { total: number } | undefined
  const dirHistoryCount = Number(histRow?.total ?? 0)

  const recentTools: RecentTool[] = tools
    .filter((t) => typeof t.lastOpenedAt === 'number')
    .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))
    .slice(0, 5)
    .map((t) => ({
      toolId: t.toolId,
      name: t.name,
      icon: t.icon,
      accentColor: t.accentColor,
      lastOpenedAt: t.lastOpenedAt ?? 0,
      openCount: t.openCount
    }))

  return {
    toolTotal,
    enabledCount,
    disabledCount: toolTotal - enabledCount,
    categoryCount,
    totalOpenCount,
    dirHistoryCount,
    maxHistoryRecords: getMaxHistoryRecords(),
    lastOpened: recentTools[0] ?? null,
    recentTools
  }
}
