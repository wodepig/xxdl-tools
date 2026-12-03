import { ref } from 'vue'
import { ipcClient } from '../ipc/client'
import type { DashboardStats } from '../../../shared/types/workbench'

/** Dashboard 数据区：一次 getDashboard() 拿全量统计，不循环调用 getDirHistory */
export function useDashboard() {
  const stats = ref<DashboardStats | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)

  async function refresh(): Promise<void> {
    loading.value = true
    error.value = null
    try {
      stats.value = await ipcClient.workbench.getDashboard()
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
    } finally {
      loading.value = false
    }
  }

  void refresh()
  return { stats, loading, error, refresh }
}
