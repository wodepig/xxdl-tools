import { app, dialog, shell, BrowserWindow, screen } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { registerAllIpcHandlers } from './ipc'
import { getDataRootDir, initDataRoot } from './utils/paths'
import { closeDatabase } from './db/bootstrap'
import { dbFilePath, openConnection } from './db/connection'
import { prepareOpenedDatabase } from './db/databaseGate'
import { getWindowState, saveWindowState } from './db/repositories/windowState'
import { getAppSettings } from './db/repositories/workbenchConfig'
import { applyWorkspaceIcon } from './utils/app-icon'
import type { WindowState } from '../shared/types/workbench'
import { startHotkeys, stopHotkeys } from './utils/quick-phrase-hotkeys'
import { startTodoReminders, stopTodoReminders, rescheduleTodoReminders } from './utils/todo-reminders'
import { mlog, merror } from './utils/logger'
import icon from '../../resources/icon.png?asset'

// 主进程未捕获异常 / 未处理的 Promise  rejection。
// 这类错误如果发生在 IPC handler 内部，会导致 invoke 永不返回（界面表现为「点了没反应」），
// 所以必须记下来。
process.on('uncaughtException', (err) => {
  merror('main', '未捕获异常:', err?.stack || err)
})
process.on('unhandledRejection', (reason) => {
  merror('main', '未处理的 Promise 拒绝:', reason)
})

// 必须在 app ready 之前设置：解决 Windows 下 GPU 磁盘缓存目录权限不足
// （Unable to move/create cache: 拒绝访问）导致的刷屏报错
app.commandLine.appendSwitch('disk-cache-size', '0')
app.commandLine.appendSwitch('disable-gpu-cache')

/** 上次的窗口位置是否仍在某个显示器的工作区内（拔掉外接屏后不要恢复出界窗口） */
function isValidBounds(state: WindowState): boolean {
  if (!state.width || !state.height) return false
  const rect = {
    x: state.x ?? 0,
    y: state.y ?? 0,
    width: state.width,
    height: state.height
  }
  try {
    const area = screen.getDisplayMatching(rect).workArea
    const cx = rect.x + rect.width / 2
    const cy = rect.y + rect.height / 2
    return cx >= area.x && cx <= area.x + area.width && cy >= area.y && cy <= area.y + area.height
  } catch {
    return false
  }
}

function createWindow(): void {
  const saved = getWindowState()
  const restoreBounds = saved && isValidBounds(saved)

  const options = {
    width: restoreBounds ? saved!.width : 1200,
    height: restoreBounds ? saved!.height : 800,
    x: restoreBounds ? (saved!.x ?? undefined) : undefined,
    y: restoreBounds ? (saved!.y ?? undefined) : undefined,
    show: false,
    // 工作台样式：隐藏系统原生标题栏，窗口拖拽 / 控制全部交给渲染层细顶栏与悬浮条
    frame: false,
    autoHideMenuBar: true,
    backgroundColor: '#f4f6f8',
    icon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  }
  const mainWindow = new BrowserWindow(options)
  // 启动时把数据库里的工作台头像同步到窗口/任务栏；无则保持默认 icon
  applyWorkspaceIcon(getAppSettings().profile.workspaceAvatar)

  // 窗口 bounds 落盘：move/resize 高频，防抖 300ms；close 时强制 flush
  let saveTimer: ReturnType<typeof setTimeout> | null = null
  const flushWindowState = (): void => {
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    if (mainWindow.isDestroyed()) return
    const bounds = mainWindow.getBounds()
    let displayId: number | null = null
    try {
      displayId = screen.getDisplayMatching(bounds).id
    } catch {
      /* 显示器信息取不到不影响保存 */
    }
    saveWindowState({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      maximized: mainWindow.isMaximized(),
      display_id: displayId
    })
  }
  const scheduleSave = (): void => {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(flushWindowState, 300)
  }

  mainWindow.on('ready-to-show', () => {
    if (restoreBounds && saved!.maximized) mainWindow.maximize()
    mainWindow.show()
  })
  mainWindow.on('move', scheduleSave)
  mainWindow.on('resize', scheduleSave)
  mainWindow.on('maximize', scheduleSave)
  mainWindow.on('unmaximize', scheduleSave)
  mainWindow.on('close', flushWindowState)
  // 用户回到应用时补一次重排：休眠/改系统时间后定时器可能已偏
  mainWindow.on('focus', () => rescheduleTodoReminders())

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(async () => {
  // Set app user model id for windows
  // 必须与 electron-builder.yml 的 appId 一致，Windows Toast 才会归到本应用；
  // 改这里之前先确认安装包快捷方式的 AUMID，否则通知不显示。
  electronApp.setAppUserModelId('com.electron.app')

  // 初始化数据根目录（已配置则读取；未配置则用临时默认目录，由界面引导用户选择）
  initDataRoot()

  // 打开 workbench.db，并在注册 IPC / 创建窗口前完成 SQL 确认、备份和执行。
  openConnection()
  const prepared = await prepareOpenedDatabase({
    databasePath: dbFilePath(),
    backupRoot: getDataRootDir()
  })
  if (!prepared.ok) {
    closeDatabase()
    app.exit(prepared.reason === 'canceled' ? 0 : 1)
    return
  }

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // Register all IPC handlers
  registerAllIpcHandlers()
  mlog('main', 'IPC handler 注册完成，窗口即将创建')

  // 快捷短语的全局快捷键：必须在 app ready 之后注册，
  // 且要早于用户操作，这样在别的软件里按下就能直接复制话术
  startHotkeys()

  // 待办到期提醒：事件驱动，只在有到期项时挂一个定时器（不是轮询）
  startTodoReminders()

  createWindow()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
}).catch((error) => {
  const message = error instanceof Error ? error.stack || error.message : String(error)
  merror('main', '数据库启动失败:', message)
  try {
    closeDatabase()
  } catch {
    /* 启动清理失败不覆盖原始错误 */
  }
  dialog.showErrorBox('数据库启动失败', message)
  app.exit(1)
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// 退出前解绑全局快捷键（Electron 自己也会清，显式做一遍便于日志排查）
app.on('will-quit', () => {
  stopHotkeys()
  stopTodoReminders()
  closeDatabase()
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
