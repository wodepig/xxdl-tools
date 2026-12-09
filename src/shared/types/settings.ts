import type { WorkbenchMenuDensity, WorkbenchMenuPosition } from './workbench-menu'

export interface AppSettings {
  theme: 'dark' | 'light' | 'system'
  pinnedTools: string[]
  /** 已固定的任务 id 列表（按固定顺序排列，新固定的追加到末尾），显示在左侧「任务」菜单下 */
  pinnedTasks: string[]
  /** 兼容字段：仅作 menuDensity 的双向映射，真源是 menuDensity */
  sidebarCollapsed: boolean
  sidebarPinned: boolean
  /** 菜单栏显示位置（唯一真源） */
  menuPosition: WorkbenchMenuPosition
  /** 菜单栏显示密度（唯一真源；sidebarCollapsed 由它派生） */
  menuDensity: WorkbenchMenuDensity
  /** 是否在菜单栏显示「工具分类」区块（总开关，单个分类的 showInMenu 是二级开关） */
  showToolCategories: boolean
  /** 待办到期是否发送 Windows 系统通知（默认开启） */
  todoReminders: boolean
}
