import { SEARCH_IPC } from '../../../shared/types/search'
import type { RecentSearchToolsResult, SearchResult } from '../../../shared/types/search'
import type { InvokeIpc } from './workbench'

export interface SearchApi {
  query: (keyword: string) => Promise<SearchResult>
  queryPrompts: (keyword: string) => Promise<SearchResult>
  recentTools: () => Promise<RecentSearchToolsResult>
  recordRecentTool: (toolId: string) => Promise<RecentSearchToolsResult>
}

/** 全局内容搜索（只读，一次 IPC 返回分组的短结果） */
export function createSearchApi(invokeIpc: InvokeIpc): SearchApi {
  return {
    query: (keyword: string): Promise<SearchResult> => invokeIpc(SEARCH_IPC.QUERY, { keyword }),
    queryPrompts: (keyword: string): Promise<SearchResult> =>
      invokeIpc(SEARCH_IPC.PROMPTS, { keyword }),
    recentTools: (): Promise<RecentSearchToolsResult> => invokeIpc(SEARCH_IPC.RECENT_TOOLS, {}),
    recordRecentTool: (toolId: string): Promise<RecentSearchToolsResult> =>
      invokeIpc(SEARCH_IPC.RECORD_RECENT_TOOL, { toolId })
  }
}
