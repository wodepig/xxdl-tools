import { ipcMain } from 'electron'
import { getToolData, setToolData, deleteToolData } from '../storage'
import { getDataRootDir, chooseDataRoot, isDataRootConfigured } from '../utils/paths'
import { refreshHotkeys } from '../utils/quick-phrase-hotkeys'
import { mlog } from '../utils/logger'

/**
 * 快捷短语的全局快捷键绑定存在它自己的 tools/quick-phrase.json 里。
 * 这里的「清空工具数据」会连配置一起删掉，如果不重新注册，
 * 那些键会一直被 globalShortcut 占着却什么也触发不了，必须同步解绑。
 */
const TOOLS_WITH_GLOBAL_HOTKEYS = new Set(['quick-phrase'])

export function registerDataHandlers(): void {
  ipcMain.handle('data:get', (_event, toolId: string) => {
    return getToolData(toolId)
  })

  ipcMain.handle('data:set', (_event, toolId: string, data: unknown) => {
    setToolData(toolId, data)
  })

  ipcMain.handle('data:delete', (_event, toolId: string) => {
    deleteToolData(toolId)
    if (TOOLS_WITH_GLOBAL_HOTKEYS.has(toolId)) {
      mlog('data', `${toolId} 配置已删除，同步解绑其全局快捷键`)
      refreshHotkeys()
    }
  })

  // 获取当前数据目录
  ipcMain.handle('storage:get-data-dir', (): string => {
    return getDataRootDir()
  })

  // 是否已配置数据目录
  ipcMain.handle('storage:is-data-configured', (): boolean => {
    return isDataRootConfigured()
  })

  // 让用户重新选择数据目录
  ipcMain.handle('storage:choose-data-dir', async (): Promise<string | null> => {
    return chooseDataRoot()
  })
}
