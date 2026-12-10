import { ipcMain } from 'electron'
import { getToolData, setToolData, deleteToolData } from '../storage'
import { getDataRootDir, chooseDataRoot, isDataRootConfigured } from '../utils/paths'
import { refreshHotkeys } from '../utils/quick-phrase-hotkeys'
import { cancelFfmpegDownload } from '../utils/ffmpeg-manager'
import { switchDatabase } from '../db/bootstrap'
import { getAppSettings } from '../db/repositories/workbenchConfig'
import { applyWorkspaceIcon } from '../utils/app-icon'
import { mlog, resetLoggerCache } from '../utils/logger'

/**
 * 快捷短语的全局快捷键绑定存在 workbench.db 的 tool_quick_phrase_config 表里。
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
    const next = await chooseDataRoot()
    if (!next) return null

    // 严格按序：paths.ts 已更新指针与 dataRoot 缓存，
    // switchDatabase 内 close 旧连接 → open 新库 → 幂等建表 → 版本迁移。
    switchDatabase(next)
    resetLoggerCache() // logger.ts 的 logFile 是进程内缓存
    cancelFfmpegDownload() // 正在下载的 ffmpeg 属于旧目录，取消掉
    refreshHotkeys() // 快捷短语配置来自新库，重新注册
    // 新库的工作台头像可能不同，同步任务栏图标
    applyWorkspaceIcon(getAppSettings().profile.workspaceAvatar)
    mlog('data', `数据目录已切换到 ${next}，数据库 / 日志 / 快捷键均已刷新`)
    return next
  })
}
