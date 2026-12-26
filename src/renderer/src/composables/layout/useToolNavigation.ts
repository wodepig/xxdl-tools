import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { LocationQueryRaw } from 'vue-router'
import { ipcClient } from '../../ipc/client'
import { useSettingsStore } from '../../stores/settingsStore'
import { useWorkbenchStore } from '../../stores/workbenchStore'
import {
  createProjectMenuMemory,
  projectMenuDestination,
  rememberProjectRoute
} from './projectMenuNavigation'

/** 工具页判断、上次打开上报、导航与固定操作，从 AppLayout.vue 抽出 */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function useToolNavigation(markKeepOpen: () => void) {
  const router = useRouter()
  const route = useRoute()
  const settingsStore = useSettingsStore()
  const workbench = useWorkbenchStore()
  const projectMenuMemory = createProjectMenuMemory()

  const activeToolId = computed(() =>
    route.name === 'tool' ? String(route.params.id ?? '') : ''
  )

  // 只有已启用的工具才计入「上次打开 / 打开次数」
  watch(
    activeToolId,
    (id) => {
      if (id && workbench.isEnabled(id)) void ipcClient.workbench.toolOpened(id)
    },
    { immediate: true }
  )
  // URL 是项目页面状态的唯一真源：只记完整路径，离开项目后不被其他菜单覆盖。
  watch(
    () => [route.name, route.fullPath] as const,
    ([name, fullPath]) => rememberProjectRoute(projectMenuMemory, name, fullPath),
    { immediate: true }
  )

  function openSettings(): void {
    router.push('/settings')
  }
  function openTool(toolId: string): void {
    if (!toolId || !workbench.isEnabled(toolId)) return
    if (route.name === 'tool' && route.params.id === toolId) return
    markKeepOpen()
    router.push(`/tools/${toolId}`)
  }
  /** 侧栏分类按钮 → 工具管理页并带上分类筛选；工具页内则右侧打开工具选择面板 */
  function selectCategory(category: string): void {
    if (route.name === 'tool') {
      void router.replace({
        name: 'tool',
        params: route.params,
        query: { ...route.query, category }
      })
      return
    }
    router.push({
      name: 'tool-manage',
      query: category && category !== 'all' ? { category } : {}
    })
  }
  /** 工作台一级菜单点击；只放行已注册的路由名，避免自定义菜单项写到无效地址 */
  const ROUTE_WHITELIST = new Set([
    'dashboard',
    'tool-manage',
    'project',
    'todo',
    'tasks',
    'settings',
    'settings-menu-items',
    'settings-categories',
    'settings-layout'
  ])
  function navigate(routeName: string, query?: LocationQueryRaw): void {
    if (!ROUTE_WHITELIST.has(routeName)) return
    if (routeName === 'project' && query === undefined) {
      const destination = projectMenuDestination(projectMenuMemory, route.name)
      if (destination) void router.push(destination)
      else void router.push({ name: 'project' })
      return
    }
    router.push(query ? { name: routeName, query } : { name: routeName })
  }
  function unpinTool(toolId: string): void {
    void settingsStore.toggleToolPinned(toolId)
  }
  /** 侧栏「已固定任务」点击：走一级任务页下钻（跨项目 / 未绑定项目任务都能进） */
  function openTask(taskId: string): void {
    if (!taskId) return
    navigate('tasks', { task: taskId })
  }
  function unpinTask(taskId: string): void {
    void settingsStore.toggleTaskPinned(taskId)
  }

  return {
    activeToolId,
    openSettings,
    openTool,
    selectCategory,
    navigate,
    unpinTool,
    openTask,
    unpinTask
  }
}
