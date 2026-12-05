import type { AppSettings } from '../../../shared/types/settings'
import { WORKBENCH_IPC } from '../../../shared/types/workbench'
import { sendIpc } from './transport'
import type { InvokeIpc } from './workbench'

type IpcRenderer = typeof window.electron.ipcRenderer

/**
 * 系统级 IPC 分组：窗口控制、应用设置、数据目录、工具数据存储、通用调用与监听器、自动更新。
 * 这些都是应用/系统级能力，不归属任何单个工具，故从 client.ts 抽出独立成组。
 * 所有 invoke 走 invokeIpc 的 toPlain 解包；send / on 同样经 transport 或直接监听。
 */
export function createSystemApi(invokeIpc: InvokeIpc) {
  const ipc: IpcRenderer = window.electron.ipcRenderer

  return {
    // ——— 窗口 ———
    minimize: (): void => {
      sendIpc('system:window-minimize')
    },
    maximize: (): void => {
      sendIpc('system:window-maximize')
    },
    close: (): void => {
      sendIpc('system:window-close')
    },

    // ——— 应用设置 ———
    getSettings: (): Promise<AppSettings> => invokeIpc('settings:get'),
    setSettings: (settings: Partial<AppSettings>): Promise<void> =>
      invokeIpc('settings:set', settings),

    // ——— 数据目录 ———
    getDataDir: (): Promise<string> => invokeIpc('storage:get-data-dir'),
    isDataDirConfigured: (): Promise<boolean> => invokeIpc('storage:is-data-configured'),
    chooseDataDir: (): Promise<string | null> => invokeIpc('storage:choose-data-dir'),

    // ——— 工具数据存储 ———
    getToolData: <T = Record<string, unknown>>(toolId: string): Promise<T> =>
      invokeIpc('data:get', toolId),
    setToolData: <T = Record<string, unknown>>(
      toolId: string,
      data: T
    ): Promise<void> => invokeIpc('data:set', toolId, data),
    deleteToolData: (toolId: string): Promise<void> =>
      invokeIpc('data:delete', toolId),

    // 清空所有工具数据（主进程单事务完成，参数保留仅为兼容旧调用点）
    clearAllToolData: (_toolIds?: string[]): Promise<{ ok: boolean }> =>
      invokeIpc(WORKBENCH_IPC.CLEAR_ALL_TOOL_DATA),

    // ——— 通用 IPC 调用（供高级使用）———
    invoke: <T = unknown>(channel: string, ...args: unknown[]): Promise<T> =>
      invokeIpc(channel, ...args),
    send: (channel: string, ...args: unknown[]): void => {
      sendIpc(channel, ...args)
    },
    /** 注册监听，返回取消函数（调用方需在卸载时清理，避免重复注册） */
    on: (channel: string, callback: (...args: unknown[]) => void): (() => void) => {
      return ipc.on(channel, callback)
    },

    // ——— 自动更新 ———
    checkForUpdates: (): Promise<void> => invokeIpc('update:check'),
    downloadUpdate: (): Promise<{ ok: boolean; message?: string } | undefined> =>
      invokeIpc('update:download'),
    quitAndInstall: (): Promise<void> => invokeIpc('update:quit-and-install'),

    onUpdateChecking: (callback: () => void): void => {
      ipc.on('update:checking', callback)
    },
    onUpdateAvailable: (callback: (info: { version: string }) => void): void => {
      ipc.on('update:available', (_event, info) => callback(info))
    },
    onUpdateNotAvailable: (callback: () => void): void => {
      ipc.on('update:not-available', callback)
    },
    onUpdateError: (callback: (info: { message: string }) => void): void => {
      ipc.on('update:error', (_event, info) => callback(info))
    },
    onUpdateDownloadProgress: (callback: (progress: { percent: number }) => void): void => {
      ipc.on('update:download-progress', (_event, progress) => callback(progress))
    },
    onUpdateDownloaded: (callback: (info: { version: string }) => void): void => {
      ipc.on('update:downloaded', (_event, info) => callback(info))
    }
  }
}
