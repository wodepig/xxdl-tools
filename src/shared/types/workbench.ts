import type { AppSettings } from './settings'

/** 工作台 IPC channel（统一前缀，避免与工具自身 channel 冲突） */
export const WORKBENCH_IPC = {
  GET_CONFIG: 'workbench:get-config',
  SET_CONFIG: 'workbench:set-config',
  TOOL_OPENED: 'workbench:tool-opened',
  GET_TOOL_STATE: 'workbench:get-tool-state',
  SET_TOOL_LAYOUT: 'workbench:set-tool-layout',
  CLEAR_ALL_TOOL_DATA: 'workbench:clear-all-tool-data',
  RECORD_DIR: 'workbench:record-dir',
  GET_DIR_HISTORY: 'workbench:get-dir-history'
} as const

/** 工作台配置（纵向 KV 的视图，非表结构本身） */
export interface WorkbenchConfig {
  max_history_records: number
  data_dir_setup_dismissed: boolean
  workbench_layout: Record<string, unknown>
  [key: string]: unknown
}

/** 工具运行态：上次打开 / 排序 / 分类归属 / 历史上限覆盖 */
export interface ToolState {
  tool_id: string
  sort_order: number
  category_override: string | null
  last_opened_at: number | null
  open_count: number
  max_history_override: number | null
  layout_json: string | null
  updated_at: number
}

/** 窗口上次位置与尺寸 */
export interface WindowState {
  x: number | null
  y: number | null
  width: number
  height: number
  maximized: boolean
  display_id: number | null
  updated_at: number
}

/** 目录选择历史条目 */
export interface DirHistoryEntry {
  id: number
  tool_id: string
  slot: string
  path: string
  used_at: number
  meta_json: string | null
}

/** 应用设置默认值（seed 用；读取时始终与默认值浅合并） */
export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'dark',
  pinnedTools: [],
  sidebarCollapsed: false,
  sidebarPinned: false
}

/** 历史上限的合法范围 */
export const MIN_HISTORY_RECORDS = 1
export const MAX_HISTORY_RECORDS = 1000
export const DEFAULT_HISTORY_RECORDS = 20
