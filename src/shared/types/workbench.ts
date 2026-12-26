import type { AppSettings } from './settings'
import { DEFAULT_USER_PROFILE } from './settings'

/** 工作台 IPC channel（统一前缀，避免与工具自身 channel 冲突） */
export const WORKBENCH_IPC = {
  GET_CONFIG: 'workbench:get-config',
  SET_CONFIG: 'workbench:set-config',
  TOOL_OPENED: 'workbench:tool-opened',
  GET_TOOL_STATE: 'workbench:get-tool-state',
  SET_TOOL_LAYOUT: 'workbench:set-tool-layout',
  CLEAR_ALL_TOOL_DATA: 'workbench:clear-all-tool-data',
  RECORD_DIR: 'workbench:record-dir',
  GET_DIR_HISTORY: 'workbench:get-dir-history',
  GET_TOOLS: 'workbench:get-tools',
  SET_TOOL_ENABLED: 'workbench:set-tool-enabled',
  SET_TOOL_META: 'workbench:set-tool-meta',
  GET_DASHBOARD: 'workbench:get-dashboard'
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

/**
 * 工作台工具视图：tool_registry LEFT JOIN tool_state 的一行。
 * category 是数据库默认分类，categoryOverride 是用户改的归属，
 * effectiveCategory = COALESCE(categoryOverride, category)。
 */
export interface WorkbenchTool {
  toolId: string
  name: string
  description: string
  icon: string
  accentColor: string
  rating?: number
  tags?: string[]
  category: string
  categoryOverride: string | null
  effectiveCategory: string
  enabled: boolean
  customized: boolean
  configurable: boolean
  route: string | null
  sortOrder: number
  lastOpenedAt: number | null
  openCount: number
}

/** 展示元数据可编辑字段（不含 toolId / enabled / customized / category） */
export interface ToolMetaPatch {
  name?: string
  description?: string
  icon?: string
  accentColor?: string
  rating?: number
  tags?: string[]
}

/** Dashboard 最近打开的工具 */
export interface RecentTool {
  toolId: string
  name: string
  icon: string
  accentColor: string
  lastOpenedAt: number
  openCount: number
}

/** Dashboard 数据区的一次性聚合结果 */
export interface DashboardStats {
  toolTotal: number
  enabledCount: number
  disabledCount: number
  categoryCount: number
  totalOpenCount: number
  dirHistoryCount: number
  maxHistoryRecords: number
  lastOpened: RecentTool | null
  recentTools: RecentTool[]
}

/** 应用设置默认值（初始行固化在 sql/001init.sql；读取时仍与默认值浅合并） */
export const DEFAULT_APP_SETTINGS: AppSettings = {
  /** 参考 DevDesk 工作台：浅色为默认，深色仍可切换 */
  theme: 'light',
  profile: { ...DEFAULT_USER_PROFILE },
  accentColor: null,
  surfaceTone: 'neutral',
  pinnedTools: [],
  pinnedTasks: [],
  pinnedProjects: [],
  sidebarCollapsed: false,
  sidebarPinned: false,
  menuPosition: 'left',
  menuDensity: 'detailed',
  showToolCategories: true,
  todoReminders: true
}

/** 历史上限的合法范围 */
export const MIN_HISTORY_RECORDS = 1
export const MAX_HISTORY_RECORDS = 1000
export const DEFAULT_HISTORY_RECORDS = 20
