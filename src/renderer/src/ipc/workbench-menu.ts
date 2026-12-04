import { WORKBENCH_MENU_IPC } from '../../../shared/types/workbench-menu'
import type {
  WorkbenchMenuConfig,
  WorkbenchMenuResult,
  WorkbenchMenuItem,
  WorkbenchCategory,
  WorkbenchMenuPosition,
  WorkbenchMenuDensity
} from '../../../shared/types/workbench-menu'
import type { InvokeIpc } from './workbench'

/**
 * 工作台菜单 / 分类 IPC 分组（7 个方法，全部经 invokeIpc 的 toPlain 解包）。
 * 菜单栏显示配置不在这里写：真源是 app_settings，走 ipcClient.setSettings()。
 */
export function createWorkbenchMenuApi(invokeIpc: InvokeIpc) {
  return {
    getMenus: (): Promise<WorkbenchMenuConfig> =>
      invokeIpc(WORKBENCH_MENU_IPC.GET_MENUS),

    setMenus: (items: WorkbenchMenuItem[]): Promise<WorkbenchMenuResult> =>
      invokeIpc(WORKBENCH_MENU_IPC.SET_MENUS, { items }),

    setMenuVisible: (id: string, visible: boolean): Promise<WorkbenchMenuResult> =>
      invokeIpc(WORKBENCH_MENU_IPC.SET_MENU_VISIBLE, { id, visible }),

    resetMenus: (): Promise<WorkbenchMenuResult> =>
      invokeIpc(WORKBENCH_MENU_IPC.RESET_MENUS),

    setCategories: (categories: WorkbenchCategory[]): Promise<WorkbenchMenuResult> =>
      invokeIpc(WORKBENCH_MENU_IPC.SET_CATEGORIES, { categories }),

    deleteCategory: (code: string): Promise<WorkbenchMenuResult> =>
      invokeIpc(WORKBENCH_MENU_IPC.DELETE_CATEGORY, { code }),

    resetCategories: (): Promise<WorkbenchMenuResult> =>
      invokeIpc(WORKBENCH_MENU_IPC.RESET_CATEGORIES)
  }
}

export type WorkbenchMenuApi = ReturnType<typeof createWorkbenchMenuApi>

/** 布局写入走 settings:set（app_settings 是唯一真源），供 store 与设置页复用 */
export function setMenuLayoutIpc(
  invokeIpc: InvokeIpc,
  patch: { menuPosition?: WorkbenchMenuPosition; menuDensity?: WorkbenchMenuDensity }
): Promise<void> {
  return invokeIpc('settings:set', patch)
}
