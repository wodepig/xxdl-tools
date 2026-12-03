import { ref } from 'vue'

export type ToastType = 'success' | 'error' | 'info'
export interface ToastItem {
  id: number
  type: ToastType
  message: string
}

/** 模块级单例：宿主在 AppLayout.vue 挂一次 AppToast.vue 即可 */
const toasts = ref<ToastItem[]>([])
let seq = 0

export function useToast() {
  function dismiss(id: number): void {
    const i = toasts.value.findIndex((t) => t.id === id)
    if (i >= 0) toasts.value.splice(i, 1)
  }

  function notify(message: string, type: ToastType = 'success', duration = 2600): void {
    const id = ++seq
    toasts.value.push({ id, type, message })
    window.setTimeout(() => dismiss(id), duration)
  }

  return { toasts, notify, dismiss }
}
