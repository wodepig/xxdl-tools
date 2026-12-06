import { PROJECT_IPC } from '../../../shared/types/project'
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
  ProjectOperationResult,
  ProjectSummary,
  PickProjectDirResult
} from '../../../shared/types/project'
import type { InvokeIpc } from './workbench'
import type { ProjectDictItem, ProjectDictType } from '../../../shared/types/lead'

/** 项目与工作管理 IPC 分组（全部经 invokeIpc 的 toPlain 解包） */
export function createProjectApi(invokeIpc: InvokeIpc) {
  return {
    // 项目
    getProjects: (view?: ProjectView): Promise<Project[]> =>
      invokeIpc(PROJECT_IPC.GET_PROJECTS, view ? { view } : {}),
    getProject: (id: string): Promise<Project | null> =>
      invokeIpc(PROJECT_IPC.GET_PROJECT, { id }),
    createProject: (draft: ProjectDraft): Promise<ProjectMutationResult<Project>> =>
      invokeIpc(PROJECT_IPC.CREATE_PROJECT, { draft }),
    updateProject: (id: string, patch: ProjectPatch): Promise<ProjectMutationResult<Project>> =>
      invokeIpc(PROJECT_IPC.UPDATE_PROJECT, { id, patch }),
    setProjectFlags: (id: string, patch: ProjectFlagsPatch): Promise<ProjectOperationResult> =>
      invokeIpc(PROJECT_IPC.SET_PROJECT_FLAGS, { id, patch }),
    pickProjectDir: (defaultPath?: string): Promise<PickProjectDirResult> =>
      invokeIpc(PROJECT_IPC.PICK_PROJECT_DIR, defaultPath ? { defaultPath } : {}),
    getProjectSummary: (id: string): Promise<ProjectSummary> =>
      invokeIpc(PROJECT_IPC.GET_PROJECT_SUMMARY, { id }),

    // 任务
    getTasks: (params: { projectId?: string; view?: ProjectView } = {}): Promise<ProjectTask[]> =>
      invokeIpc(PROJECT_IPC.GET_TASKS, params),
    createTask: (draft: ProjectTaskDraft): Promise<ProjectMutationResult<ProjectTask>> =>
      invokeIpc(PROJECT_IPC.CREATE_TASK, { draft }),
    updateTask: (id: string, patch: ProjectTaskPatch): Promise<ProjectMutationResult<ProjectTask>> =>
      invokeIpc(PROJECT_IPC.UPDATE_TASK, { id, patch }),
    setTaskFlags: (id: string, patch: ProjectFlagsPatch): Promise<ProjectOperationResult> =>
      invokeIpc(PROJECT_IPC.SET_TASK_FLAGS, { id, patch }),

    // 工作项
    getWorkItems: (
      params: { projectId?: string; taskId?: string; view?: ProjectView } = {}
    ): Promise<WorkItem[]> => invokeIpc(PROJECT_IPC.GET_WORK_ITEMS, params),
    getWorkItem: (id: string): Promise<WorkItem | null> =>
      invokeIpc(PROJECT_IPC.GET_WORK_ITEM, { id }),
    createWorkItem: (draft: WorkItemDraft): Promise<ProjectMutationResult<WorkItem>> =>
      invokeIpc(PROJECT_IPC.CREATE_WORK_ITEM, { draft }),
    updateWorkItem: (id: string, patch: WorkItemPatch): Promise<ProjectMutationResult<WorkItem>> =>
      invokeIpc(PROJECT_IPC.UPDATE_WORK_ITEM, { id, patch }),
    setWorkItemFlags: (id: string, patch: ProjectFlagsPatch): Promise<ProjectOperationResult> =>
      invokeIpc(PROJECT_IPC.SET_WORK_ITEM_FLAGS, { id, patch }),
    copyWorkItemPrompt: (id: string): Promise<{ ok: boolean; text?: string; error?: string }> =>
      invokeIpc(PROJECT_IPC.COPY_WORK_ITEM_PROMPT, { id }),

    // 重要变更
    getChanges: (workItemId: string): Promise<WorkItemChange[]> =>
      invokeIpc(PROJECT_IPC.GET_CHANGES, { workItemId }),
    /** 任务列表提示词统计：{ workItemId: 变更条数 }，只读聚合 */
    getChangeCounts: (): Promise<Record<string, number>> =>
      invokeIpc(PROJECT_IPC.GET_CHANGE_COUNTS),
    createChange: (
      workItemId: string,
      draft: WorkItemChangeDraft
    ): Promise<ProjectMutationResult<WorkItemChange>> =>
      invokeIpc(PROJECT_IPC.CREATE_CHANGE, { workItemId, draft }),
    updateChange: (
      id: string,
      patch: WorkItemChangePatch
    ): Promise<ProjectMutationResult<WorkItemChange>> =>
      invokeIpc(PROJECT_IPC.UPDATE_CHANGE, { id, patch }),
    deleteChange: (id: string): Promise<ProjectOperationResult> =>
      invokeIpc(PROJECT_IPC.DELETE_CHANGE, { id }),

    // 资料库
    getAssets: (
      params: { projectId?: string; publicOnly?: boolean; view?: ProjectView } = {}
    ): Promise<ProjectAsset[]> => invokeIpc(PROJECT_IPC.GET_ASSETS, params),
    createAsset: (draft: ProjectAssetDraft): Promise<ProjectMutationResult<ProjectAsset>> =>
      invokeIpc(PROJECT_IPC.CREATE_ASSET, { draft }),
    updateAsset: (
      id: string,
      patch: ProjectAssetPatch
    ): Promise<ProjectMutationResult<ProjectAsset>> =>
      invokeIpc(PROJECT_IPC.UPDATE_ASSET, { id, patch }),
    deleteAsset: (id: string, purge = false): Promise<ProjectOperationResult> =>
      invokeIpc(PROJECT_IPC.DELETE_ASSET, { id, purge }),
    restoreAsset: (id: string): Promise<ProjectOperationResult> =>
      invokeIpc(PROJECT_IPC.DELETE_ASSET, { id, restore: true }),

    // 分类 / 标记字典（project_dict，由 seedGlobal 幂等生成）
    getDicts: (types?: ProjectDictType[]): Promise<ProjectDictItem[]> =>
      invokeIpc(PROJECT_IPC.GET_DICTS, types ? { types } : {})
  }
}

export type ProjectApi = ReturnType<typeof createProjectApi>
