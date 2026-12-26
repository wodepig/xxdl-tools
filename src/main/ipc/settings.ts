import { ipcMain } from 'electron'
import type { AppSettings, UserProfile } from '../../shared/types/settings'
import { DEFAULT_USER_PROFILE, SURFACE_TONES } from '../../shared/types/settings'
import { getAppSettings, setAppSettings } from '../db/repositories/workbenchConfig'
import { rescheduleTodoReminders } from '../utils/todo-reminders'
import { applyWorkspaceIcon } from '../utils/app-icon'

/**
 * 应用设置。
 * 底层从 settings.json 换成 workbench_config 的 app_settings 键，
 * settings:get / settings:set 的 channel 与「浅合并」语义保持不变。
 * 默认值来自 SQL 初始化/迁移文件，不再由启动时 seed 或读文件自动写入。
 *
 * 这里补一层运行时白名单校验：IPC 入参不受 TS 类型保护，
 * 尤其是菜单布局的枚举值，非法值必须被拦下，避免写坏 app_settings。
 */
const MENU_POSITIONS = ['left', 'top', 'floating']
const MENU_DENSITIES = ['detailed', 'icons', 'text']
const THEMES = ['dark', 'light', 'system']
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/
const AVATAR_RE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/
const AVATAR_MAX = 200_000
const PROFILE_NAME_MAX = 40
const PROFILE_SIGNATURE_MAX = 80

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

function sanitizeAvatar(raw: unknown): string | null | undefined {
  if (raw === undefined || raw === null) return null
  if (typeof raw !== 'string' || raw.length > AVATAR_MAX || !AVATAR_RE.test(raw)) return undefined
  return raw
}

function sanitizeProfile(raw: unknown): UserProfile | null {
  if (!isObj(raw)) return null
  const displayName = typeof raw.displayName === 'string' ? raw.displayName.trim() : ''
  if (!displayName || displayName.length > PROFILE_NAME_MAX) return null
  const signature = typeof raw.signature === 'string' ? raw.signature.trim() : ''
  if (signature.length > PROFILE_SIGNATURE_MAX) return null
  const avatar = sanitizeAvatar(raw.avatar)
  if (avatar === undefined) return null
  // 老 profile 没有工作台字段时补默认，避免升级后保存被拒
  const workspaceName =
    raw.workspaceName === undefined
      ? DEFAULT_USER_PROFILE.workspaceName
      : typeof raw.workspaceName === 'string'
        ? raw.workspaceName.trim()
        : ''
  if (!workspaceName || workspaceName.length > PROFILE_NAME_MAX) return null
  const workspaceAvatar = sanitizeAvatar(raw.workspaceAvatar)
  if (workspaceAvatar === undefined) return null
  return { displayName, signature, avatar, workspaceName, workspaceAvatar }
}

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
  if (p.pinnedProjects !== undefined) {
    if (!Array.isArray(p.pinnedProjects) || p.pinnedProjects.some((v) => typeof v !== 'string')) {
      return null
    }
    out.pinnedProjects = p.pinnedProjects as string[]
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
  if (p.profile !== undefined) {
    const profile = sanitizeProfile(p.profile)
    if (!profile) return null
    out.profile = profile
  }
  if (p.accentColor !== undefined) {
    if (p.accentColor === null) out.accentColor = null
    else if (typeof p.accentColor === 'string' && HEX_COLOR_RE.test(p.accentColor)) {
      out.accentColor = p.accentColor.toLowerCase()
    } else return null
  }
  if (p.surfaceTone !== undefined) {
    if (
      typeof p.surfaceTone !== 'string' ||
      !(SURFACE_TONES as readonly string[]).includes(p.surfaceTone)
    ) {
      return null
    }
    out.surfaceTone = p.surfaceTone as AppSettings['surfaceTone']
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
      const before = getAppSettings()
      setAppSettings(safe)
      // 工作台头像变化时同步窗口/任务栏图标；只在变化时调用，避免其它设置反复重置图标
      if (safe.profile && safe.profile.workspaceAvatar !== before.profile.workspaceAvatar) {
        applyWorkspaceIcon(safe.profile.workspaceAvatar)
      }
      // 提醒开关可能刚被改：立即按新设置重排（开启时马上补一次到期检查）
      if ('todoReminders' in safe) rescheduleTodoReminders()
    }
  })
}
