import { ipcMain } from 'electron'
import { WORKBENCH_MENU_IPC } from '../../shared/types/workbench-menu'
import type {
  WorkbenchMenuConfig,
  WorkbenchMenuResult,
  WorkbenchMenuGroup,
  WorkbenchMenuRouteName
} from '../../shared/types/workbench-menu'
import { WORKBENCH_MENU_CONFIG_VERSION } from '../../shared/types/workbench-menu'
import {
  listMenuItems,
  listCategories,
  getMenuLayout,
  replaceMenuItems,
  setMenuVisible,
  resetMenuItems,
  replaceCategories,
  deleteCategory,
  resetCategories,
  isAllowedRouteName,
  type MenuItemInput,
  type CategoryInput
} from '../db/repositories/workbenchMenus'
import { listWorkbenchTools } from '../db/repositories/toolRegistry'
import { isObj, str } from '../utils/ipc-guard'
import { mlog, merror } from '../utils/logger'

/**
 * 工作台菜单 / 分类 IPC。
 * 逐字段白名单校验：未知字段忽略，任一非法字段整体拒绝该次写入。
 * builtin / customized 不接受客户端写入，由 repository 计算。
 */

const ID_RE = /^[a-z][a-z0-9-]{0,47}$/
const ICON_RE = /^i-heroicons-[a-z0-9-]+$/
const COLOR_RE = /^#[0-9a-fA-F]{6}$/
const GROUPS: WorkbenchMenuGroup[] = ['main', 'future', 'system']

/** 严格布尔：ipc-guard.bool() 只判 === true，这里要求真的布尔类型 */
function isBool(v: unknown): v is boolean {
  return typeof v === 'boolean'
}

function label(v: unknown): string | null {
  const s = str(v).trim()
  return s && s.length <= 40 ? s : null
}

function icon(v: unknown): string | null {
  const s = str(v).trim()
  return ICON_RE.test(s) ? s : null
}

function sortOrder(v: unknown): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 999999 ? v : null
}

/** 菜单 id：内置沿用原值；自定义 id 必须为合法格式、不得占用内置 id 或 all */
function menuId(v: unknown, isNew: boolean): string | null {
  const s = str(v).trim()
  if (isNew) return s === '' ? '' : null // 新建只允许空串，由主进程生成
  if (!ID_RE.test(s) || s === 'all') return null
  return s
}

function categoryCode(v: unknown, isNew: boolean): string | null {
  const s = str(v).trim()
  if (isNew) return s === '' ? '' : null
  if (!ID_RE.test(s) || s === 'all') return null
  return s
}

function optionalColor(v: unknown): string | null | undefined {
  if (v === null || v === undefined || v === '') return null
  const s = str(v).trim()
  return COLOR_RE.test(s) ? s : undefined
}

function optionalBadge(v: unknown): string | null | undefined {
  if (v === null || v === undefined || v === '') return null
  const s = str(v).trim()
  return s && s.length <= 16 ? s : undefined
}

function routeName(v: unknown): WorkbenchMenuRouteName | null | undefined {
  if (v === null || v === undefined || v === '') return null
  return isAllowedRouteName(v) ? v : undefined
}

/** 父菜单 id：空表示一级菜单；非法 id 直接拒绝写入（成环/三级由 repository 兜底清理） */
function parentId(v: unknown): string | null | undefined {
  if (v === null || v === undefined || v === '') return null
  const s = str(v).trim()
  return ID_RE.test(s) && s !== 'all' ? s : undefined
}

/** 返回 null 表示整体校验失败；id / code 为空串等价于 isNew=true（渲染层只传空 id） */
function parseMenuItem(raw: unknown): MenuItemInput | null {
  if (!isObj(raw)) return null
  const isNew = raw.isNew === true || raw.id === ''
  const id = menuId(raw.id, isNew)
  const lbl = label(raw.label)
  const ic = icon(raw.icon)
  const rn = routeName(raw.routeName)
  const pid = parentId(raw.parentId)
  const group = GROUPS.includes(raw.group as WorkbenchMenuGroup)
    ? (raw.group as WorkbenchMenuGroup)
    : null
  const so = sortOrder(raw.sortOrder)
  if (
    id === null ||
    lbl === null ||
    ic === null ||
    rn === undefined ||
    pid === undefined ||
    group === null ||
    so === null ||
    !isBool(raw.visible) ||
    !isBool(raw.disabled)
  ) {
    return null
  }
  const badge = optionalBadge(raw.badge)
  const accentColor = optionalColor(raw.accentColor)
  if (badge === undefined || accentColor === undefined) return null
  return {
    id,
    label: lbl,
    icon: ic,
    routeName: rn,
    parentId: pid,
    group,
    sortOrder: so,
    visible: raw.visible,
    disabled: raw.disabled,
    badge,
    accentColor
  }
}

function parseCategory(raw: unknown): CategoryInput | null {
  if (!isObj(raw)) return null
  const isNew = raw.isNew === true || raw.code === ''
  const code = categoryCode(raw.code, isNew)
  const lbl = label(raw.label)
  const ic = icon(raw.icon)
  const so = sortOrder(raw.sortOrder)
  if (code === null || lbl === null || ic === null || so === null || !isBool(raw.showInMenu)) {
    return null
  }
  return {
    code,
    label: lbl,
    icon: ic,
    sortOrder: so,
    showInMenu: raw.showInMenu
  }
}

