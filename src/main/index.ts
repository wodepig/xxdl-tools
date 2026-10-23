import { app, shell, BrowserWindow } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { registerAllIpcHandlers } from './ipc'
import { initDataRoot } from './utils/paths'
import { startHotkeys, stopHotkeys } from './utils/quick-phrase-hotkeys'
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

function createWindow(): void {
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    show: false,
    autoHideMenuBar: true,
    icon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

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
app.whenReady().then(() => {
  // Set app user model id for windows
  electronApp.setAppUserModelId('com.electron')

  // 初始化数据根目录（已配置则读取；未配置则用临时默认目录，由界面引导用户选择）
  initDataRoot()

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

  createWindow()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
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
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
