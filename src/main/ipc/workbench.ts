import { ipcMain } from 'electron'
import { WORKBENCH_IPC } from '../../shared/types/workbench'
import type {
  WorkbenchConfig,
  ToolState,
  DirHistoryEntry,
  WorkbenchTool,
  DashboardStats,
  ToolMetaPatch
} from '../../shared/types/workbench'
import { TOOL_IDS } from '../../shared/tools'
import { getWorkbenchConfig, setWorkbenchConfig } from '../db/repositories/workbenchConfig'
import {
  recordToolOpened,
  getToolStates,
  setToolLayout,
  clearToolRuntimeStates,
  type ToolLayoutPatch
} from '../db/repositories/toolState'
import { recordDir, listDirHistory, clearDirHistory } from '../db/repositories/dirHistory'
import {
  listWorkbenchTools,
  setToolEnabled,
  setToolMeta,
  getDashboardStats
} from '../db/repositories/toolRegistry'
import { resetAllToolConfigs } from '../db/repositories/toolConfig'
import { clearPresets } from '../db/repositories/watermarkPresets'
import { clearLibrarySync, clearHotkeys } from '../utils/quick-phrase-store'
import { refreshHotkeys } from '../utils/quick-phrase-hotkeys'
import { withTransaction } from '../db/transaction'
import { mlog, merror } from '../utils/logger'
import { isObj, str, isToolId } from '../utils/ipc-guard'
import { isIconName } from '../../shared/icons'

type ToolsResult = { ok: boolean; tools: WorkbenchTool[] }

function toolsResult(ok: boolean): ToolsResult {
  return { ok, tools: listWorkbenchTools() }
}

/** 展示元数据编辑的逐字段白名单校验；任一字段非法就整体拒绝，不写库 */
function parseToolMetaPatch(raw: unknown): ToolMetaPatch | null {
  if (!isObj(raw)) return null
  const patch: ToolMetaPatch = {}
  if (raw.name !== undefined) {
    const v = str(raw.name).trim()
    if (!v || v.length > 40) return null
    patch.name = v
  }
  if (raw.description !== undefined) {
    const v = str(raw.description).trim()
    if (v.length > 200) return null
    patch.description = v
  }
  if (raw.icon !== undefined) {
    const v = str(raw.icon).trim()
    if (!isIconName(v)) return null
    patch.icon = v
  }
  if (raw.accentColor !== undefined) {
    const v = str(raw.accentColor).trim()
    if (!/^#[0-9a-fA-F]{6}$/.test(v)) return null
    patch.accentColor = v
  }
  if (raw.rating !== undefined) {
    if (typeof raw.rating !== 'number' || !Number.isFinite(raw.rating)) return null
    patch.rating = Math.min(5, Math.max(0, raw.rating))
  }
  if (raw.tags !== undefined) {
    if (!Array.isArray(raw.tags) || raw.tags.length > 8) return null
    const tags: string[] = []
    for (const item of raw.tags) {
      if (typeof item !== 'string' || !item.trim() || item.trim().length > 20) return null
      tags.push(item.trim())
    }
    patch.tags = tags
  }
  return patch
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
    // category_override 必须指向 menu_categories 里存在的分类（repository 内校验）
    return { ok: setToolLayout(toolId, patch) }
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

  // ——— 工作台 Dashboard / 工具管理页的 4 个新 channel ———

  ipcMain.handle(WORKBENCH_IPC.GET_TOOLS, (): WorkbenchTool[] => {
    return listWorkbenchTools()
  })

  ipcMain.handle(WORKBENCH_IPC.GET_DASHBOARD, (): DashboardStats => {
    return getDashboardStats()
  })

  ipcMain.handle(WORKBENCH_IPC.SET_TOOL_ENABLED, (_event, params: unknown): ToolsResult => {
    if (!isObj(params)) return toolsResult(false)
    const toolId = str(params.toolId)
    if (!isToolId(toolId) || typeof params.enabled !== 'boolean') return toolsResult(false)
    return toolsResult(setToolEnabled(toolId, params.enabled))
  })

  ipcMain.handle(WORKBENCH_IPC.SET_TOOL_META, (_event, params: unknown): ToolsResult => {
    if (!isObj(params)) return toolsResult(false)
    const toolId = str(params.toolId)
    if (!isToolId(toolId)) return toolsResult(false)

    // 恢复默认：从 TOOL_META 全量回填并清掉 customized 标记
    if (params.restore === true) {
      return toolsResult(setToolMeta(toolId, {}, false))
    }
    const patch = parseToolMetaPatch(params.patch)
    if (!patch) return toolsResult(false)
    return toolsResult(setToolMeta(toolId, patch, true))
  })

  /**
   * 清空所有工具数据 —— 单个 BEGIN IMMEDIATE 事务内完成，
   * 替代旧版「先 clearLibrary 再 13 次 data:delete」的顺序依赖与竞态。
   * 不清 workbench_config / tool_registry / window_state / schema_meta，
   * 也不清 menu_items / menu_categories（菜单项、分类、布局都属工作台配置），
   * 所以工具启用状态、展示元数据、分类归属与菜单配置都会保留。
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
      mlog(
        'workbench',
        '已清空所有工具数据（单事务；工具启用状态、展示元数据、分类归属与菜单配置保留）'
      )
      return { ok: true }
    } catch (e) {
      merror('workbench', '清空工具数据失败:', e)
      return { ok: false }
    }
  })
}
