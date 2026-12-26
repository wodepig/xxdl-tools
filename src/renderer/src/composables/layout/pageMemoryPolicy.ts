/** 页面记忆的纯规则：路由规范化、缓存策略、菜单归属，不依赖 Vue 或 Electron。 */

export type PageMemoryMode = 'full' | 'singleton'

export interface PageMemoryPolicy {
  mode: PageMemoryMode
  /** 单例工作区需要实时路由（工具工作区 / 工具管理的分类 query） */
  liveRoute: boolean
}

export const PAGE_MEMORY_OVERRIDES: Readonly<Record<string, PageMemoryPolicy>> = {
  tool: { mode: 'singleton', liveRoute: true },
  'tool-manage': { mode: 'singleton', liveRoute: true }
}

/** 新页面默认完整记忆；只有明确列出的工作区采用单例或实时路由例外。 */
export function pageMemoryPolicy(routeName: string): PageMemoryPolicy {
  return PAGE_MEMORY_OVERRIDES[routeName] ?? { mode: 'full', liveRoute: false }
}

export interface RouteMemoryLike {
  name?: string | symbol | null
  path?: string
  fullPath?: string
  query?: Record<string, unknown>
}

function stringQueryValue(value: unknown): string {
  if (Array.isArray(value)) return value.map(String).join(',')
  return value === null || value === undefined ? '' : String(value)
}

/** 规范化显示路径：去掉可省略的默认 query，排序其余参数，避免同一首页出现多个缓存键。 */
export function canonicalRoutePath(route: RouteMemoryLike): string {
  const name = typeof route.name === 'string' ? route.name : ''
  const entries = Object.entries(route.query ?? {})
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => [key, stringQueryValue(value)] as const)
    .filter(([key, value]) => {
      if (name === 'project') {
        if (key === 'view' && value === 'active') return false
        if (key === 'tab' && value === 'projects') return false
      }
      return true
    })
    .sort(([a], [b]) => a.localeCompare(b))
  const base = route.path || (route.fullPath ? route.fullPath.split('?')[0] : '/')
  const query = entries
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&')
  return query ? `${base}?${query}` : base
}

export function pageCacheKey(route: RouteMemoryLike): string {
  const name = typeof route.name === 'string' ? route.name : ''
  const policy = pageMemoryPolicy(name)
  return policy.mode === 'singleton'
    ? `page:singleton:${name}`
    : `route:${name}:${canonicalRoutePath(route)}`
}

export interface MenuMemoryItem {
  id: string
  routeName: string | null
  routeQuery?: Record<string, string> | null
  parentId: string | null
}

const FIXED_MENU_BY_ROUTE: Record<string, string> = {
  settings: 'app-settings',
  'settings-menu-items': 'menu-items',
  'settings-categories': 'categories',
  'settings-layout': 'layout'
}

function routeNameOf(route: RouteMemoryLike): string {
  return typeof route.name === 'string' ? route.name : ''
}

function currentQueryValue(route: RouteMemoryLike, key: string): string {
  if (key === 'view') {
    const v = stringQueryValue(route.query?.view)
    return v || 'active'
  }
  if (key === 'tab') {
    const v = stringQueryValue(route.query?.tab)
    return v || 'projects'
  }
  return stringQueryValue(route.query?.[key])
}

/** 复用项目菜单的 active 语义：详情下钻时不命中任何同级列表项。 */
export function isMenuItemActive(menu: MenuMemoryItem, route: RouteMemoryLike): boolean {
  if (!menu.routeName || menu.routeName !== routeNameOf(route)) return false
  if (routeNameOf(route) === 'project' && route.query?.project) return false
  const q = menu.routeQuery
  if (!q || !Object.keys(q).length) return true
  return Object.entries(q).every(([key, value]) => currentQueryValue(route, key) === String(value))
}

/** 该菜单点击是否应视为「点击当前所在菜单」。顶级项按路由工作范围，二级项按精确 active。 */
export function isMenuWorkspaceActive(
  menuId: string,
  menu: MenuMemoryItem | undefined,
  route: RouteMemoryLike
): boolean {
  const name = routeNameOf(route)
  const fixed = FIXED_MENU_BY_ROUTE[name]
  if (!menu) return fixed === menuId
  if (menu.parentId === null) return menu.routeName === name
  return isMenuItemActive(menu, route)
}

/** 路由变化时哪些菜单的最后位置需要更新。项目总入口记录工作区内任意页面。 */
export function menuIdsRememberedForRoute(
  menus: MenuMemoryItem[],
  route: RouteMemoryLike
): string[] {
  const ids: string[] = []
  for (const menu of menus) {
    if (!menu.routeName || menu.routeName !== routeNameOf(route)) continue
    if (menu.parentId === null || isMenuItemActive(menu, route)) ids.push(menu.id)
  }
  const fixed = FIXED_MENU_BY_ROUTE[routeNameOf(route)]
  if (fixed && !ids.includes(fixed)) ids.push(fixed)
  return ids
}
