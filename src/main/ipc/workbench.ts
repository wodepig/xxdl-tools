import { ipcMain } from 'electron'
import { WORKBENCH_IPC } from '../../shared/types/workbench'
import type {
  WorkbenchConfig,
  ToolState,
  DirHistoryEntry
} from '../../shared/types/workbench'
import { TOOL_IDS } from '../../shared/tools'
import {
  getWorkbenchConfig,
  setWorkbenchConfig
} from '../db/repositories/workbenchConfig'
import {
  recordToolOpened,
  getToolStates,
  setToolLayout,
  clearToolRuntimeStates,
  type ToolLayoutPatch
} from '../db/repositories/toolState'
import {
  recordDir,
  listDirHistory,
  clearDirHistory
} from '../db/repositories/dirHistory'
import { resetAllToolConfigs } from '../db/repositories/toolConfig'
import { clearPresets } from '../db/repositories/watermarkPresets'
import { clearLibrarySync, clearHotkeys } from '../utils/quick-phrase-store'
import { refreshHotkeys } from '../utils/quick-phrase-hotkeys'
import { withTransaction } from '../db/transaction'
import { mlog, merror } from '../utils/logger'

/** 工作台级 IPC：配置、工具状态、目录历史、单事务清空 */
function isObj(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function isToolId(value: string): boolean {
  return (TOOL_IDS as readonly string[]).includes(value)
}

export function registerWorkbenchHandlers(): void {
  ipcMain.handle(WORKBENCH_IPC.GET_CONFIG, (): WorkbenchConfig => {
    return getWorkbenchConfig()
  })

  ipcMain.handle(WORKBENCH_IPC.SET_CONFIG, (_event, patch: unknown): WorkbenchConfig => {
    if (isObj(patch)) setWorkbenchConfig(patch as Partial<WorkbenchConfig>)
    return getWorkbenchConfig()
  })

  ipcMain.handle(WORKBENCH_IPC.TOOL_OPENED, (_event, toolId: unknown): void => {
    const id = str(toolId)
    if (isToolId(id)) recordToolOpened(id)
  })

  ipcMain.handle(WORKBENCH_IPC.GET_TOOL_STATE, (): ToolState[] => {
    return getToolStates()
  })

  ipcMain.handle(WORKBENCH_IPC.SET_TOOL_LAYOUT, (_event, params: unknown): { ok: boolean } => {
    if (!isObj(params)) return { ok: false }
    const toolId = str(params.toolId)
    if (!isToolId(toolId)) return { ok: false }
    const patch: ToolLayoutPatch = {}
    if (typeof params.sortOrder === 'number') patch.sort_order = params.sortOrder
    if (typeof params.categoryOverride === 'string' || params.categoryOverride === null) {
      patch.category_override = params.categoryOverride as string | null
    }
    if (typeof params.layoutJson === 'string' || params.layoutJson === null) {
      patch.layout_json = params.layoutJson as string | null
    }
    if (typeof params.maxHistoryOverride === 'number' || params.maxHistoryOverride === null) {
      patch.max_history_override = params.maxHistoryOverride as number | null
    }
    setToolLayout(toolId, patch)
    return { ok: true }
  })

  ipcMain.handle(WORKBENCH_IPC.RECORD_DIR, (_event, params: unknown): DirHistoryEntry[] => {
    if (!isObj(params)) return []
    const toolId = str(params.toolId)
    const slot = str(params.slot)
    const path = str(params.path)
    if (!toolId || !slot || !path) return []
    recordDir(toolId, slot, path, params.meta)
    return listDirHistory(toolId, slot)
  })

  ipcMain.handle(WORKBENCH_IPC.GET_DIR_HISTORY, (_event, params: unknown): DirHistoryEntry[] => {
    if (!isObj(params)) return []
    const toolId = str(params.toolId)
    if (!toolId) return []
    return listDirHistory(toolId, str(params.slot) || undefined)
  })

  /**
   * 清空所有工具数据 —— 单个 BEGIN IMMEDIATE 事务内完成，
   * 替代旧版「先 clearLibrary 再 13 次 data:delete」的顺序依赖与竞态。
   * 不清 workbench_config（主题/历史上限属设置）与 tool_registry。
   */
  ipcMain.handle(WORKBENCH_IPC.CLEAR_ALL_TOOL_DATA, (): { ok: boolean } => {
    try {
      withTransaction(() => {
        resetAllToolConfigs(TOOL_IDS)
        for (const id of TOOL_IDS) clearDirHistory(id)
        clearLibrarySync()
        clearPresets()
        clearToolRuntimeStates()
      })
      clearHotkeys()
      refreshHotkeys()
      mlog('workbench', '已清空所有工具数据（单事务）')
      return { ok: true }
    } catch (e) {
      merror('workbench', '清空工具数据失败:', e)
      return { ok: false }
    }
  })
}
