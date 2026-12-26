/**
 * 工作台「菜单 / 菜单管理」正式契约。
 *
 * 数据落 workbench.db 的 `menu_items` / `menu_categories` 两张表，布局配置落
 * `workbench_config.app_settings`。主进程注册 7 个 workbench-menu:* handler，
 * 渲染层通过 ipcClient.workbenchMenu 读写，设置 → 菜单项管理页做维护 UI。
 *
 * 单一真源说明：
 *  - 菜单项、分类的展示元数据以本文件的 DEFAULT_* 作为默认值参考，初始行固化在
 *    sql/001init.sql；运行时以数据库为唯一真源，用户编辑后 customized=1。
 *  - 菜单栏显示位置/密度以 `app_settings.menuPosition/menuDensity` 为唯一真源，
 *    `GET_MENUS` 只做只读聚合，写入走 settings:set。
 *  - 工具的分类归属仍在 `tool_state.category_override`，分类表只存展示元数据，
 *    不存归属，避免第二真源。
 */

/** 菜单 channel 常量组（沿用预留期的 workbench-menu:* 前缀，追加 3 个分类 channel） */
export const WORKBENCH_MENU_IPC = {
  GET_MENUS: 'workbench-menu:get-menus',
  SET_MENUS: 'workbench-menu:set-menus',
  SET_MENU_VISIBLE: 'workbench-menu:set-menu-visible',
  RESET_MENUS: 'workbench-menu:reset-menus',
  SET_CATEGORIES: 'workbench-menu:set-categories',
  DELETE_CATEGORY: 'workbench-menu:delete-category',
  RESET_CATEGORIES: 'workbench-menu:reset-categories'
} as const

export type WorkbenchMenuGroup = 'main' | 'future' | 'system'

/**
 * 已实现页面的 route name。
 * 'project' 项目与工作管理；'todo' 工作台待办（独立 todo_item 表）；
 * 'tasks' 跨项目任务列表（project_task 表，含未绑定项目任务），
 * 均已转正，见 WORKBENCH_MENU_ROUTE_WHITELIST。
 */
export type WorkbenchMenuRouteName =
  | 'dashboard'
  | 'tool-manage'
  | 'settings'
  | 'settings-menu-items'
  | 'settings-categories'
  | 'settings-layout'
  | 'todo'
  | 'tasks'
  | 'project'

/** 「设置」父菜单的稳定 id；其下挂 4 个二级子菜单 */
export const WORKBENCH_SETTINGS_MENU_ID = 'settings'

/** 菜单栏显示位置：左侧侧栏 / 顶部横向 / 顶部毛玻璃悬浮 */
export type WorkbenchMenuPosition = 'left' | 'top' | 'floating'

/** 菜单栏显示密度：图标+文字 / 仅图标（即收起）/ 仅文字 */
export type WorkbenchMenuDensity = 'detailed' | 'icons' | 'text'

/** 一条工作台导航菜单项 */
export interface WorkbenchMenuItem {
  /** 稳定标识；内置 14 项见 DEFAULT_WORKBENCH_MENU_ITEMS，自定义由主进程生成 */
  id: string
  label: string
  /** UIcon 名（i-heroicons-*，取自 @iconify-json/heroicons） */
  icon: string
  /** 已实现页面的 route name；future / 自定义占位为 null */
  routeName: WorkbenchMenuRouteName | null
  /**
   * 导航时附带的 query（仅内置项使用，DB 列 menu_items.route_query）。
   * 项目二级菜单用 view / tab 区分同一路由下的不同视图；
   * 属内置元数据，不接受客户端写入，菜单项管理页也不暴露编辑入口。
   */
  routeQuery?: Record<string, string> | null
  /** 父菜单 id；null 表示一级菜单，非空表示二级子菜单（当前只支持两级） */
  parentId: string | null
  group: WorkbenchMenuGroup
  sortOrder: number
  visible: boolean
  /** 预留入口置灰不可点 */
  disabled: boolean
  /** 角标文案，如「后续上线」 */
  badge: string | null
  /** 菜单项强调色（#RRGGBB） */
  accentColor: string | null
  /** 内置项不可删、可改名/图标/排序/显隐 */
  builtin: boolean
  /** 用户改过展示字段后置 1；恢复默认时清 0 */
  customized: boolean
}

/** 一条工具分类（只存展示元数据，不存工具归属） */
export interface WorkbenchCategory {
  /** 稳定 code；`all` 是前端虚拟「全部」筛选值，禁止写入本表 */
  code: string
  label: string
  icon: string
  sortOrder: number
  /** 是否展示到菜单栏（对 left/top/floating 三种位置一致生效） */
  showInMenu: boolean
  builtin: boolean
  customized: boolean
  /** repository 计算、不入库：当前归属该分类的工具数 */
  toolCount?: number
}

