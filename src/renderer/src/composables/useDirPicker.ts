import { ref } from 'vue'

/**
 * 目录选择的渲染层统一入口。
 * 各工具的 select-dir IPC 由调用方传入（主进程侧对应 main/utils/pick-directory.ts），
 * 这里只收敛 picking / error 状态与异常兜底，避免每个页面各写一份 try/finally。
 */
export function useDirPicker() {
  const picking = ref(false)
  const error = ref<string | null>(null)

  async function pick(select: () => Promise<string | null>): Promise<string | null> {
    picking.value = true
    error.value = null
    try {
      return await select()
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
      return null
    } finally {
      picking.value = false
    }
  }

  return { picking, error, pick }
}
