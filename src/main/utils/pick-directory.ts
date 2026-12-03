import { dialog, BrowserWindow } from 'electron'
import type { OpenDialogOptions } from 'electron'
import { recordDir } from '../db/repositories/dirHistory'

export interface PickDirectoryOptions {
  title?: string
  defaultPath?: string
  /** 选目录成功后主动写入目录历史；不传则不记录 */
  history?: { toolId: string; slot: string }
}

/**
 * 统一的「选目录 + 目录历史上报」封装。
 *
 * 本期只让新增的工作台代码使用；13 处存量 dialog.showOpenDialog 调用点
 * 不批量替换，避免扩大回归面。
 */
export async function pickDirectory(options: PickDirectoryOptions = {}): Promise<string | null> {
  const dialogOptions: OpenDialogOptions = {
    title: options.title ?? '选择目录',
    properties: ['openDirectory', 'createDirectory']
  }
  if (options.defaultPath) dialogOptions.defaultPath = options.defaultPath

  const win = BrowserWindow.getFocusedWindow()
  const result = win
    ? await dialog.showOpenDialog(win, dialogOptions)
    : await dialog.showOpenDialog(dialogOptions)
  if (result.canceled || result.filePaths.length === 0) return null

  const dir = result.filePaths[0]
  if (options.history) {
    recordDir(options.history.toolId, options.history.slot, dir)
  }
  return dir
}
