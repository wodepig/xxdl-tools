import { LEAD_IPC } from '../../../shared/types/lead'
import type {
  ProjectLead,
  LeadDraft,
  LeadPatch,
  LeadStats,
  LeadView,
  LeadStatus,
  LeadMutationResult,
  LeadOperationResult,
  LeadConvertResult
} from '../../../shared/types/lead'
import type { InvokeIpc } from './workbench'

export interface LeadListParams {
  projectId?: string | null
  view?: LeadView
  status?: LeadStatus
}

/** 项目线索 IPC 分组（全部经 invokeIpc 的 toPlain 解包） */
export function createLeadApi(invokeIpc: InvokeIpc) {
  return {
    list: (params: LeadListParams = {}): Promise<ProjectLead[]> =>
      invokeIpc(LEAD_IPC.LIST, params),
    create: (draft: LeadDraft): Promise<LeadMutationResult> =>
      invokeIpc(LEAD_IPC.CREATE, { draft }),
    update: (id: string, patch: LeadPatch): Promise<LeadMutationResult> =>
      invokeIpc(LEAD_IPC.UPDATE, { id, patch }),
    remove: (id: string): Promise<LeadOperationResult> =>
      invokeIpc(LEAD_IPC.DELETE, { id }),
    restore: (id: string): Promise<LeadOperationResult> =>
      invokeIpc(LEAD_IPC.RESTORE, { id }),
    purge: (id: string): Promise<LeadOperationResult> =>
      invokeIpc(LEAD_IPC.PURGE, { id }),
    convert: (id: string): Promise<LeadConvertResult> =>
      invokeIpc(LEAD_IPC.CONVERT, { id }),
    stats: (params: LeadListParams = {}): Promise<LeadStats> =>
      invokeIpc(LEAD_IPC.STATS, params)
  }
}

export type LeadApi = ReturnType<typeof createLeadApi>
