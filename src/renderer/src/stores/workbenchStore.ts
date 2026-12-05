import { computed, ref } from 'vue'
import { ipcClient } from '../ipc/client'
import { useSettingsStore } from './settingsStore'
import {
  WORKBENCH_MENU_GROUP_ORDER,
  DEFAULT_WORKBENCH_MENU_LAYOUT
} from '../../../shared/types/workbench-menu'
import type {
  WorkbenchMenuItem,
  WorkbenchCategory,
  WorkbenchMenuLayout,
  WorkbenchMenuResult,
  WorkbenchMenuPosition,
  WorkbenchMenuDensity
} from '../../../shared/types/workbench-menu'
import type { WorkbenchTool, ToolMetaPatch } from '../../../shared/types/workbench'

/**
 * 工作台单例 store（手写单例，项目无 Pinia）。
 *
 * 工具注册表：`tools` 来自 workbench:get-tools，是工具清单唯一真源。
 * 菜单 / 分类：来自 workbench-menu:get-menus（menu_items / menu_categories 两张表），
 * 由 ensureMenusLoaded() 带去重与错误态地一次性加载。
 * 菜单栏显示配置 menuLayout 只读聚合自 app_settings，写入走 ipcClient.setSettings。
 */

function useWorkbenchStoreInternal() {
  const tools = ref<WorkbenchTool[]>([])
  const menuItems = ref<WorkbenchMenuItem[]>([])
  const categories = ref<WorkbenchCategory[]>([])
  const menuLayout = ref<WorkbenchMenuLayout>({ ...DEFAULT_WORKBENCH_MENU_LAYOUT })
  const loading = ref(false)
  const error = ref<string | null>(null)
  const menuLoading = ref(false)
  const menuError = ref<string | null>(null)

  let loaded = false
  let loadPromise: Promise<void> | null = null
  let menusLoaded = false
  let menusLoadPromise: Promise<void> | null = null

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

  /**
   * 分类：仅「可在菜单栏展示」的，按 sortOrder 排序。
   * app_settings.showToolCategories 是总开关，关闭时三种菜单栏都不展示分类区块。
   */
  const visibleCategories = computed<WorkbenchCategory[]>(() => {
    if (!useSettingsStore().showToolCategories.value) return []
    return categories.value
      .filter((c) => c.showInMenu)
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code))
  })

  const visibleMenuItems = computed<WorkbenchMenuItem[]>(() =>
    menuItems.value
      .filter((m) => m.visible)
      .slice()
      .sort(
        (a, b) =>
          WORKBENCH_MENU_GROUP_ORDER[a.group] - WORKBENCH_MENU_GROUP_ORDER[b.group] ||
          a.sortOrder - b.sortOrder
      )
  )

  function applyMenuResult(res: WorkbenchMenuResult): void {
    menuItems.value = res.items
    categories.value = res.categories
    menuLayout.value = res.layout
    if (Array.isArray(res.tools)) tools.value = res.tools
  }

  /** 真实加载菜单 / 分类 / 布局；force=true 用于切换数据目录后强制重载 */
  async function loadMenus(force = false): Promise<void> {
    if (menusLoaded && !force) return
    if (menusLoadPromise) return menusLoadPromise
    menuLoading.value = true
    menuError.value = null
    menusLoadPromise = (async () => {
      try {
        const config = await ipcClient.workbenchMenu.getMenus()
        menuItems.value = config.items
        categories.value = config.categories
        menuLayout.value = config.layout
        menusLoaded = true
      } catch (e) {
        menuError.value = e instanceof Error ? e.message : String(e)
      } finally {
        menuLoading.value = false
        menusLoadPromise = null
      }
    })()
    return menusLoadPromise
  }

  /** 带去重的入口；替换单例初始化里的 fire-and-forget */
  async function ensureMenusLoaded(force = false): Promise<void> {
    if (menusLoaded && !force) return
    if (menusLoadPromise) return menusLoadPromise
    return loadMenus(force)
  }

  /** 乐观更新 + 失败回滚 + 成功后用回传全量覆盖 */
  async function runMenuWrite(
    optimistic: () => void,
    rollback: () => void,
    call: () => Promise<WorkbenchMenuResult>
  ): Promise<boolean> {
    optimistic()
    try {
      const res = await call()
      if (res.ok) applyMenuResult(res)
      else rollback()
      return res.ok
    } catch {
      rollback()
      return false
    }
  }

  function setMenuItems(items: WorkbenchMenuItem[]): Promise<boolean> {
    const prev = [...menuItems.value]
    return runMenuWrite(
      () => {
        menuItems.value = [...items]
      },
      () => {
        menuItems.value = prev
      },
      () => ipcClient.workbenchMenu.setMenus(items)
    )
  }

  function setMenuVisible(id: string, visible: boolean): Promise<boolean> {
    const prev = [...menuItems.value]
    return runMenuWrite(
      () => {
        menuItems.value = menuItems.value.map((m) => (m.id === id ? { ...m, visible } : m))
      },
      () => {
        menuItems.value = prev
      },
      () => ipcClient.workbenchMenu.setMenuVisible(id, visible)
    )
  }

  function resetMenus(): Promise<boolean> {
    const prev = [...menuItems.value]
    return runMenuWrite(
      () => {},
      () => {
        menuItems.value = prev
      },
      () => ipcClient.workbenchMenu.resetMenus()
    )
  }

  function setCategories(next: WorkbenchCategory[]): Promise<boolean> {
    const prev = [...categories.value]
    return runMenuWrite(
      () => {
        categories.value = [...next]
      },
      () => {
        categories.value = prev
      },
      () => ipcClient.workbenchMenu.setCategories(next)
    )
  }

  function deleteCategory(code: string): Promise<boolean> {
    const prev = [...categories.value]
    const prevTools = [...tools.value]
    return runMenuWrite(
      () => {
        categories.value = categories.value.filter((c) => c.code !== code)
      },
      () => {
        categories.value = prev
        tools.value = prevTools
      },
      () => ipcClient.workbenchMenu.deleteCategory(code)
    )
  }

  function resetCategories(): Promise<boolean> {
    const prev = [...categories.value]
    const prevTools = [...tools.value]
    return runMenuWrite(
      () => {},
      () => {
        categories.value = prev
        tools.value = prevTools
      },
      () => ipcClient.workbenchMenu.resetCategories()
    )
  }

  /** 布局真源在 app_settings：写 settings:set，成功后同步本地与 settingsStore */
  async function setMenuLayout(patch: {
    menuPosition?: WorkbenchMenuPosition
    menuDensity?: WorkbenchMenuDensity
  }): Promise<boolean> {
    const prev = { ...menuLayout.value }
    menuLayout.value = { ...menuLayout.value, ...patch }
    try {
      await ipcClient.setSettings(patch)
      // settingsStore 是布局的渲染真源，写成功后同步它，避免两套状态打架
      const settings = useSettingsStore()
      if (patch.menuPosition !== undefined) settings.menuPosition.value = patch.menuPosition
      if (patch.menuDensity !== undefined) {
        settings.menuDensity.value = patch.menuDensity
        settings.sidebarCollapsed.value = patch.menuDensity === 'icons'
      }
      return true
    } catch {
      menuLayout.value = prev
      return false
    }
  }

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
  async function setMeta(toolId: string, patch: ToolMetaPatch): Promise<boolean> {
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

  /** 兼容旧接口名（P3 之前预留的占位） */
  function patchMenuItems(items: WorkbenchMenuItem[]): void {
    menuItems.value = [...items]
  }

  return {
    tools,
    enabledTools,
    menuItems,
    visibleMenuItems,
    categories,
    visibleCategories,
    menuLayout,
    loading,
    error,
    menuLoading,
    menuError,
    refresh,
    ensureLoaded,
    loadMenus,
    ensureMenusLoaded,
    isEnabled,
    setEnabled,
    setMeta,
    restoreMeta,
    setLayout,
    setMenuItems,
    setMenuVisible,
    resetMenus,
    setCategories,
    deleteCategory,
    resetCategories,
    setMenuLayout,
    patchMenuItems
  }
}

let instance: ReturnType<typeof useWorkbenchStoreInternal> | null = null
export function useWorkbenchStore(): ReturnType<typeof useWorkbenchStoreInternal> {
  if (!instance) {
    instance = useWorkbenchStoreInternal()
    void instance.ensureLoaded()
    void instance.ensureMenusLoaded()
  }
  return instance
}
