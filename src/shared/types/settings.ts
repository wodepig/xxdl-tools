import type { WorkbenchMenuDensity, WorkbenchMenuPosition } from './workbench-menu'

export interface AppSettings {
  theme: 'dark' | 'light' | 'system'
  pinnedTools: string[]
  /** 兼容字段：仅作 menuDensity 的双向映射，真源是 menuDensity */
  sidebarCollapsed: boolean
  sidebarPinned: boolean
  /** 菜单栏显示位置（唯一真源） */
  menuPosition: WorkbenchMenuPosition
  /** 菜单栏显示密度（唯一真源；sidebarCollapsed 由它派生） */
  menuDensity: WorkbenchMenuDensity
}