/** 菜单栏显示配置（真源在 app_settings，此处为只读聚合视图） */
export interface WorkbenchMenuLayout {
  position: WorkbenchMenuPosition
  density: WorkbenchMenuDensity
}

/** GET_MENUS 的信封结构 */
export interface WorkbenchMenuConfig {
  items: WorkbenchMenuItem[]
  categories: WorkbenchCategory[]
  layout: WorkbenchMenuLayout
  version: number
}

/** 契约版本（与 DB 的 schema 版本无关）；v3 增加 routeQuery 与项目二级菜单 */
export const WORKBENCH_MENU_CONFIG_VERSION = 3

/** 写操作统一返回：ok + 回传全量；分类删除额外回传工具清单供 store 覆盖 */
export interface WorkbenchMenuResult {
  ok: boolean
  items: WorkbenchMenuItem[]
  categories: WorkbenchCategory[]
  layout: WorkbenchMenuLayout
  /** 删除 / 重置分类后回传，供渲染层直接覆盖工具清单 */
  tools?: import('./workbench').WorkbenchTool[]
  /** 删除分类时回归默认分类的工具数 */
  affectedToolCount?: number
  error?: string
}

/** 菜单分组顺序与标题（渲染层共用，消灭散落的硬编码） */
export const WORKBENCH_MENU_GROUP_ORDER: Record<WorkbenchMenuGroup, number> = {
  main: 0,
  future: 1,
  system: 2
}

export const WORKBENCH_MENU_GROUP_LABELS: Record<WorkbenchMenuGroup, string> = {
  main: '工作台',
  future: '后续功能',
  system: '系统'
}

/** 主进程路由白名单：自定义菜单项只能指向这 9 个已实现页面（或 null） */
export const WORKBENCH_MENU_ROUTE_WHITELIST: WorkbenchMenuRouteName[] = [
  'dashboard',
  'tool-manage',
  'project',
  'todo',
  'tasks',
  'settings',
  'settings-menu-items',
  'settings-categories',
  'settings-layout'
]

