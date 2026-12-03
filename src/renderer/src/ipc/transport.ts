import { toPlain } from '../utils/plain'

const ipc = window.electron.ipcRenderer

/**
 * IPC 统一出口：所有入参先过 toPlain 解包 Vue 响应式 Proxy。
 * 不解包会抛 "An object could not be cloned"（结构化克隆不支持 Proxy）。
 *
 * 注：client.ts 仍保留自己的 ipc 引用给 onProgress / 自动更新等监听器用，
 * 两处各拿一次 window.electron.ipcRenderer，互不影响。
 */
export function invokeIpc<T = unknown>(channel: string, ...args: unknown[]): Promise<T> {
  return ipc.invoke(channel, ...args.map((a) => toPlain(a))) as Promise<T>
}

export function sendIpc(channel: string, ...args: unknown[]): void {
  ipc.send(channel, ...args.map((a) => toPlain(a)))
}
