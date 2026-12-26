import { ElectronAPI } from '@electron-toolkit/preload'

declare global {
  interface Window {
    electron: ElectronAPI
    api: {
      copyText: (text: string) => boolean
      readText: () => string
      readImage: () => string | null
      copyImage: (dataUrl: string) => boolean
    }
  }
}
