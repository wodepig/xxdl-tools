import { BrowserWindow } from 'electron'

/** 取消令牌 */
export class CancelToken {
  private cancelled = false

  cancel(): void {
    this.cancelled = true
  }

  get isCancelled(): boolean {
    return this.cancelled
  }
}

/** 模块级当前取消令牌（同一时刻只允许一个批量任务） */
let currentToken: CancelToken | null = null

export function newCancelToken(): CancelToken {
  currentToken = new CancelToken()
  return currentToken
}

export function cancelCurrent(): void {
  currentToken?.cancel()
}

export function clearCancelToken(): void {
  currentToken = null
}

/** 向渲染进程推送事件 */
export function sendToRenderer(channel: string, data?: unknown): void {
  const win = BrowserWindow.getAllWindows()[0]
  if (win && !win.isDestroyed()) {
    win.webContents.send(channel, data)
  }
}

/** 让出事件循环，避免长时间独占主线程 */
export function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve))
}
