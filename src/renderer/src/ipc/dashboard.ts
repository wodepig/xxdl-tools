import { DASHBOARD_IPC } from '../../../shared/types/dashboard'
import type { DashboardOverview } from '../../../shared/types/dashboard'

/** 由 transport.ts 提供，保持所有 IPC 入参统一 toPlain 解包的语义 */
export type InvokeIpc = <T = unknown>(channel: string, ...args: unknown[]) => Promise<T>

/** 工作台看板：单方法只读分组，主进程聚合失败返回 null */
export function createDashboardApi(invokeIpc: InvokeIpc) {
  return {
    getOverview: (): Promise<DashboardOverview | null> =>
      invokeIpc(DASHBOARD_IPC.GET_OVERVIEW)
  }
}
