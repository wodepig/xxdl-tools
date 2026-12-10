import { app, BrowserWindow, nativeImage } from 'electron'
import defaultIconPath from '../../../resources/icon.png?asset'
import { mlog } from './logger'

/**
 * 把工作台头像同步到窗口/任务栏图标。
 *
 * - avatarDataUrl 为 null：回退 resources/icon.png（移除头像后恢复默认）；
 * - Windows/Linux：BrowserWindow.setIcon 更新运行中窗口的任务栏图标；
 * - macOS：额外更新 Dock 图标；
 * - 固定到任务栏的快捷方式图标来自安装包/快捷方式资源，运行时不保证改写。
 */
export function applyWorkspaceIcon(avatarDataUrl: string | null): void {
  let image = avatarDataUrl ? nativeImage.createFromDataURL(avatarDataUrl) : null
  let source = 'workspace-avatar'
  if (!image || image.isEmpty()) {
    image = nativeImage.createFromPath(defaultIconPath)
    source = 'default-icon'
  }
  if (image.isEmpty()) {
    mlog('app-icon', '图标解码失败，跳过 setIcon')
    return
  }

  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.setIcon(image)
  }
  app.dock?.setIcon(image)
  mlog('app-icon', `应用图标已更新 · ${source}`)
}
