import { ipcMain } from 'electron'
import { DASHBOARD_IPC } from '../../shared/types/dashboard'
import type { DashboardOverview } from '../../shared/types/dashboard'
import { getDashboardOverview } from '../db/repositories/dashboard'
import { merror } from '../utils/logger'

/**
 * 工作台看板：只有一个只读 channel，无入参、无写操作。
 * 聚合失败时返回 null，由渲染层显示错误态，不吞掉异常也不抛出到渲染进程。
 */
export function registerDashboardHandlers(): void {
  ipcMain.handle(DASHBOARD_IPC.GET_OVERVIEW, (): DashboardOverview | null => {
    try {
      return getDashboardOverview()
    } catch (e) {
      merror('dashboard', '聚合看板数据失败:', e)
      return null
    }
  })
}
