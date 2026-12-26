import { PROJECT_IPC } from '../../../shared/types/project'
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
  ProjectOperationResult,
  ProjectSummary,
  PickProjectDirResult
} from '../../../shared/types/project'
import type { InvokeIpc } from './workbench'
import type { ProjectDictItem, ProjectDictType } from '../../../shared/types/lead'

/** 项目与工作管理 IPC 分组（全部经 invokeIpc 的 toPlain 解包） */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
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
    getTasks: (
      params: { projectId?: string; moduleId?: string; view?: ProjectView; limit?: number } = {}
    ): Promise<ProjectTask[]> =>
      invokeIpc(PROJECT_IPC.GET_TASKS, params),
    createTask: (draft: ProjectTaskDraft): Promise<ProjectMutationResult<ProjectTask>> =>
      invokeIpc(PROJECT_IPC.CREATE_TASK, { draft }),
    updateTask: (id: string, patch: ProjectTaskPatch): Promise<ProjectMutationResult<ProjectTask>> =>
      invokeIpc(PROJECT_IPC.UPDATE_TASK, { id, patch }),
    setTaskFlags: (id: string, patch: ProjectFlagsPatch): Promise<ProjectOperationResult> =>
      invokeIpc(PROJECT_IPC.SET_TASK_FLAGS, { id, patch }),

    // 模块
    listModules: (
      params: { projectId?: string; includeDeleted?: boolean } = {}
    ): Promise<ProjectModule[]> => invokeIpc(PROJECT_IPC.LIST_MODULES, params),
    createModule: (draft: ProjectModuleDraft): Promise<ProjectMutationResult<ProjectModule>> =>
      invokeIpc(PROJECT_IPC.CREATE_MODULE, { draft }),
    updateModule: (
      id: string,
      patch: ProjectModulePatch
    ): Promise<ProjectMutationResult<ProjectModule>> =>
      invokeIpc(PROJECT_IPC.UPDATE_MODULE, { id, patch }),
    deleteModule: (id: string): Promise<ProjectOperationResult> =>
      invokeIpc(PROJECT_IPC.DELETE_MODULE, { id }),

    // 提示词（直接挂任务）
    listPrompts: (
      params: { taskId?: string; projectId?: string; view?: 'active' | 'trash' } = {}
    ): Promise<ProjectPrompt[]> => invokeIpc(PROJECT_IPC.LIST_PROMPTS, params),
    createPrompt: (
      taskId: string,
      draft: ProjectPromptDraft
    ): Promise<ProjectMutationResult<ProjectPrompt>> =>
      invokeIpc(PROJECT_IPC.CREATE_PROMPT, { taskId, draft }),
    updatePrompt: (
      id: string,
      patch: ProjectPromptPatch
    ): Promise<ProjectMutationResult<ProjectPrompt>> =>
      invokeIpc(PROJECT_IPC.UPDATE_PROMPT, { id, patch }),
    deletePrompt: (id: string): Promise<ProjectOperationResult> =>
      invokeIpc(PROJECT_IPC.DELETE_PROMPT, { id }),
    /** 提示词回收站：恢复（deleted:false）/ 彻底删除（purge:true） */
    setPromptFlags: (id: string, patch: PromptFlagsPatch): Promise<ProjectOperationResult> =>
      invokeIpc(PROJECT_IPC.SET_PROMPT_FLAGS, { id, patch }),
    /** 任务列表提示词统计：{ taskId: 条数 }，只读聚合 */
    getPromptCounts: (): Promise<Record<string, number>> =>
      invokeIpc(PROJECT_IPC.GET_PROMPT_COUNTS),

    // 资料库
    getAssets: (
      params: { projectId?: string; publicOnly?: boolean; view?: ProjectView } = {}
    ): Promise<ProjectAsset[]> => invokeIpc(PROJECT_IPC.GET_ASSETS, params),
    getAssetsByIds: (ids: string[]): Promise<ProjectAsset[]> =>
      invokeIpc(PROJECT_IPC.GET_ASSETS_BY_IDS, ids),
    createAsset: (draft: ProjectAssetDraft): Promise<ProjectMutationResult<ProjectAsset>> =>
      invokeIpc(PROJECT_IPC.CREATE_ASSET, { draft }),
    updateAsset: (
      id: string,
      patch: ProjectAssetPatch
    ): Promise<ProjectMutationResult<ProjectAsset>> =>
      invokeIpc(PROJECT_IPC.UPDATE_ASSET, { id, patch }),
    deleteAsset: (id: string, purge = false): Promise<ProjectOperationResult> =>
      invokeIpc(PROJECT_IPC.DELETE_ASSET, { id, purge }),
    /** 资料被 @ 插入后累加使用次数（热度排序用） */
    bumpAssetUse: (id: string): Promise<ProjectOperationResult> =>
      invokeIpc(PROJECT_IPC.BUMP_ASSET_USE, { id }),
    restoreAsset: (id: string): Promise<ProjectOperationResult> =>
      invokeIpc(PROJECT_IPC.DELETE_ASSET, { id, restore: true }),

    // 分类 / 标记字典（project_dict，初始内置项来自 sql/001init.sql）
    getDicts: (types?: ProjectDictType[]): Promise<ProjectDictItem[]> =>
      invokeIpc(PROJECT_IPC.GET_DICTS, types ? { types } : {})
  }
}
