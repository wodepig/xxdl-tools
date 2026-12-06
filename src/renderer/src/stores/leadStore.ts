import { computed, ref } from 'vue'
import { ipcClient } from '../ipc/client'
import type {
  ProjectLead,
  LeadDraft,
  LeadPatch,
  LeadView,
  LeadStatus,
  LeadStats,
  LeadMutationResult,
  LeadOperationResult,
  LeadConvertResult,
  ProjectDictItem,
  ProjectDictType
} from '../../../shared/types/lead'

/**
 * 项目线索 + 分类/标记字典单例 store（手写单例，项目无 Pinia）。
 * 写操作成功后统一 refresh()，与 projectStore / todoStore 的口径一致。
 */

function useLeadStoreInternal() {
  const items = ref<ProjectLead[]>([])
  const dicts = ref<ProjectDictItem[]>([])
  const stats = ref<LeadStats>({
    total: 0,
    byStatus: { new: 0, following: 0, converted: 0, dropped: 0 },
    converted: 0,
    conversionRate: 0
  })
  /** undefined = 不过滤项目；string = 指定项目；null = 未绑定项目的线索 */
  const projectId = ref<string | null | undefined>(undefined)
  const view = ref<LeadView>('active')
  const status = ref<LeadStatus | 'all'>('all')
  const loading = ref(false)
  const error = ref<string | null>(null)
  const dataVersion = ref(0)

  const dictsByType = computed<Record<string, ProjectDictItem[]>>(() => {
    const out: Record<string, ProjectDictItem[]> = {}
    for (const d of dicts.value) {
      ;(out[d.type] ??= []).push(d)
    }
    return out
  })

  function dictOptions(type: ProjectDictType): ProjectDictItem[] {
    return dictsByType.value[type] ?? []
  }

  const filtered = computed<ProjectLead[]>(() =>
    status.value === 'all' ? items.value : items.value.filter((l) => l.status === status.value)
  )

  async function refresh(): Promise<void> {
    loading.value = true
    error.value = null
    try {
      const params: { projectId?: string | null; view?: LeadView; status?: LeadStatus } = {
        view: view.value
      }
      if (projectId.value !== undefined) params.projectId = projectId.value
      if (status.value !== 'all') params.status = status.value
      const [list, s] = await Promise.all([ipcClient.lead.list(params), ipcClient.lead.stats(params)])
      items.value = list
      stats.value = s
      dataVersion.value++
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
    } finally {
      loading.value = false
    }
  }

  async function loadDicts(): Promise<void> {
    try {
      dicts.value = await ipcClient.project.getDicts()
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
    }
  }

  async function setProject(id: string | null | undefined): Promise<void> {
    projectId.value = id
    await refresh()
  }

  async function setView(v: LeadView): Promise<void> {
    if (view.value === v) return
    view.value = v
    await refresh()
  }

  async function setStatus(s: LeadStatus | 'all'): Promise<void> {
    if (status.value === s) return
    status.value = s
    await refresh()
  }

  async function create(draft: LeadDraft): Promise<LeadMutationResult> {
    const res = await ipcClient.lead.create(draft)
    if (res.ok) await refresh()
    return res
  }

  async function update(id: string, patch: LeadPatch): Promise<LeadMutationResult> {
    const res = await ipcClient.lead.update(id, patch)
    if (res.ok) await refresh()
    return res
  }

  async function remove(id: string): Promise<LeadOperationResult> {
    const res = await ipcClient.lead.remove(id)
    if (res.ok) await refresh()
    return res
  }

  async function restore(id: string): Promise<LeadOperationResult> {
    const res = await ipcClient.lead.restore(id)
    if (res.ok) await refresh()
    return res
  }

  async function purge(id: string): Promise<LeadOperationResult> {
    const res = await ipcClient.lead.purge(id)
    if (res.ok) await refresh()
    return res
  }

  async function convert(id: string): Promise<LeadConvertResult> {
    const res = await ipcClient.lead.convert(id)
    if (res.ok) await refresh()
    return res
  }

  return {
    items,
    dicts,
    dictsByType,
    dictOptions,
    stats,
    filtered,
    projectId,
    view,
    status,
    loading,
    error,
    dataVersion,
    refresh,
    loadDicts,
    setProject,
    setView,
    setStatus,
    create,
    update,
    remove,
    restore,
    purge,
    convert
  }
}

let instance: ReturnType<typeof useLeadStoreInternal> | null = null

export function useLeadStore(): ReturnType<typeof useLeadStoreInternal> {
  if (!instance) instance = useLeadStoreInternal()
  return instance
}
