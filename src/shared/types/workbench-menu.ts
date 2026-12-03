/**
 * 工作台「菜单 / 菜单管理」接口预留。
 *
 * 本期（工作台 Dashboard 改版）**只留契约，不实现功能**：
 *  - 不建表、不升 user_version、不改表数（仍 37）
 *  - 主进程不注册任何 workbench-menu:* handler
 *  - ipcClient 不暴露菜单方法、路由表不加菜单管理页
 *  - 侧栏只消费 DEFAULT_WORKBENCH_MENU_ITEMS 这份内置默认菜单
 *
 * 后续实现路径（无需重构本期代码）：建 workbench_menu_items 表 →
 * 注册下面 4 个 channel → workbenchStore.loadMenus()/patchMenuItems() 换成真实 IPC →
 * 新增工作台下的菜单管理页（原生表单编辑各字段）。
 */

/** 菜单 channel 常量组：本期仅定义，主进程不注册、渲染层不调用、ipcClient 不暴露 */
export const WORKBENCH_MENU_IPC = {
  GET_MENUS: 'workbench-menu:get-menus',
  SET_MENUS: 'workbench-menu:set-menus',
  SET_MENU_VISIBLE: 'workbench-menu:set-menu-visible',
  RESET_MENUS: 'workbench-menu:reset-menus'
} as const

/** 一条工作台导航菜单项 */
export interface WorkbenchMenuItem {
  /** 稳定标识：dashboard / tools / settings / todo / task / project */
  id: string
  label: string
  /** UIcon 名（i-heroicons-*，取自 @iconify-json/heroicons） */
  icon: string
  /** 已实现页面的 route name；预留功能页留空 */
  routeName?: string
  group: 'main' | 'future' | 'system'
  sortOrder: number
  visible: boolean
  /** 预留入口置灰不可点 */
  disabled?: boolean
  /** 角标文案，如「后续上线」 */
  badge?: string
  accentColor?: string
}

/** 后续 GET_MENUS / SET_MENUS 的信封结构 */
export interface WorkbenchMenuConfig {
  items: WorkbenchMenuItem[]
  version: number
}

/** 侧栏本期内置默认值；后续由 GET_MENUS 返回值替换 */
export const DEFAULT_WORKBENCH_MENU_ITEMS: WorkbenchMenuItem[] = [
  {
    id: 'dashboard',
    label: '工作台',
    icon: 'i-heroicons-squares-2x2',
    routeName: 'dashboard',
    group: 'main',
    sortOrder: 0,
    visible: true,
    accentColor: '#6366f1'
  },
  {
    id: 'tools',
    label: '工具管理',
    icon: 'i-heroicons-wrench-screwdriver',
    routeName: 'tool-manage',
    group: 'main',
    sortOrder: 1,
    visible: true
  },
  {
    id: 'todo',
    label: '待办',
    icon: 'i-heroicons-check-circle',
    group: 'future',
    sortOrder: 10,
    visible: true,
    disabled: true,
    badge: '后续上线'
  },
  {
    id: 'task',
    label: '任务',
    icon: 'i-heroicons-clipboard-document-list',
    group: 'future',
    sortOrder: 11,
    visible: true,
    disabled: true,
    badge: '后续上线'
  },
  {
    id: 'project',
    label: '项目',
    icon: 'i-heroicons-folder',
    group: 'future',
    sortOrder: 12,
    visible: true,
    disabled: true,
    badge: '后续上线'
  },
  {
    id: 'settings',
    label: '设置',
    icon: 'i-heroicons-cog-6-tooth',
    routeName: 'settings',
    group: 'system',
    sortOrder: 20,
    visible: true
  }
]
