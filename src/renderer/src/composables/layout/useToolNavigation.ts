import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { LocationQueryRaw } from 'vue-router'
import { ipcClient } from '../../ipc/client'
import { useSettingsStore } from '../../stores/settingsStore'
import { useWorkbenchStore } from '../../stores/workbenchStore'
import { useProjectStore } from '../../stores/projectStore'
import { usePinnedAliases } from '../../utils/pinnedAliases'
import { pinnedProjectTarget } from '../../utils/pinnedProjects'
import type { MenuPageMemoryController } from './menuPageMemory'

/** 工具页判断、上次打开上报、导航与固定操作，从 AppLayout.vue 抽出 */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function useToolNavigation(markKeepOpen: () => void, pageMemory: MenuPageMemoryController) {
  const router = useRouter()
  const route = useRoute()
  const settingsStore = useSettingsStore()
  const workbench = useWorkbenchStore()
  const projectStore = useProjectStore()
  const aliases = usePinnedAliases()

  const activeToolId = computed(() => (route.name === 'tool' ? String(route.params.id ?? '') : ''))

  // 只有已启用的工具才计入「上次打开 / 打开次数」
  watch(
    activeToolId,
    (id) => {
      if (id && workbench.isEnabled(id)) void ipcClient.workbench.toolOpened(id)
    },
    { immediate: true }
  )
  // 冷启动/深链时菜单注册表可能晚于首个路由到达；加载完成后补记当前位置。
  watch(
    () => workbench.visibleMenuItems.value.map((item) => item.id).join('|'),
    () => pageMemory.rememberCurrent()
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
  function navigate(routeName: string, query?: LocationQueryRaw, menuId?: string): void {
    if (!ROUTE_WHITELIST.has(routeName)) return
    if (menuId) {
      pageMemory.navigateMenu(menuId, routeName, query as Record<string, string> | undefined)
      return
    }
    router.push(query ? { name: routeName, query } : { name: routeName })
  }
  function unpinTool(toolId: string): void {
    aliases.removeAlias('tool', toolId)
    void settingsStore.toggleToolPinned(toolId)
  }
  /** 侧栏「已固定任务」点击：走一级任务页下钻（跨项目 / 未绑定项目任务都能进） */
  function openTask(taskId: string): void {
    if (!taskId) return
    void router.push({ name: 'tasks', query: { task: taskId } })
  }
  function unpinTask(taskId: string): void {
    aliases.removeAlias('task', taskId)
    void settingsStore.toggleTaskPinned(taskId)
  }
  /** 侧栏已固定项目：普通快捷跳转，按最新归档/删除状态选择可打开的目标。 */
  function openPinnedProject(projectId: string): void {
    const project = projectStore.pinnedProjects.value.find((p) => p.id === projectId)
    const target = pinnedProjectTarget(project)
    if (target) void router.push(target)
  }
  function unpinProject(projectId: string): void {
    aliases.removeAlias('project', projectId)
    void settingsStore.toggleProjectPinned(projectId)
  }

  return {
    activeToolId,
    openSettings,
    openTool,
    selectCategory,
    navigate,
    unpinTool,
    openTask,
    unpinTask,
    openPinnedProject,
    unpinProject
  }
}
