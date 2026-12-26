import type { WorkbenchMenuDensity, WorkbenchMenuPosition } from './workbench-menu'

/** 工作台表面色调：neutral 现有中性灰 / warm 暖灰 / cool 冷蓝 */
export const SURFACE_TONES = ['neutral', 'warm', 'cool'] as const
export type SurfaceTone = (typeof SURFACE_TONES)[number]

export const SURFACE_TONE_LABELS: Record<SurfaceTone, string> = {
  neutral: '中性',
  warm: '暖灰',
  cool: '冷蓝'
}

/** 左下角个人资料；头像存 data URL，未设置时用显示名首字 */
export interface UserProfile {
  displayName: string
  signature: string
  avatar: string | null
  /** 左上角工作台品牌名 */
  workspaceName: string
  /** 左上角工作台头像；null 时回退 </> logo */
  workspaceAvatar: string | null
}

export const DEFAULT_USER_PROFILE: UserProfile = {
  displayName: '本地工作台',
  signature: 'offline · local',
  avatar: null,
  workspaceName: '工作台',
  workspaceAvatar: null
}

export interface AppSettings {
  theme: 'dark' | 'light' | 'system'
  /** 左下角个人资料 */
  profile: UserProfile
  /** 强调色；null = 跟随主题默认（亮色 #4f6ef7 / 暗色 #7c92ff） */
  accentColor: string | null
  /** 表面色调；影响全局背景 / 卡片 / 边框 */
  surfaceTone: SurfaceTone
  pinnedTools: string[]
  /** 已固定的任务 id 列表（按固定顺序排列，新固定的追加到末尾），显示在左侧「任务」菜单下 */
  pinnedTasks: string[]
  /** 已固定的项目 id 列表（按固定顺序排列，新固定的追加到末尾），显示在左侧「已固定项目」分区 */
  pinnedProjects: string[]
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