/** 首次 seed 的 14 项内置菜单：5 个主项 + 项目 4 个二级项 + 设置父项 + 4 个设置子项 */
export const DEFAULT_WORKBENCH_MENU_ITEMS: WorkbenchMenuItem[] = [
  {
    id: 'dashboard',
    label: '工作台',
    icon: 'i-heroicons-squares-2x2',
    routeName: 'dashboard',
    parentId: null,
    group: 'main',
    sortOrder: 0,
    visible: true,
    disabled: false,
    badge: null,
    accentColor: '#6366f1',
    builtin: true,
    customized: false
  },
  {
    id: 'tools',
    label: '工具管理',
    icon: 'i-heroicons-wrench-screwdriver',
    routeName: 'tool-manage',
    parentId: null,
    group: 'main',
    sortOrder: 1,
    visible: true,
    disabled: false,
    badge: null,
    accentColor: null,
    builtin: true,
    customized: false
  },
  {
    id: 'project',
    label: '项目',
    icon: 'i-heroicons-folder',
    routeName: 'project',
    parentId: null,
    group: 'main',
    sortOrder: 2,
    visible: true,
    disabled: false,
    badge: null,
    accentColor: '#8b5cf6',
    builtin: true,
    customized: false
  },
  // ——— 「项目」二级菜单：取代项目页页头的视图筛选区，同一路由用 view / tab 区分 ———
  // routeQuery 里的键与 pages/project/index.vue 的 URL 真源严格对应：
  //   view = active | archived | trash；tab = projects | assets。
  {
    id: 'project-list',
    label: '项目列表',
    icon: 'i-heroicons-squares-2x2',
    routeName: 'project',
    routeQuery: { view: 'active', tab: 'projects' },
    parentId: 'project',
    group: 'main',
    sortOrder: 0,
    visible: true,
    disabled: false,
    badge: null,
    accentColor: null,
    builtin: true,
    customized: false
  },
  {
    id: 'project-assets',
    label: '资料库',
    icon: 'i-heroicons-bookmark-square',
    routeName: 'project',
    routeQuery: { view: 'active', tab: 'assets' },
    parentId: 'project',
    group: 'main',
    sortOrder: 1,
    visible: true,
    disabled: false,
    badge: null,
    accentColor: null,
    builtin: true,
    customized: false
  },
  {
    id: 'project-archived',
    label: '归档',
    icon: 'i-heroicons-archive-box',
    routeName: 'project',
    routeQuery: { view: 'archived', tab: 'projects' },
    parentId: 'project',
    group: 'main',
    sortOrder: 2,
    visible: true,
    disabled: false,
    badge: null,
    accentColor: null,
    builtin: true,
    customized: false
  },
  {
    id: 'project-trash',
    label: '回收站',
    icon: 'i-heroicons-trash',
    routeName: 'project',
    routeQuery: { view: 'trash', tab: 'projects' },
    parentId: 'project',
    group: 'main',
    sortOrder: 3,
    visible: true,
    disabled: false,
    badge: null,
    accentColor: null,
    builtin: true,
    customized: false
  },
  {
    id: 'tasks',
    label: '任务',
    icon: 'i-heroicons-clipboard-document-list',
    /** 跨项目任务列表：project_task 表，含未绑定项目任务；待办(todo_item)独立保留 */
    routeName: 'tasks',
    parentId: null,
    group: 'main',
    sortOrder: 3,
    visible: true,
    disabled: false,
    badge: null,
    accentColor: '#4f6ef7',
    builtin: true,
    customized: false
  },
  {
    id: 'todo',
    label: '待办',
    icon: 'i-heroicons-check-circle',
    /** 默认一级菜单：独立 todo_item 表的轻量勾选清单 */
    routeName: 'todo',
    parentId: null,
    group: 'main',
    sortOrder: 3,
    visible: true,
    disabled: false,
    badge: null,
    accentColor: '#10b981',
    builtin: true,
    customized: false
  },
  {
    id: 'settings',
    label: '设置',
    icon: 'i-heroicons-cog-6-tooth',
    routeName: null,
    parentId: null,
    group: 'system',
    sortOrder: 20,
    visible: true,
    disabled: false,
    badge: null,
    accentColor: null,
    builtin: true,
    customized: false
  },
  {
    id: 'settings-app',
    label: '应用设置',
    icon: 'i-heroicons-cog-6-tooth',
    routeName: 'settings',
    parentId: 'settings',
    group: 'system',
    sortOrder: 21,
    visible: true,
    disabled: false,
    badge: null,
    accentColor: null,
    builtin: true,
    customized: false
  },
  {
    id: 'settings-menu-items',
    label: '菜单项管理',
    icon: 'i-heroicons-bars-3-bottom-left',
    routeName: 'settings-menu-items',
    parentId: 'settings',
    group: 'system',
    sortOrder: 22,
    visible: true,
    disabled: false,
    badge: null,
    accentColor: null,
    builtin: true,
    customized: false
  },
  {
    id: 'settings-categories',
    label: '工具分类维护',
    icon: 'i-heroicons-tag',
    routeName: 'settings-categories',
    parentId: 'settings',
    group: 'system',
    sortOrder: 23,
    visible: true,
    disabled: false,
    badge: null,
    accentColor: null,
    builtin: true,
    customized: false
  },
  {
    id: 'settings-layout',
    label: '菜单栏显示',
    icon: 'i-heroicons-adjustments-horizontal',
    routeName: 'settings-layout',
    parentId: 'settings',
    group: 'system',
    sortOrder: 24,
    visible: true,
    disabled: false,
    badge: null,
    accentColor: null,
    builtin: true,
    customized: false
  }
]

/**
 * 首次 seed 的 6 项内置分类。
 * code 沿用 ToolCategory enum；label / icon 沿用原渲染层 CATEGORY_META 的值。
 */
export const DEFAULT_WORKBENCH_CATEGORIES: WorkbenchCategory[] = [
  {
    code: 'development',
    label: '开发工具',
    icon: 'i-heroicons-code-bracket',
    sortOrder: 100,
    showInMenu: true,
    builtin: true,
    customized: false
  },
  {
    code: 'image',
    label: '图片处理',
    icon: 'i-heroicons-photo',
    sortOrder: 200,
    showInMenu: true,
    builtin: true,
    customized: false
  },
  {
    code: 'text',
    label: '文本处理',
    icon: 'i-heroicons-document-text',
    sortOrder: 300,
    showInMenu: true,
    builtin: true,
    customized: false
  },
  {
    code: 'security',
    label: '安全加密',
    icon: 'i-heroicons-shield-check',
    sortOrder: 400,
    showInMenu: true,
    builtin: true,
    customized: false
  },
  {
    code: 'data',
    label: '数据转换',
    icon: 'i-heroicons-arrows-right-left',
    sortOrder: 500,
    showInMenu: true,
    builtin: true,
    customized: false
  },
  {
    code: 'design',
    label: '设计创作',
    icon: 'i-heroicons-sparkles',
    sortOrder: 600,
    showInMenu: true,
    builtin: true,
    customized: false
  }
]

export const DEFAULT_WORKBENCH_MENU_LAYOUT: WorkbenchMenuLayout = {
  position: 'left',
  density: 'detailed'
}
