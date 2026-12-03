import { onBeforeUnmount } from 'vue'
import { ipcClient } from '../ipc/client'
import type { ApplyProgress } from '../../../shared/types/output'

/**
 * 主进程进度推送的统一监听：收窄 payload + 卸载自动退订。
 * ipcClient.on 返回的就是取消函数，这里显式包一层避免各页面重复手写。
 */
export function useProgressListener(
  channel: string,
  onProgress: (payload: ApplyProgress) => void
): void {
  const stop = ipcClient.on(channel, (...args: unknown[]) => {
    const last = args[args.length - 1]
    if (last && typeof last === 'object' && 'total' in (last as object)) {
      onProgress(last as ApplyProgress)
    }
  })
  onBeforeUnmount(() => {
    if (typeof stop === 'function') stop()
  })
}
