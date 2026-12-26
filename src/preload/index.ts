import { contextBridge, clipboard, nativeImage } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'

// Custom APIs for renderer
const api = {
  /** 写系统剪贴板；Electron 主进程路径，不依赖 navigator.clipboard 的权限/焦点状态 */
  copyText: (text: string): boolean => {
    clipboard.writeText(text)
    return true
  },
  readText: (): string => clipboard.readText(),
  readImage: (): string | null => {
    const image = clipboard.readImage()
    return image.isEmpty() ? null : `data:image/png;base64,${image.toPNG().toString('base64')}`
  },
  copyImage: (dataUrl: string): boolean => {
    const image = nativeImage.createFromDataURL(dataUrl)
    if (image.isEmpty()) return false
    clipboard.writeImage(image)
    return true
  }
}

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = api
}
