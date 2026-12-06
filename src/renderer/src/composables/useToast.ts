import { ref } from 'vue'

export type ToastType = 'success' | 'error' | 'info'
export interface ToastItem {
  id: number
  type: ToastType
  message: string
}
/** 消息中心的持久记录（比即时 toast 多一个时间戳） */
export interface MessageRecord extends ToastItem {
  at: number
}

/** 模块级单例：宿主在 AppLayout.vue 挂一次 AppToast.vue / MessagePanel.vue 即可 */
const toasts = ref<ToastItem[]>([])
/** 消息面板历史，最新在前，最多保留 50 条 */
const history = ref<MessageRecord[]>([])
/** 消息面板开关（顶栏「消息」图标切换） */
const panelOpen = ref(false)
const MAX_HISTORY = 50
let seq = 0

export function useToast() {
  function dismiss(id: number): void {
    const i = toasts.value.findIndex((t) => t.id === id)
    if (i >= 0) toasts.value.splice(i, 1)
  }

  function notify(message: string, type: ToastType = 'success', duration = 2600): void {
    const id = ++seq
    toasts.value.push({ id, type, message })
    history.value.unshift({ id, type, message, at: Date.now() })
    if (history.value.length > MAX_HISTORY) history.value.length = MAX_HISTORY
    window.setTimeout(() => dismiss(id), duration)
  }

  function togglePanel(): void {
    panelOpen.value = !panelOpen.value
  }
  function closePanel(): void {
    panelOpen.value = false
  }
  function clearHistory(): void {
    history.value = []
  }

  return {
    toasts,
    history,
    panelOpen,
    notify,
    dismiss,
    togglePanel,
    /** 顶栏「消息」图标用的语义别名 */
    toggleMessages: togglePanel,
    closePanel,
    clearHistory
  }
}
