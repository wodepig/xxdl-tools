import type { DatabaseSync } from 'node:sqlite'
import type { SearchGroup, SearchResult } from '../../../shared/types/search'

/** 全局内容搜索与「最近在搜索中使用的工具」持久化（只依赖传入的 SQLite 连接，便于单测）。 */

const PER_TYPE_LIMIT = 5
const CONTENT_TYPE_COUNT = 5
const TOTAL_LIMIT = PER_TYPE_LIMIT * CONTENT_TYPE_COUNT
const KEYWORD_MAX = 100

export const RECENT_SEARCH_TOOLS_KEY = 'search_recent_tools'
export const RECENT_SEARCH_TOOL_STORE_LIMIT = 20

function escapeLike(raw: string): string {
  return raw.replace(/[\\%_]/g, (m) => `\\${m}`)
}
function likeParam(raw: string): string {
  return `%${escapeLike(raw)}%`
}
function normalizedKeyword(rawKeyword: string): string {
  return rawKeyword.trim().slice(0, KEYWORD_MAX)
}

/** 把正文压成单行，并在命中位置前后各留 40 字 */
function snippetOf(text: string, keyword: string): string {
  if (!text) return ''
  const flat = text.replace(/\s+/g, ' ').trim()
  if (!flat) return ''
  const idx = flat.toLowerCase().indexOf(keyword.toLowerCase())
  if (idx < 0) return flat.length > 120 ? flat.slice(0, 120) + '…' : flat
  const start = Math.max(0, idx - 40)
  const end = Math.min(flat.length, idx + keyword.length + 40)
  return `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`
}

function capGroups(groups: SearchGroup[], totalLimit: number): SearchGroup[] {
  let total = 0
  const out: SearchGroup[] = []
  for (const group of groups) {
    if (!group.hits.length) continue
    const remain = totalLimit - total
    if (remain <= 0) break
    const hits = group.hits.slice(0, remain)
    total += hits.length
    out.push({ ...group, hits })
  }
  return out
}

/** 默认搜索：只查项目 / 任务 / 待办 / 线索 / 资料，不扫描提示词。 */
export function queryContentSearch(db: DatabaseSync, rawKeyword: string): SearchResult {
  const keyword = normalizedKeyword(rawKeyword)
  if (!keyword) return { keyword: '', groups: [], truncated: false }
  const like = likeParam(keyword)

  const projectRows = db
    .prepare(
      `SELECT id, name, description, icon FROM project
       WHERE is_deleted = 0 AND is_archived = 0
         AND (name LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\')
       ORDER BY updated_at DESC LIMIT ?`
    )
    .all(like, like, PER_TYPE_LIMIT) as unknown as {
    id: string
    name: string
    description: string
    icon: string | null
  }[]
  const taskRows = db
    .prepare(
      `SELECT t.id, t.title, t.description, t.project_id, p.name AS project_name
       FROM project_task t
       LEFT JOIN project p ON p.id = t.project_id
       WHERE t.is_deleted = 0 AND t.is_archived = 0
         AND (p.id IS NULL OR (p.is_deleted = 0 AND p.is_archived = 0))
         AND (t.title LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\')
       ORDER BY t.updated_at DESC LIMIT ?`
    )
    .all(like, like, PER_TYPE_LIMIT) as unknown as {
    id: string
    title: string
    description: string
    project_id: string | null
    project_name: string | null
  }[]
  const todoRows = db
    .prepare(
      `SELECT id, title, note, status FROM todo_item
       WHERE is_deleted = 0
         AND (title LIKE ? ESCAPE '\\' OR note LIKE ? ESCAPE '\\')
       ORDER BY updated_at DESC LIMIT ?`
    )
    .all(like, like, PER_TYPE_LIMIT) as unknown as {
    id: string
    title: string
    note: string
    status: string
  }[]
  const leadRows = db
    .prepare(
      `SELECT l.id, l.title, l.note, l.project_id, p.name AS project_name
       FROM project_lead l
       JOIN project p ON p.id = l.project_id
       WHERE l.is_deleted = 0 AND p.is_deleted = 0 AND p.is_archived = 0
         AND (l.title LIKE ? ESCAPE '\\' OR l.note LIKE ? ESCAPE '\\')
       ORDER BY l.updated_at DESC LIMIT ?`
    )
    .all(like, like, PER_TYPE_LIMIT) as unknown as {
    id: string
    title: string
    note: string
    project_id: string
    project_name: string
  }[]
  const assetRows = db
    .prepare(
      `SELECT a.id, a.label, a.content, a.project_id, p.name AS project_name
       FROM project_asset a
       LEFT JOIN project p ON p.id = a.project_id
       WHERE a.is_deleted = 0 AND a.is_archived = 0
         AND (p.id IS NULL OR (p.is_deleted = 0 AND p.is_archived = 0))
         AND (a.label LIKE ? ESCAPE '\\' OR a.content LIKE ? ESCAPE '\\')
       ORDER BY a.use_count DESC, a.updated_at DESC LIMIT ?`
    )
    .all(like, like, PER_TYPE_LIMIT) as unknown as {
    id: string
    label: string
    content: string
    project_id: string | null
    project_name: string | null
  }[]

  const groups: SearchGroup[] = [
    {
      type: 'project',
      label: '项目',
      hits: projectRows.map((r) => ({
        type: 'project',
        id: r.id,
        title: r.name,
        subtitle: '项目',
        snippet: snippetOf(r.description, keyword),
        icon: r.icon || undefined,
        routeName: 'project',
        routeQuery: { view: 'active', tab: 'projects', project: r.id }
      }))
    },
    {
      type: 'task',
      label: '任务',
      hits: taskRows.map((r) => ({
        type: 'task',
        id: r.id,
        title: r.title,
        subtitle: r.project_name ?? '未绑定项目',
        snippet: snippetOf(r.description, keyword),
        routeName: 'tasks',
        routeQuery: { task: r.id }
      }))
    },
    {
      type: 'todo',
      label: '待办',
      hits: todoRows.map((r) => ({
        type: 'todo',
        id: r.id,
        title: r.title,
        subtitle: r.status === 'done' ? '已完成待办' : '待办',
        snippet: snippetOf(r.note, keyword),
        routeName: 'todo',
        routeQuery: { focus: r.id }
      }))
    },
    {
      type: 'lead',
      label: '线索',
      hits: leadRows.map((r) => ({
        type: 'lead',
        id: r.id,
        title: r.title,
        subtitle: r.project_name,
        snippet: snippetOf(r.note, keyword),
        routeName: 'project',
        routeQuery: { view: 'active', tab: 'projects', project: r.project_id, ptab: 'leads' }
      }))
    },
    {
      type: 'asset',
      label: '资料库',
      hits: assetRows.map((r) => ({
        type: 'asset',
        id: r.id,
        title: r.label,
        subtitle: r.project_name ?? '公共资料',
        snippet: snippetOf(r.content, keyword),
        routeName: 'project',
        routeQuery: {
          view: 'active',
          tab: 'assets',
          ...(r.project_id ? { project: r.project_id } : {})
        }
      }))
    }
  ]
  const result = capGroups(groups, TOTAL_LIMIT)
  const total = result.reduce((sum, group) => sum + group.hits.length, 0)
  return { keyword, groups: result, truncated: total >= TOTAL_LIMIT }
}

