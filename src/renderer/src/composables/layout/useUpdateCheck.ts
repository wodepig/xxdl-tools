import { ref } from 'vue'
import { ipcClient } from '../../ipc/client'
import { useToast } from '../useToast'

/**
 * 手动检查更新：复用主进程 update:check 与既有 UpdateDialog。
 *
 * 自动检查在启动 5s 后由主进程触发；这里只负责“用户点版本号”的一次性反馈：
 *  - 无更新 → toast「当前已是最新版本」
 *  - 出错   → toast「检查更新失败」
 *  - 有更新 → 不额外 toast，交给全局 UpdateDialog 弹窗
 *
 * checking 用模块级单例，避免侧栏/设置页连点重复发起。
 */
const checking = ref(false)
let cleanups: (() => void)[] = []
let timeout: ReturnType<typeof setTimeout> | null = null

function cleanup(): void {
  for (const off of cleanups) off()
  cleanups = []
  if (timeout) {
    clearTimeout(timeout)
    timeout = null
  }
}

export function useUpdateCheck(): { checking: typeof checking; check: () => void } {
  const { notify } = useToast()

  function finish(message?: string, type: 'success' | 'error' | 'info' = 'info'): void {
    if (!checking.value) return
    cleanup()
    checking.value = false
    if (message) notify(message, type)
  }

  function check(): void {
    if (checking.value) return
    checking.value = true
    notify('正在检查更新…', 'info')

    cleanups.push(
      ipcClient.on('update:not-available', () => finish('当前已是最新版本', 'info'))
    )
    cleanups.push(
      ipcClient.on('update:error', (...args: unknown[]) => {
        const info = args[0] as { message?: string } | undefined
        finish(info?.message ? `检查更新失败：${info.message}` : '检查更新失败', 'error')
      })
    )
    // 有更新时不抢 UpdateDialog 的展示，只结束本次手动检查状态
    cleanups.push(ipcClient.on('update:available', () => finish()))

    timeout = setTimeout(() => finish('检查更新超时，请稍后重试', 'error'), 30_000)
    void ipcClient.checkForUpdates().catch(() => finish('检查更新失败', 'error'))
  }

  return { checking, check }
}
