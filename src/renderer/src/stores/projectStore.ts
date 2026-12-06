import { computed, ref } from 'vue'
import { ipcClient } from '../ipc/client'
import type {
  Project,
  ProjectTask,
  WorkItem,
  WorkItemChange,
  ProjectAsset,
  ProjectDraft,
  ProjectPatch,
  ProjectTaskDraft,
  ProjectTaskPatch,
  WorkItemDraft,
  WorkItemPatch,
  WorkItemChangeDraft,
  WorkItemChangePatch,
  ProjectAssetDraft,
  ProjectAssetPatch,
  ProjectFlagsPatch,
  ProjectView,
  ProjectMutationResult,
  ProjectOperationResult
} from '../../../shared/types/project'

/**
 * 项目与工作管理单例 store（手写单例，项目无 Pinia）。
 *
 * 页面内的所有数据都在这里，写操作成功后统一 reload 对应列表，
 * 避免各处维护局部副本造成不一致。视图（active/archived/trash）是全局切换。
 */

interface MutationOutcome {
  ok: boolean
  error?: string
}

function useProjectStoreInternal() {
  const projects = ref<Project[]>([])
  const tasks = ref<ProjectTask[]>([])
  const workItems = ref<WorkItem[]>([])
  const changes = ref<WorkItemChange[]>([])
  /** 按工作项聚合的重要变更条数，供任务列表统计提示词记录数 */
  const changeCounts = ref<Record<string, number>>({})
  const assets = ref<ProjectAsset[]>([])

  const view = ref<ProjectView>('active')
  const currentProjectId = ref<string | null>(null)
  const currentWorkItemId = ref<string | null>(null)

  const loading = ref(false)
  const error = ref<string | null>(null)
  /** 每次数据 reload 成功自增，供派生视图（如项目卡片汇总）感知刷新 */
  const dataVersion = ref(0)

  const currentProject = computed<Project | null>(
    () => projects.value.find((p) => p.id === currentProjectId.value) ?? null
  )
  const currentWorkItem = computed<WorkItem | null>(
    () => workItems.value.find((w) => w.id === currentWorkItemId.value) ?? null
  )
  const projectTasks = computed<ProjectTask[]>(() =>
    currentProjectId.value
      ? tasks.value.filter((t) => t.projectId === currentProjectId.value)
      : []
  )
  const projectWorkItems = computed<WorkItem[]>(() =>
    currentProjectId.value
      ? workItems.value.filter((w) => w.projectId === currentProjectId.value)
      : []
  )
  const publicAssets = computed<ProjectAsset[]>(() => assets.value.filter((a) => a.projectId === null))
  const projectAssets = computed<ProjectAsset[]>(() =>
    currentProjectId.value
      ? assets.value.filter((a) => a.projectId === currentProjectId.value)
      : []
  )

  // ——— 加载 ———

  async function loadProjects(): Promise<void> {
    projects.value = await ipcClient.project.getProjects(view.value)
  }

  async function loadTasks(): Promise<void> {
    tasks.value = await ipcClient.project.getTasks({ view: view.value })
  }

  async function loadWorkItems(): Promise<void> {
    workItems.value = await ipcClient.project.getWorkItems({ view: view.value })
  }

  async function loadAssets(): Promise<void> {
    assets.value = await ipcClient.project.getAssets({ view: view.value })
  }

  async function loadChanges(workItemId: string | null): Promise<void> {
    changes.value = workItemId ? await ipcClient.project.getChanges(workItemId) : []
  }

  async function loadChangeCounts(): Promise<void> {
    changeCounts.value = await ipcClient.project.getChangeCounts()
  }

  async function refresh(): Promise<void> {
    loading.value = true
    error.value = null
    try {
      await Promise.all([loadProjects(), loadTasks(), loadWorkItems(), loadAssets(), loadChangeCounts()])
      await loadChanges(currentWorkItemId.value)
      // 当前选中项若已不在列表（被归档/删除），清空选中
      if (currentProjectId.value && !currentProject.value) currentProjectId.value = null
      if (currentWorkItemId.value && !currentWorkItem.value) {
        currentWorkItemId.value = null
        changes.value = []
      }
      dataVersion.value++
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
    } finally {
      loading.value = false
    }
  }

  async function setView(next: ProjectView): Promise<void> {
    if (view.value === next) return
    view.value = next
    currentProjectId.value = null
    currentWorkItemId.value = null
    changes.value = []
    await refresh()
  }

  async function selectProject(id: string | null): Promise<void> {
    currentProjectId.value = id
    currentWorkItemId.value = null
    changes.value = []
  }

  async function selectWorkItem(id: string | null): Promise<void> {
    currentWorkItemId.value = id
    await loadChanges(id)
  }

  // ——— 写操作 ———

  function unwrap<T>(res: ProjectMutationResult<T> | ProjectOperationResult): MutationOutcome {
    return res.ok ? { ok: true } : { ok: false, error: res.error ?? '操作失败' }
  }

  async function createProject(draft: ProjectDraft): Promise<MutationOutcome> {
    const res = await ipcClient.project.createProject(draft)
    const out = unwrap(res)
    if (out.ok) await refresh()
    return out
  }

  async function updateProject(id: string, patch: ProjectPatch): Promise<MutationOutcome> {
    const res = await ipcClient.project.updateProject(id, patch)
    const out = unwrap(res)
    if (out.ok) await refresh()
    return out
  }

  async function setProjectFlags(id: string, patch: ProjectFlagsPatch): Promise<MutationOutcome> {
    const out = unwrap(await ipcClient.project.setProjectFlags(id, patch))
    if (out.ok) await refresh()
    return out
  }

  async function createTask(draft: ProjectTaskDraft): Promise<MutationOutcome> {
    const out = unwrap(await ipcClient.project.createTask(draft))
    if (out.ok) await refresh()
    return out
  }

  async function updateTask(id: string, patch: ProjectTaskPatch): Promise<MutationOutcome> {
    const out = unwrap(await ipcClient.project.updateTask(id, patch))
    if (out.ok) await refresh()
    return out
  }

  async function setTaskFlags(id: string, patch: ProjectFlagsPatch): Promise<MutationOutcome> {
    const out = unwrap(await ipcClient.project.setTaskFlags(id, patch))
    if (out.ok) await refresh()
    return out
  }

  async function createWorkItem(draft: WorkItemDraft): Promise<MutationOutcome> {
    const out = unwrap(await ipcClient.project.createWorkItem(draft))
    if (out.ok) await refresh()
    return out
  }

  async function updateWorkItem(id: string, patch: WorkItemPatch): Promise<MutationOutcome> {
    const out = unwrap(await ipcClient.project.updateWorkItem(id, patch))
    if (out.ok) await refresh()
    return out
  }

  async function setWorkItemFlags(id: string, patch: ProjectFlagsPatch): Promise<MutationOutcome> {
    const out = unwrap(await ipcClient.project.setWorkItemFlags(id, patch))
    if (out.ok) await refresh()
    return out
  }

  async function copyWorkItemPrompt(id: string): Promise<{ ok: boolean; text?: string }> {
    const res = await ipcClient.project.copyWorkItemPrompt(id)
    if (!res.ok || res.text === undefined) return { ok: false }
    try {
      await navigator.clipboard.writeText(res.text)
      return { ok: true, text: res.text }
    } catch {
      // 剪贴板 API 失败时仍回传文本，交给调用方用 textarea 兜底
      return { ok: true, text: res.text }
    }
  }

  async function createChange(
    workItemId: string,
    draft: WorkItemChangeDraft
  ): Promise<MutationOutcome> {
    const out = unwrap(await ipcClient.project.createChange(workItemId, draft))
    if (out.ok) await loadChanges(workItemId)
    return out
  }

  async function updateChange(id: string, patch: WorkItemChangePatch): Promise<MutationOutcome> {
    const out = unwrap(await ipcClient.project.updateChange(id, patch))
    if (out.ok) await loadChanges(currentWorkItemId.value)
    return out
  }

  async function deleteChange(id: string): Promise<MutationOutcome> {
    const out = unwrap(await ipcClient.project.deleteChange(id))
    if (out.ok) await loadChanges(currentWorkItemId.value)
    return out
  }

  async function createAsset(draft: ProjectAssetDraft): Promise<MutationOutcome> {
    const out = unwrap(await ipcClient.project.createAsset(draft))
    if (out.ok) await refresh()
    return out
  }

  async function updateAsset(id: string, patch: ProjectAssetPatch): Promise<MutationOutcome> {
    const out = unwrap(await ipcClient.project.updateAsset(id, patch))
    if (out.ok) await refresh()
    return out
  }

  async function deleteAsset(id: string, purge = false): Promise<MutationOutcome> {
    const out = unwrap(await ipcClient.project.deleteAsset(id, purge))
    if (out.ok) await refresh()
    return out
  }

  async function restoreAsset(id: string): Promise<MutationOutcome> {
    const out = unwrap(await ipcClient.project.restoreAsset(id))
    if (out.ok) await refresh()
    return out
  }

  return {
    projects,
    tasks,
    workItems,
    changes,
    changeCounts,
    assets,
    view,
    currentProjectId,
    currentWorkItemId,
    loading,
    error,
    dataVersion,
    currentProject,
    currentWorkItem,
    projectTasks,
    projectWorkItems,
    publicAssets,
    projectAssets,
    refresh,
    setView,
    selectProject,
    selectWorkItem,
    createProject,
    updateProject,
    setProjectFlags,
    createTask,
    updateTask,
    setTaskFlags,
    createWorkItem,
    updateWorkItem,
    setWorkItemFlags,
    copyWorkItemPrompt,
    createChange,
    updateChange,
    deleteChange,
    createAsset,
    updateAsset,
    deleteAsset,
    restoreAsset
  }
}

let instance: ReturnType<typeof useProjectStoreInternal> | null = null

export function useProjectStore(): ReturnType<typeof useProjectStoreInternal> {
  if (!instance) instance = useProjectStoreInternal()
  return instance
}
