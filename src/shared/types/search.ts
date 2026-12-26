/**
 * 全局内容搜索契约（2026-12-09）。
 *
 * 默认只查项目 / 任务 / 待办 / 线索 / 资料；提示词走独立按需查询。
 * 最近使用工具只记录用户在搜索结果中点击过的工具 ID。
 * 主进程负责截断正文并生成 snippet，渲染层只拿到短文本，避免大字段跨进程传输。
 */

export const SEARCH_IPC = {
  QUERY: 'search:query',
  PROMPTS: 'search:prompts',
  RECENT_TOOLS: 'search:recent-tools',
  RECORD_RECENT_TOOL: 'search:record-recent-tool'
} as const

export const SEARCH_HIT_TYPES = ['project', 'task', 'prompt', 'todo', 'lead', 'asset'] as const
export type SearchHitType = (typeof SEARCH_HIT_TYPES)[number]

export interface SearchHit {
  type: SearchHitType
  id: string
  title: string
  /** 副标题：项目名 / 所属任务 / 来源类型等 */
  subtitle: string
  /** 命中位置附近的摘要（单行，最多约 120 字） */
  snippet: string
  /** 项目等有自定义图标的命中；缺省时使用按类型图标 */
  icon?: string
  /** 目标路由 name 与 query；由渲染层 router.push */
  routeName: string
  routeQuery: Record<string, string>
}

export interface SearchGroup {
  type: SearchHitType | 'page' | 'tool'
  label: string
  hits: SearchHit[]
}

export interface SearchResult {
  keyword: string
  groups: SearchGroup[]
  /** 主进程是否因上限截断（当前每类 5 条，保留字段便于以后提示） */
  truncated: boolean
}

export interface RecentSearchToolsResult {
  toolIds: string[]
}
