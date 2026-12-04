import { WORKBENCH_IPC } from '../../../shared/types/workbench'
import type {
  WorkbenchConfig,
  ToolState,
  DirHistoryEntry,
  WorkbenchTool,
  DashboardStats,
  ToolMetaPatch
} from '../../../shared/types/workbench'

/** 由 transport.ts 提供，保持所有 IPC 入参统一 toPlain 解包的语义 */
export type InvokeIpc = <T = unknown>(channel: string, ...args: unknown[]) => Promise<T>

export interface ToolsResult {
  ok: boolean
  tools: WorkbenchTool[]
}

export interface SetToolMetaParams {
  toolId: string
  /** 编辑展示元数据；与 restore 二选一 */
  patch?: ToolMetaPatch
  /** true = 恢复 TOOL_META 默认值并清掉 customized 标记 */
  restore?: boolean
}

/**
 * 工作台级 IPC 分组，共 11 个方法（原 7 个 + Dashboard/工具管理新增 4 个）。
 * 菜单 / 分类的 7 个方法独立分组在 ipc/workbench-menu.ts（ipcClient.workbenchMenu）。
 */
export function createWorkbenchApi(invokeIpc: InvokeIpc) {
  return {
    getConfig: (): Promise<WorkbenchConfig> => invokeIpc(WORKBENCH_IPC.GET_CONFIG),
    setConfig: (patch: Partial<WorkbenchConfig>): Promise<WorkbenchConfig> =>
      invokeIpc(WORKBENCH_IPC.SET_CONFIG, patch),
    toolOpened: (toolId: string): Promise<void> =>
      invokeIpc(WORKBENCH_IPC.TOOL_OPENED, toolId),
    getToolState: (): Promise<ToolState[]> => invokeIpc(WORKBENCH_IPC.GET_TOOL_STATE),
    setToolLayout: (params: {
      toolId: string
      sortOrder?: number
      categoryOverride?: string | null
      layoutJson?: string | null
      maxHistoryOverride?: number | null
    }): Promise<{ ok: boolean }> => invokeIpc(WORKBENCH_IPC.SET_TOOL_LAYOUT, params),
    recordDir: (
      toolId: string,
      slot: string,
      path: string,
      meta?: unknown
    ): Promise<DirHistoryEntry[]> =>
      invokeIpc(WORKBENCH_IPC.RECORD_DIR, { toolId, slot, path, meta }),
    getDirHistory: (toolId: string, slot?: string): Promise<DirHistoryEntry[]> =>
      invokeIpc(WORKBENCH_IPC.GET_DIR_HISTORY, { toolId, slot }),

    // ——— 工作台 Dashboard / 工具管理页 ———
    getTools: (): Promise<WorkbenchTool[]> => invokeIpc(WORKBENCH_IPC.GET_TOOLS),
    getDashboard: (): Promise<DashboardStats> => invokeIpc(WORKBENCH_IPC.GET_DASHBOARD),
    setToolEnabled: (toolId: string, enabled: boolean): Promise<ToolsResult> =>
      invokeIpc(WORKBENCH_IPC.SET_TOOL_ENABLED, { toolId, enabled }),
    setToolMeta: (params: SetToolMetaParams): Promise<ToolsResult> =>
      invokeIpc(WORKBENCH_IPC.SET_TOOL_META, params)
  }
}
