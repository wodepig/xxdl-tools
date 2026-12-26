import { ipcMain } from 'electron'
import { getDb } from '../db/connection'
import {
  getRecentSearchToolIds,
  queryContentSearch,
  queryPromptSearch,
  recordRecentSearchTool
} from '../db/repositories/search'
import { SEARCH_IPC } from '../../shared/types/search'
import { isObj, str } from '../utils/ipc-guard'
import { mlog } from '../utils/logger'

/** 全局搜索 IPC：默认内容查询不扫描提示词；提示词仅在独立接口被调用时查询。 */
export function registerSearchHandlers(): void {
  ipcMain.handle(SEARCH_IPC.QUERY, (_e, raw: unknown) => {
    try {
      return queryContentSearch(getDb(), isObj(raw) ? str(raw.keyword) : '')
    } catch (error) {
      mlog('search', `全局搜索失败: ${error instanceof Error ? error.message : String(error)}`)
      return { keyword: '', groups: [], truncated: false }
    }
  })

  ipcMain.handle(SEARCH_IPC.PROMPTS, (_e, raw: unknown) => {
    try {
      return queryPromptSearch(getDb(), isObj(raw) ? str(raw.keyword) : '')
    } catch (error) {
      mlog('search', `提示词搜索失败: ${error instanceof Error ? error.message : String(error)}`)
      throw error
    }
  })

  ipcMain.handle(SEARCH_IPC.RECENT_TOOLS, () => {
    try {
      return { toolIds: getRecentSearchToolIds(getDb()) }
    } catch (error) {
      mlog(
        'search',
        `读取最近使用工具失败: ${error instanceof Error ? error.message : String(error)}`
      )
      return { toolIds: [] }
    }
  })

  ipcMain.handle(SEARCH_IPC.RECORD_RECENT_TOOL, (_e, raw: unknown) => {
    try {
      const db = getDb()
      const toolId = isObj(raw) ? str(raw.toolId) : ''
      return { toolIds: recordRecentSearchTool(db, toolId) ?? getRecentSearchToolIds(db) }
    } catch (error) {
      mlog(
        'search',
        `记录最近使用工具失败: ${error instanceof Error ? error.message : String(error)}`
      )
      return { toolIds: getRecentSearchToolIds(getDb()) }
    }
  })

  mlog('search', '全局搜索 IPC 已注册')
}
