import { computed, ref } from 'vue'
import { ipcClient } from '../ipc/client'
import { DEFAULT_WORKBENCH_MENU_ITEMS } from '../../../shared/types/workbench-menu'
import type { WorkbenchMenuItem } from '../../../shared/types/workbench-menu'
import type { WorkbenchTool, ToolMetaPatch } from '../../../shared/types/workbench'

/**
 * 工作台单例 store（手写单例，项目无 Pinia；写法照 stores/settingsStore.ts）。
 *
 * 工具注册表的渲染层唯一真源：`tools` 来自 workbench: get-tools，
 * router guard / AppLayout / AppSidebar / 两个工作台页都从这里派生。
 * 菜单部分本期只是接口预留，喂内置默认值、不产生任何 IPC。
 */

const GROUP_ORDER: Record<WorkbenchMenuItem['group'], number> = {
  main: 0,
  future: 1,
  system: 2
}

function useWorkbenchStoreInternal() {
  const tools = ref<WorkbenchTool[]>([])
  const menuItems = ref<WorkbenchMenuItem[]>([...DEFAULT_WORKBENCH_MENU_ITEMS])
  const loading = ref(false)
  const error = ref<string | null>(null)

  let loaded = false
  let loadPromise: Promise<void> | null = null

  async function refresh(): Promise<void> {
    loading.value = true
    error.value = null
    try {
      tools.value = await ipcClient.workbench.getTools()
      loaded = true
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
    } finally {
      loading.value = false
    }
  }

  /** 路由守卫里会并发调用，用 loadPromise 去重，避免重复 IPC */
  async function ensureLoaded(): Promise<void> {
    if (loaded) return
    if (loadPromise) return loadPromise
    loadPromise = refresh().finally(() => {
      loadPromise = null
    })
    return loadPromise
  }

  const enabledTools = computed(() => tools.value.filter((t) => t.enabled))

  const visibleMenuItems = computed<WorkbenchMenuItem[]>(() =>
    menuItems.value
      .filter((m) => m.visible)
      .slice()
      .sort(
        (a, b) =>
          GROUP_ORDER[a.group] - GROUP_ORDER[b.group] || a.sortOrder - b.sortOrder
      )
  )

  function isEnabled(toolId: string): boolean {
    return tools.value.find((t) => t.toolId === toolId)?.enabled === true
  }

  /** 乐观更新开关；失败回滚，成功用主进程回传的全量清单覆盖 */
  async function setEnabled(toolId: string, enabled: boolean): Promise<boolean> {
    const prev = [...tools.value]
    tools.value = tools.value.map((t) =>
      t.toolId === toolId ? { ...t, enabled } : t
    )
    try {
      const res = await ipcClient.workbench.setToolEnabled(toolId, enabled)
      if (res.ok && Array.isArray(res.tools)) tools.value = res.tools
      else tools.value = prev
      return res.ok
    } catch {
      tools.value = prev
      return false
    }
  }

  /** 编辑 / 恢复展示元数据，成功后用回传清单覆盖 */
  async function setMeta(
    toolId: string,
    patch: ToolMetaPatch
  ): Promise<boolean> {
    const res = await ipcClient.workbench.setToolMeta({ toolId, patch })
    if (res.ok && Array.isArray(res.tools)) tools.value = res.tools
    return res.ok
  }

  async function restoreMeta(toolId: string): Promise<boolean> {
    const res = await ipcClient.workbench.setToolMeta({ toolId, restore: true })
    if (res.ok && Array.isArray(res.tools)) tools.value = res.tools
    return res.ok
  }

  /** 分类归属 / 排序复用既有 SET_TOOL_LAYOUT */
  async function setLayout(
    toolId: string,
    patch: { sortOrder?: number; categoryOverride?: string | null }
  ): Promise<boolean> {
    const res = await ipcClient.workbench.setToolLayout({ toolId, ...patch })
    if (res.ok) await refresh()
    return res.ok
  }

  // ——— 菜单 / 菜单管理接口预留（本期不实现，见 shared/types/workbench-menu.ts）———

  /**
   * 后续接 DB 时改成：`menuItems.value = (await ipcClient.workbenchMenu.getMenus()).items`。
   * 本期只把内置默认菜单灌进内存，不发任何 IPC。
   */
  async function loadMenus(): Promise<void> {
    menuItems.value = [...DEFAULT_WORKBENCH_MENU_ITEMS]
  }

  /** 后续接 DB 时改成调用 SET_MENUS 持久化；本期只改内存态 */
  function patchMenuItems(items: WorkbenchMenuItem[]): void {
    menuItems.value = [...items]
  }

  return {
    tools,
    enabledTools,
    menuItems,
    visibleMenuItems,
    loading,
    error,
    refresh,
    ensureLoaded,
    isEnabled,
    setEnabled,
    setMeta,
    restoreMeta,
    setLayout,
    loadMenus,
    patchMenuItems
  }
}

let instance: ReturnType<typeof useWorkbenchStoreInternal> | null = null
export function useWorkbenchStore(): ReturnType<typeof useWorkbenchStoreInternal> {
  if (!instance) {
    instance = useWorkbenchStoreInternal()
    void instance.ensureLoaded()
    void instance.loadMenus()
  }
  return instance
}
