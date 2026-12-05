import { ref } from 'vue'
import { ipcClient } from '../ipc/client'
import type { DashboardOverview } from '../../../shared/types/dashboard'

/**
 * 看板数据：一次 dashboard:get-overview 拿全部派生统计。
 * 首页每次挂载都会刷新，工具开关 / 项目写操作后用 refresh() 手动同步。
 */
export function useDashboardOverview() {
  const overview = ref<DashboardOverview | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)

  async function refresh(): Promise<void> {
    loading.value = true
    error.value = null
    try {
      const data = await ipcClient.dashboard.getOverview()
      if (!data) {
        error.value = '主进程聚合看板数据失败，请查看日志'
        return
      }
      overview.value = data
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
    } finally {
      loading.value = false
    }
  }

  void refresh()
  return { overview, loading, error, refresh }
}
