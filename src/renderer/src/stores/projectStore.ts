import { computed, ref } from 'vue'
import { ipcClient } from '../ipc/client'
import { collectPromptAssetRefIds } from '../../../shared/promptAssetRefs'
import type {
  Project,
  ProjectTask,
  ProjectModule,
  ProjectPrompt,
  ProjectAsset,
  ProjectDraft,
  ProjectPatch,
  ProjectTaskDraft,
  ProjectTaskPatch,
  ProjectModuleDraft,
  ProjectModulePatch,
  ProjectPromptDraft,
  ProjectPromptPatch,
  ProjectAssetDraft,
  ProjectAssetPatch,
  ProjectFlagsPatch,
  PromptFlagsPatch,
  ProjectView,
  ProjectMutationResult,
  ProjectOperationResult
} from '../../../shared/types/project'

/**
 * 项目与工作管理单例 store（手写单例，项目无 Pinia）。
 *
 * 数据模型（2026-12-08 扁平化后）：项目 → 任务 → 提示词；任务可选归属「模块」。
 * 页面内所有数据都在这里，写操作成功后统一 reload 对应列表，
 * 避免各处维护局部副本造成不一致。视图（active/archived/trash）是全局切换。
 */

interface MutationOutcome {
  ok: boolean
  error?: string
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function useProjectStoreInternal() {
  const projects = ref<Project[]>([])
  /** 已固定项目的最新基础信息（可包含归档/回收站项目，不影响当前列表 view） */
  const pinnedProjects = ref<Project[]>([])
  let pinnedRequestVersion = 0
  const tasks = ref<ProjectTask[]>([])
  /** 全部未删除模块（按 projectId 过滤交给使用方，切换项目不必重新请求） */
  const modules = ref<ProjectModule[]>([])
  /** 当前任务下的提示词（TaskWorkbench 用） */
  const prompts = ref<ProjectPrompt[]>([])
  /** 按任务聚合的提示词条数，供任务列表 / 看板统计 */
  const promptCounts = ref<Record<string, number>>({})
  /** 项目级提示词（项目详情 / 看板 / 动态用，按需加载） */
  const projectPrompts = ref<ProjectPrompt[]>([])
  /** 提示词回收站（全局，仅 trash 视图加载） */
  const trashedPrompts = ref<ProjectPrompt[]>([])
  const assets = ref<ProjectAsset[]>([])
  /** 提示词里引用到、但不在当前活动资料列表中的归档/软删除资料 */
  const referencedAssets = ref<Record<string, ProjectAsset>>({})

  const view = ref<ProjectView>('active')
  const currentProjectId = ref<string | null>(null)
  /** 当前任务 id：提示词按它加载 */
  const currentTaskId = ref<string | null>(null)

  const loading = ref(false)
  const error = ref<string | null>(null)
  /** 每次数据 reload 成功自增，供派生视图（如项目卡片汇总）感知刷新 */
  const dataVersion = ref(0)

  const currentProject = computed<Project | null>(
    () => projects.value.find((p) => p.id === currentProjectId.value) ?? null
  )
  const projectTasks = computed<ProjectTask[]>(() =>
    currentProjectId.value ? tasks.value.filter((t) => t.projectId === currentProjectId.value) : []
  )
  const projectModules = computed<ProjectModule[]>(() =>
    currentProjectId.value
      ? modules.value.filter((m) => m.projectId === currentProjectId.value)
      : []
  )
  const publicAssets = computed<ProjectAsset[]>(() =>
    assets.value.filter((a) => a.projectId === null)
  )
  const projectAssets = computed<ProjectAsset[]>(() =>
    currentProjectId.value ? assets.value.filter((a) => a.projectId === currentProjectId.value) : []
  )
  /** 当前活动资料优先；其余通过只读批量解析补齐，供渲染与复制同步查阅 */
  const assetLookup = computed<ReadonlyMap<string, ProjectAsset>>(() => {
    const map = new Map<string, ProjectAsset>()
    for (const asset of Object.values(referencedAssets.value)) map.set(asset.id, asset)
    for (const asset of assets.value) map.set(asset.id, asset)
    return map
  })
  /** 模块名解析（任务卡片 / 列表展示用） */
  const moduleOf = computed(
    () =>
      (id: string | null): ProjectModule | null =>
        id ? (modules.value.find((m) => m.id === id) ?? null) : null
  )

  // ——— 加载 ———

  async function loadProjects(): Promise<void> {
    projects.value = await ipcClient.project.getProjects(view.value)
  }

  async function loadTasks(): Promise<void> {
    tasks.value = await ipcClient.project.getTasks({ view: view.value })
  }

  async function loadModules(): Promise<void> {
    modules.value = await ipcClient.project.listModules({})
  }

  async function loadAssets(): Promise<void> {
    assets.value = await ipcClient.project.getAssets({ view: view.value })
  }

  const pendingReferencedIds = new Set<string>()
  async function hydrateAssetRefs(texts: string[]): Promise<void> {
    const activeIds = new Set(assets.value.map((asset) => asset.id))
    const ids = [...new Set(texts.flatMap((text) => collectPromptAssetRefIds(text)))].filter(
      (id) => !activeIds.has(id) && !pendingReferencedIds.has(id)
    )
    if (ids.length === 0) return
    for (const id of ids) pendingReferencedIds.add(id)
    try {
      const resolved = await ipcClient.project.getAssetsByIds(ids)
      const next = { ...referencedAssets.value }
      for (const id of ids) delete next[id]
      for (const asset of resolved) next[asset.id] = asset
      referencedAssets.value = next
    } catch (error) {
      console.error('[projectStore] Failed to resolve referenced assets:', error)
    } finally {
      for (const id of ids) pendingReferencedIds.delete(id)
    }
  }

  async function loadPrompts(taskId: string | null): Promise<void> {
    prompts.value = taskId ? await ipcClient.project.listPrompts({ taskId }) : []
    await hydrateAssetRefs(prompts.value.map((prompt) => prompt.content))
  }

  async function loadProjectPrompts(projectId: string | null): Promise<void> {
    projectPrompts.value = projectId ? await ipcClient.project.listPrompts({ projectId }) : []
    await hydrateAssetRefs(projectPrompts.value.map((prompt) => prompt.content))
  }

  async function loadPromptCounts(): Promise<void> {
    promptCounts.value = await ipcClient.project.getPromptCounts()
  }

  /** 提示词回收站：全局列表，父任务已删除的提示词不单独展示 */
  async function loadTrashedPrompts(): Promise<void> {
    trashedPrompts.value = await ipcClient.project.listPrompts({ view: 'trash' })
    await hydrateAssetRefs(trashedPrompts.value.map((prompt) => prompt.content))
  }

  async function refresh(): Promise<void> {
    loading.value = true
    error.value = null
    try {
      await Promise.all([
        loadProjects(),
        loadTasks(),
        loadModules(),
        loadAssets(),
        loadPromptCounts()
      ])
      await loadPrompts(currentTaskId.value)
      if (view.value === 'trash') await loadTrashedPrompts()
      else trashedPrompts.value = []
      // 当前选中项若已不在列表（被归档/删除），清空选中
      if (currentProjectId.value && !currentProject.value) currentProjectId.value = null
      if (currentTaskId.value && !tasks.value.some((t) => t.id === currentTaskId.value)) {
        currentTaskId.value = null
        prompts.value = []
      }
      dataVersion.value++
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
    } finally {
      loading.value = false
    }
  }

  /** 按固定顺序读取项目摘要；用于左侧栏跨 active/archived/trash 视图持续显示。 */
  async function refreshPinned(ids: string[]): Promise<void> {
    const version = ++pinnedRequestVersion
    if (!ids.length) {
      pinnedProjects.value = []
      return
    }
    try {
      const rows = await Promise.all(ids.map((id) => ipcClient.project.getProject(id)))
      if (version !== pinnedRequestVersion) return
      const byId = new Map(rows.filter((p): p is Project => !!p).map((p) => [p.id, p]))
      pinnedProjects.value = ids.map((id) => byId.get(id)).filter((p): p is Project => !!p)
    } catch {
      // 保留上一次已知摘要；缺失条目仍可在侧栏取消固定。
    }
  }

  async function setView(next: ProjectView): Promise<void> {
    if (view.value === next) return
    view.value = next
    currentProjectId.value = null
    currentTaskId.value = null
    prompts.value = []
    await refresh()
  }

  async function selectProject(id: string | null): Promise<void> {
    currentProjectId.value = id
    currentTaskId.value = null
    prompts.value = []
  }

  /** 进入某个任务的提示词界面 */
  async function selectTask(id: string | null): Promise<void> {
    currentTaskId.value = id
    await loadPrompts(id)
  }

  // ——— 写操作 ———

  function unwrap<T>(res: ProjectMutationResult<T> | ProjectOperationResult): MutationOutcome {
    return res.ok ? { ok: true } : { ok: false, error: res.error ?? '操作失败' }
  }

  async function createProject(draft: ProjectDraft): Promise<MutationOutcome> {
    const out = unwrap(await ipcClient.project.createProject(draft))
    if (out.ok) await refresh()
    return out
  }

  async function updateProject(id: string, patch: ProjectPatch): Promise<MutationOutcome> {
    const out = unwrap(await ipcClient.project.updateProject(id, patch))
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

  async function createModule(draft: ProjectModuleDraft): Promise<MutationOutcome> {
    const out = unwrap(await ipcClient.project.createModule(draft))
    if (out.ok) await loadModules()
    return out
  }

  async function updateModule(id: string, patch: ProjectModulePatch): Promise<MutationOutcome> {
    const out = unwrap(await ipcClient.project.updateModule(id, patch))
    if (out.ok) await loadModules()
    return out
  }

  async function deleteModule(id: string): Promise<MutationOutcome> {
    const out = unwrap(await ipcClient.project.deleteModule(id))
    if (out.ok) {
      await loadModules()
      await loadTasks()
    }
    return out
  }

  async function createPrompt(taskId: string, draft: ProjectPromptDraft): Promise<MutationOutcome> {
    const out = unwrap(await ipcClient.project.createPrompt(taskId, draft))
    if (out.ok) {
      await loadPrompts(taskId)
      await loadPromptCounts()
    }
    return out
  }

  async function updatePrompt(id: string, patch: ProjectPromptPatch): Promise<MutationOutcome> {
    const out = unwrap(await ipcClient.project.updatePrompt(id, patch))
    if (out.ok) await loadPrompts(currentTaskId.value)
    return out
  }

  async function deletePrompt(id: string): Promise<MutationOutcome> {
    const out = unwrap(await ipcClient.project.deletePrompt(id))
    if (out.ok) {
      await loadPrompts(currentTaskId.value)
      await loadPromptCounts()
    }
    return out
  }

  /** 恢复 / 彻底删除提示词；成功后同步当前任务列表、计数与回收站 */
  async function setPromptFlags(id: string, patch: PromptFlagsPatch): Promise<MutationOutcome> {
    const out = unwrap(await ipcClient.project.setPromptFlags(id, patch))
    if (out.ok) {
      await loadPrompts(currentTaskId.value)
      await loadPromptCounts()
      await loadTrashedPrompts()
    }
    return out
  }

  /** 资料被 @ 插入后累加热度；失败不影响编辑，只刷新资料列表 */
  async function bumpAssetUse(id: string): Promise<void> {
    const res = await ipcClient.project.bumpAssetUse(id)
    if (res.ok) await loadAssets()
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
    pinnedProjects,
    tasks,
    modules,
    prompts,
    promptCounts,
    projectPrompts,
    trashedPrompts,
    assets,
    assetLookup,
    view,
    currentProjectId,
    currentTaskId,
    loading,
    error,
    dataVersion,
    currentProject,
    projectTasks,
    projectModules,
    publicAssets,
    projectAssets,
    moduleOf,
    loadProjectPrompts,
    refresh,
    refreshPinned,
    setView,
    selectProject,
    selectTask,
    createProject,
    updateProject,
    setProjectFlags,
    createTask,
    updateTask,
    setTaskFlags,
    createModule,
    updateModule,
    deleteModule,
    createPrompt,
    updatePrompt,
    deletePrompt,
    setPromptFlags,
    createAsset,
    bumpAssetUse,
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