function fullResult(ok: boolean, extra?: Partial<WorkbenchMenuResult>): WorkbenchMenuResult {
  return {
    ok,
    items: listMenuItems(),
    categories: listCategories(),
    layout: getMenuLayout(),
    ...extra
  }
}

function parseItemsArray(raw: unknown): MenuItemInput[] | null {
  if (!Array.isArray(raw) || raw.length > 200) return null
  const out: MenuItemInput[] = []
  for (const item of raw) {
    const parsed = parseMenuItem(item)
    if (!parsed) return null
    out.push(parsed)
  }
  return out
}

function parseCategoriesArray(raw: unknown): CategoryInput[] | null {
  if (!Array.isArray(raw) || raw.length > 200) return null
  const out: CategoryInput[] = []
  for (const item of raw) {
    const parsed = parseCategory(item)
    if (!parsed) return null
    out.push(parsed)
  }
  return out
}

export function registerWorkbenchMenuHandlers(): void {
  ipcMain.handle(WORKBENCH_MENU_IPC.GET_MENUS, (): WorkbenchMenuConfig => {
    return {
      items: listMenuItems(),
      categories: listCategories(),
      layout: getMenuLayout(),
      version: WORKBENCH_MENU_CONFIG_VERSION
    }
  })

  ipcMain.handle(WORKBENCH_MENU_IPC.SET_MENUS, (_e, params: unknown): WorkbenchMenuResult => {
    const items = parseItemsArray(isObj(params) ? params.items : undefined)
    if (!items) {
      merror('workbench-menu', 'SET_MENUS 参数校验失败')
      return fullResult(false, { error: 'invalid-params' })
    }
    try {
      replaceMenuItems(items)
      mlog('workbench-menu', `SET_MENUS 成功 · ${items.length} 项`)
      return fullResult(true)
    } catch (e) {
      merror('workbench-menu', 'SET_MENUS 失败:', e)
      return fullResult(false, { error: String(e) })
    }
  })

  ipcMain.handle(
    WORKBENCH_MENU_IPC.SET_MENU_VISIBLE,
    (_e, params: unknown): WorkbenchMenuResult => {
      if (!isObj(params)) return fullResult(false, { error: 'invalid-params' })
      const id = menuId(params.id, false)
      if (id === null || !isBool(params.visible)) {
        return fullResult(false, { error: 'invalid-params' })
      }
      const ok = setMenuVisible(id, params.visible)
      return fullResult(ok, ok ? undefined : { error: 'not-found' })
    }
  )

  ipcMain.handle(WORKBENCH_MENU_IPC.RESET_MENUS, (): WorkbenchMenuResult => {
    try {
      resetMenuItems()
      mlog('workbench-menu', 'RESET_MENUS 已恢复默认菜单')
      return fullResult(true)
    } catch (e) {
      merror('workbench-menu', 'RESET_MENUS 失败:', e)
      return fullResult(false, { error: String(e) })
    }
  })

  ipcMain.handle(
    WORKBENCH_MENU_IPC.SET_CATEGORIES,
    (_e, params: unknown): WorkbenchMenuResult => {
      const categories = parseCategoriesArray(isObj(params) ? params.categories : undefined)
      if (!categories) {
        merror('workbench-menu', 'SET_CATEGORIES 参数校验失败')
        return fullResult(false, { error: 'invalid-params' })
      }
      try {
        replaceCategories(categories)
        mlog('workbench-menu', `SET_CATEGORIES 成功 · ${categories.length} 项`)
        return fullResult(true)
      } catch (e) {
        merror('workbench-menu', 'SET_CATEGORIES 失败:', e)
        return fullResult(false, { error: String(e) })
      }
    }
  )

  ipcMain.handle(
    WORKBENCH_MENU_IPC.DELETE_CATEGORY,
    (_e, params: unknown): WorkbenchMenuResult => {
      if (!isObj(params)) return fullResult(false, { error: 'invalid-params' })
      const code = categoryCode(params.code, false)
      if (code === null) return fullResult(false, { error: 'invalid-params' })
      try {
        const res = deleteCategory(code)
        if (res.ok) {
          mlog(
            'workbench-menu',
            `DELETE_CATEGORY ${code} · 回归默认分类工具数 ${res.affectedToolCount}`
          )
        }
        return fullResult(res.ok, {
          error: res.reason,
          affectedToolCount: res.affectedToolCount,
          tools: res.ok ? listWorkbenchTools() : undefined
        })
      } catch (e) {
        merror('workbench-menu', 'DELETE_CATEGORY 失败:', e)
        return fullResult(false, { error: String(e) })
      }
    }
  )

  ipcMain.handle(WORKBENCH_MENU_IPC.RESET_CATEGORIES, (): WorkbenchMenuResult => {
    try {
      resetCategories()
      mlog('workbench-menu', 'RESET_CATEGORIES 已恢复默认分类')
      return fullResult(true, { tools: listWorkbenchTools() })
    } catch (e) {
      merror('workbench-menu', 'RESET_CATEGORIES 失败:', e)
      return fullResult(false, { error: String(e) })
    }
  })
}
