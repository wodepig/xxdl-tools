import { nextTick, reactive, type InjectionKey } from 'vue'
import type { RouteLocationRaw, Router } from 'vue-router'
import {
  isMenuWorkspaceActive,
  menuIdsRememberedForRoute,
  pageCacheKey,
  pageMemoryPolicy,
  type MenuMemoryItem,
  type RouteMemoryLike
} from './pageMemoryPolicy'

/** 当前运行期的菜单最后位置、首页代次与滚动位置（不落库，重启归零）。 */
export function createMenuPageMemory(
  router: Router,
  getMenus: () => MenuMemoryItem[]
): {
  versions: Record<string, number>
  lastByMenu: Record<string, string>
  cacheKey: (route: RouteMemoryLike) => string
  cacheVersion: (routeOrKey: RouteMemoryLike | string) => number
  isLiveRoute: (route: RouteMemoryLike) => boolean
  rememberCurrent: () => void
  navigateMenu: (menuId: string, routeName: string, query?: Record<string, string>) => void
} {
  const versions = reactive<Record<string, number>>({})
  const lastByMenu = reactive<Record<string, string>>({})
  const scrollByKey = new Map<string, number>()

  function cacheKey(route: RouteMemoryLike): string {
    return pageCacheKey(route)
  }
  function cacheVersion(routeOrKey: RouteMemoryLike | string): number {
    const key = typeof routeOrKey === 'string' ? routeOrKey : cacheKey(routeOrKey)
    return versions[key] ?? 0
  }
  function isLiveRoute(route: RouteMemoryLike): boolean {
    return pageMemoryPolicy(typeof route.name === 'string' ? route.name : '').liveRoute
  }
  function mainScroller(): HTMLElement | null {
    return document.querySelector<HTMLElement>('.ds-scroll')
  }
  function remember(route: RouteMemoryLike): void {
    for (const id of menuIdsRememberedForRoute(getMenus(), route)) {
      lastByMenu[id] = route.fullPath ?? '/'
    }
  }

  router.beforeEach((_to, from) => {
    if (from.name) scrollByKey.set(cacheKey(from), mainScroller()?.scrollTop ?? 0)
  })
  router.afterEach((to) => {
    remember(to)
    void nextTick(() => {
      const el = mainScroller()
      if (el) el.scrollTop = scrollByKey.get(cacheKey(to)) ?? 0
    })
  })
  remember(router.currentRoute.value)

  function navigateMenu(menuId: string, routeName: string, query?: Record<string, string>): void {
    const route = router.currentRoute.value
    const item = getMenus().find((m) => m.id === menuId)
    const home: RouteLocationRaw = query ? { name: routeName, query } : { name: routeName }
    const resolved = router.resolve(home)
    const homeKey = cacheKey(resolved)
    if (isMenuWorkspaceActive(menuId, item, route)) {
      versions[homeKey] = (versions[homeKey] ?? 0) + 1
      scrollByKey.delete(homeKey)
      if (resolved.fullPath === route.fullPath) {
        void nextTick(() => {
          const el = mainScroller()
          if (el) el.scrollTop = 0
        })
      } else {
        void router.push(home)
      }
      return
    }
    const destination = lastByMenu[menuId]
    void router.push(destination ?? home)
  }

  function rememberCurrent(): void {
    remember(router.currentRoute.value)
  }

  return {
    versions,
    lastByMenu,
    cacheKey,
    cacheVersion,
    isLiveRoute,
    rememberCurrent,
    navigateMenu
  }
}

export type MenuPageMemoryController = ReturnType<typeof createMenuPageMemory>

/** 页面宿主与菜单导航共享的注入签名 */
export const MENU_PAGE_NAVIGATE: InjectionKey<MenuPageNavigate> = Symbol('menu-page-navigate')

export type MenuPageNavigate = (
  menuId: string,
  routeName: string,
  query?: Record<string, string>
) => void
