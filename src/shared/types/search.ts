/**
 * 全局内容搜索契约（2026-12-09）。
 *
 * 只读聚合：一次 IPC 查项目 / 任务 / 提示词 / 待办 / 线索 / 资料，按类型分组返回。
 * 主进程负责截断正文并生成 snippet，渲染层只拿到短文本，避免大字段跨进程传输。
 */

export const SEARCH_IPC = {
  QUERY: 'search:query'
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
