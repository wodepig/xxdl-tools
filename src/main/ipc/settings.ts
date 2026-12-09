import { ipcMain } from 'electron'
import type { AppSettings } from '../../shared/types/settings'
import { getAppSettings, setAppSettings } from '../db/repositories/workbenchConfig'
import { rescheduleTodoReminders } from '../utils/todo-reminders'

/**
 * 应用设置。
 * 底层从 settings.json 换成 workbench_config 的 app_settings 键，
 * settings:get / settings:set 的 channel 与「浅合并」语义保持不变。
 * 首次默认值由 ensureSchema() seed，不再有「读文件时自动写默认文件」的副作用。
 *
 * 这里补一层运行时白名单校验：IPC 入参不受 TS 类型保护，
 * 尤其是菜单布局的枚举值，非法值必须被拦下，避免写坏 app_settings。
 */
const MENU_POSITIONS = ['left', 'top', 'floating']
const MENU_DENSITIES = ['detailed', 'icons', 'text']
const THEMES = ['dark', 'light', 'system']

function sanitize(partial: unknown): Partial<AppSettings> | null {
  if (!partial || typeof partial !== 'object' || Array.isArray(partial)) return null
  const p = partial as Record<string, unknown>
  const out: Partial<AppSettings> = {}

  if (p.theme !== undefined) {
    if (typeof p.theme !== 'string' || !THEMES.includes(p.theme)) return null
    out.theme = p.theme as AppSettings['theme']
  }
  if (p.sidebarCollapsed !== undefined) {
    if (typeof p.sidebarCollapsed !== 'boolean') return null
    out.sidebarCollapsed = p.sidebarCollapsed
  }
  if (p.sidebarPinned !== undefined) {
    if (typeof p.sidebarPinned !== 'boolean') return null
    out.sidebarPinned = p.sidebarPinned
  }
  if (p.pinnedTools !== undefined) {
    if (!Array.isArray(p.pinnedTools) || p.pinnedTools.some((v) => typeof v !== 'string')) {
      return null
    }
    out.pinnedTools = p.pinnedTools as string[]
  }
  if (p.pinnedTasks !== undefined) {
    if (!Array.isArray(p.pinnedTasks) || p.pinnedTasks.some((v) => typeof v !== 'string')) {
      return null
    }
    out.pinnedTasks = p.pinnedTasks as string[]
  }
  if (p.menuPosition !== undefined) {
    if (typeof p.menuPosition !== 'string' || !MENU_POSITIONS.includes(p.menuPosition)) return null
    out.menuPosition = p.menuPosition as AppSettings['menuPosition']
  }
  if (p.menuDensity !== undefined) {
    if (typeof p.menuDensity !== 'string' || !MENU_DENSITIES.includes(p.menuDensity)) return null
    out.menuDensity = p.menuDensity as AppSettings['menuDensity']
  }
  if (p.showToolCategories !== undefined) {
    if (typeof p.showToolCategories !== 'boolean') return null
    out.showToolCategories = p.showToolCategories
  }
  if (p.todoReminders !== undefined) {
    if (typeof p.todoReminders !== 'boolean') return null
    out.todoReminders = p.todoReminders
  }
  return out
}

export function registerSettingsHandlers(): void {
  ipcMain.handle('settings:get', (): AppSettings => {
    return getAppSettings()
  })

  ipcMain.handle('settings:set', (_event, partial: unknown): void => {
    const safe = sanitize(partial)
    if (safe && Object.keys(safe).length > 0) {
      setAppSettings(safe)
      // 提醒开关可能刚被改：立即按新设置重排（开启时马上补一次到期检查）
      if ('todoReminders' in safe) rescheduleTodoReminders()
    }
  })
}