/** 按需提示词搜索：只在用户明确触发时调用，仅扫描有效提示词并只返回提示词分组。 */
export function queryPromptSearch(db: DatabaseSync, rawKeyword: string): SearchResult {
  const keyword = normalizedKeyword(rawKeyword)
  if (!keyword) return { keyword: '', groups: [], truncated: false }
  const like = likeParam(keyword)
  const promptRows = db
    .prepare(
      `SELECT p.id, p.title, p.content, p.task_id, t.title AS task_title
       FROM project_prompt p
       JOIN project_task t ON t.id = p.task_id
       LEFT JOIN project pr ON pr.id = t.project_id
       WHERE p.is_deleted = 0 AND t.is_deleted = 0
         AND (pr.id IS NULL OR (pr.is_deleted = 0 AND pr.is_archived = 0))
         AND (p.title LIKE ? ESCAPE '\\' OR p.content LIKE ? ESCAPE '\\')
       ORDER BY p.updated_at DESC LIMIT ?`
    )
    .all(like, like, PER_TYPE_LIMIT) as unknown as {
    id: string
    title: string
    content: string
    task_id: string
    task_title: string
  }[]
  const hits = promptRows.map((r) => ({
    type: 'prompt' as const,
    id: r.id,
    title: r.title || '未命名提示词',
    subtitle: r.task_title,
    snippet: snippetOf(r.content, keyword),
    routeName: 'tasks',
    routeQuery: { task: r.task_id, prompt: r.id }
  }))
  const groups: SearchGroup[] = hits.length ? [{ type: 'prompt', label: '提示词', hits }] : []
  return { keyword, groups, truncated: hits.length >= PER_TYPE_LIMIT }
}

export function normalizeRecentToolIds(
  value: unknown,
  limit = RECENT_SEARCH_TOOL_STORE_LIMIT
): string[] {
  const candidate = Array.isArray(value)
    ? value
    : value && typeof value === 'object' && Array.isArray((value as { toolIds?: unknown }).toolIds)
      ? (value as { toolIds: unknown[] }).toolIds
      : []
  const out: string[] = []
  for (const item of candidate) {
    if (typeof item !== 'string' || !item || out.includes(item)) continue
    out.push(item)
    if (out.length >= limit) break
  }
  return out
}

export function getRecentSearchToolIds(db: DatabaseSync): string[] {
  const row = db
    .prepare('SELECT value_json FROM workbench_config WHERE key = ?')
    .get(RECENT_SEARCH_TOOLS_KEY) as { value_json?: string } | undefined
  if (!row?.value_json) return []
  try {
    return normalizeRecentToolIds(JSON.parse(row.value_json))
  } catch {
    return []
  }
}

/** 只记录有效且已启用的工具；返回新的最近列表，工具无效返回 null。 */
export function recordRecentSearchTool(db: DatabaseSync, toolId: string): string[] | null {
  if (!toolId) return null
  const exists = db
    .prepare('SELECT 1 AS ok FROM tool_registry WHERE tool_id = ? AND enabled = 1')
    .get(toolId)
  if (!exists) return null
  const next = normalizeRecentToolIds([toolId, ...getRecentSearchToolIds(db)])
  db.prepare(
    `INSERT INTO workbench_config (key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).run(RECENT_SEARCH_TOOLS_KEY, JSON.stringify({ toolIds: next }), Date.now())
  return next
}
