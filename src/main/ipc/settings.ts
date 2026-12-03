import { ipcMain } from 'electron'
import type { AppSettings } from '../../shared/types/settings'
import { getAppSettings, setAppSettings } from '../db/repositories/workbenchConfig'

/**
 * 应用设置。
 * 底层从 settings.json 换成 workbench_config 的 app_settings 键，
 * settings:get / settings:set 的 channel 与「浅合并」语义保持不变。
 * 首次默认值由 ensureSchema() seed，不再有「读文件时自动写默认文件」的副作用。
 */
export function registerSettingsHandlers(): void {
  ipcMain.handle('settings:get', (): AppSettings => {
    return getAppSettings()
  })

  ipcMain.handle('settings:set', (_event, partial: Partial<AppSettings>): void => {
    setAppSettings(partial)
  })
}
