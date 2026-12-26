import { onBeforeUnmount, ref, type Ref } from 'vue'

/** 文本工具的快捷复制/粘贴：优先使用 preload 的系统剪贴板桥，统一反馈状态。 */
export interface QuickClipboard {
  copiedKey: Ref<string | null>
  notice: Ref<string>
  copyText: (text: string, key: string, label?: string) => Promise<boolean>
  pasteText: (key?: string) => Promise<string | null>
  copyImage: (dataUrl: string, key: string) => Promise<boolean>
  pasteImage: () => Promise<string | null>
  flash: (message: string) => void
}

export function useQuickClipboard(): QuickClipboard {
  const copiedKey = ref<string | null>(null)
  const notice = ref('')
  let copiedTimer: ReturnType<typeof setTimeout> | null = null
  let noticeTimer: ReturnType<typeof setTimeout> | null = null

  function flash(message: string): void {
    notice.value = message
    if (noticeTimer) clearTimeout(noticeTimer)
    noticeTimer = setTimeout(() => (notice.value = ''), 2200)
  }
  function markCopied(key: string, label: string): void {
    copiedKey.value = key
    if (copiedTimer) clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => (copiedKey.value = null), 1400)
    flash(`已复制${label}`)
  }

  async function copyText(text: string, key: string, label = ''): Promise<boolean> {
    if (!text) return false
    try {
      const ok = window.api?.copyText ? window.api.copyText(text) : false
      if (!ok) return false
      markCopied(key, label)
      return true
    } catch {
      flash('复制失败，请检查剪贴板')
      return false
    }
  }
  async function pasteText(key = 'paste'): Promise<string | null> {
    try {
      const text = window.api?.readText ? window.api.readText() : await navigator.clipboard.readText()
      if (typeof text !== 'string' || !text) {
        flash('剪贴板中没有文本')
        return null
      }
      copiedKey.value = key
      if (copiedTimer) clearTimeout(copiedTimer)
      copiedTimer = setTimeout(() => (copiedKey.value = null), 1000)
      flash('已从剪贴板粘贴')
      return text
    } catch {
      flash('粘贴失败，请检查剪贴板')
      return null
    }
  }
  async function copyImage(dataUrl: string, key: string): Promise<boolean> {
    try {
      const ok = window.api?.copyImage ? window.api.copyImage(dataUrl) : false
      if (!ok) {
        flash('当前图片无法写入剪贴板')
        return false
      }
      markCopied(key, '图片')
      return true
    } catch {
      flash('复制图片失败')
      return false
    }
  }
  async function pasteImage(): Promise<string | null> {
    try {
      const dataUrl = window.api?.readImage ? window.api.readImage() : null
      if (!dataUrl) {
        flash('剪贴板中没有可用的图片')
        return null
      }
      return dataUrl
    } catch {
      flash('粘贴图片失败')
      return null
    }
  }

  onBeforeUnmount(() => {
    if (copiedTimer) clearTimeout(copiedTimer)
    if (noticeTimer) clearTimeout(noticeTimer)
  })

  return { copiedKey, notice, copyText, pasteText, copyImage, pasteImage, flash }
}
