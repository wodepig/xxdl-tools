/**
 * 「项目」一级菜单的返回记忆（仅当前渲染进程会话，不落盘）。
 *
 * - 当前已经在项目菜单内：返回项目列表（null 由调用方导航到 project 默认页）。
 * - 当前在其他菜单：恢复最近一次停留的项目路由；从未进入过则仍是项目列表。
 */

export interface ProjectMenuMemory {
  lastPath: string | null
}

export function createProjectMenuMemory(): ProjectMenuMemory {
  return { lastPath: null }
}

export function rememberProjectRoute(
  memory: ProjectMenuMemory,
  routeName: string | symbol | null | undefined,
  fullPath: string
): void {
  if (routeName === 'project') memory.lastPath = fullPath
}

/** 返回要恢复的历史路径；null 表示导航到干净的项目列表页。 */
export function projectMenuDestination(
  memory: ProjectMenuMemory,
  currentRouteName: string | symbol | null | undefined
): string | null {
  if (currentRouteName === 'project') return null
  return memory.lastPath
}
