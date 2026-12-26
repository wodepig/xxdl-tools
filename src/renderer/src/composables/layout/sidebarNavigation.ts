/** 侧栏临时收窄的路由判定（纯函数，不直接读写 store 或路由）。 */

export interface SidebarNavigationInput {
  toName?: string | symbol | null
  fromName?: string | symbol | null
  pinned: boolean
  userExpanded: boolean
  keepOpen: boolean
  viewportNarrow: boolean
}

export interface SidebarNavigationDecision {
  /** 是否消费了「下一次导航保持展开」的一次性标记 */
  consumeKeepOpen: boolean
  /** 新的临时收窄状态；null 表示本次导航不改动它 */
  narrow: boolean | null
}

function routeNameOf(value: string | symbol | null | undefined): string | null {
  return typeof value === 'string' ? value : null
}

export function resolveSidebarAfterNavigation(
  input: SidebarNavigationInput
): SidebarNavigationDecision {
  if (input.keepOpen) return { consumeKeepOpen: true, narrow: null }
  if (input.userExpanded) return { consumeKeepOpen: false, narrow: null }

  const toTool = routeNameOf(input.toName) === 'tool'
  const fromTool = routeNameOf(input.fromName) === 'tool'
  // 工具工作区内部的标签 / 分栏切换只在已有工具路由间替换 URL，不触发自动收起或展开。
  if (toTool && fromTool) return { consumeKeepOpen: false, narrow: null }
  if (toTool && !input.pinned) return { consumeKeepOpen: false, narrow: true }
  return { consumeKeepOpen: false, narrow: input.viewportNarrow }
}
