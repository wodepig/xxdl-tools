import { SEARCH_IPC } from '../../../shared/types/search'
import type { SearchResult } from '../../../shared/types/search'
import type { InvokeIpc } from './workbench'

export interface SearchApi {
  query: (keyword: string) => Promise<SearchResult>
}

/** 全局内容搜索（只读，一次 IPC 返回分组的短结果） */
export function createSearchApi(invokeIpc: InvokeIpc): SearchApi {
  return {
    query: (keyword: string): Promise<SearchResult> =>
      invokeIpc(SEARCH_IPC.QUERY, { keyword })
  }
}
