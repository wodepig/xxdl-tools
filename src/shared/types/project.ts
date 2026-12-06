/**
 * 项目与工作管理 —— 主进程 / 渲染层共用契约。
 *
 * 命名空间：数据库表 `project_*`（已由 schema.ts 的 reserved_namespaces 预留）。
 * 领域对象用 camelCase，数据库行用 snake_case，转换集中在
 * main/db/repositories/project.ts，渲染层只见 camelCase。
 *
 * 设计要点：
 *  - 任务 / 工作项的 projectId 可空，为空即「不属于项目的普通任务」；
 *    本期 UI 只处理项目内逻辑，表结构仍保留可空语义。
 *  - 主提示词 prompt 是手写的长文本，唯一真源，不拆模板 / 不自动组装。
 *  - 软删除走 isArchived / isDeleted 标记，级联通过查询上级状态判断。
 *  - 固定枚举一律走本文件的 TS 常量，不入库（project_dict 本期只建表）。
 */

// ——— 枚举与展示文案 ———

export const PROJECT_KINDS = ['default', 'local'] as const
export type ProjectKind = (typeof PROJECT_KINDS)[number]

export const PROJECT_KIND_LABELS: Record<ProjectKind, string> = {
  default: '默认项目',
  local: '本地路径项目'
}

export const PROJECT_STATUSES = ['planning', 'active', 'completed', 'paused'] as const
export type ProjectStatus = (typeof PROJECT_STATUSES)[number]

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  planning: '规划中',
  active: '进行中',
  completed: '已完成',
  paused: '已暂停'
}

/** 任务 / 工作项共用状态 */
export const WORK_STATUSES = ['pending', 'in_progress', 'completed', 'cancelled'] as const
export type WorkStatus = (typeof WORK_STATUSES)[number]

export const WORK_STATUS_LABELS: Record<WorkStatus, string> = {
  pending: '待开始',
  in_progress: '进行中',
  completed: '已完成',
  cancelled: '已取消'
}

export const PRIORITIES = [0, 1, 2, 3] as const
export type Priority = (typeof PRIORITIES)[number]

export const PRIORITY_LABELS: Record<Priority, string> = {
  0: '无',
  1: '低',
  2: '中',
  3: '高'
}

export const CHANGE_TYPES = [
  'bug_fix',
  'requirement',
  'optimization',
  'tech_adjust',
  'other'
] as const
export type ChangeType = (typeof CHANGE_TYPES)[number]

export const CHANGE_TYPE_LABELS: Record<ChangeType, string> = {
  bug_fix: 'Bug 修复',
  requirement: '需求补充',
  optimization: '功能优化',
  tech_adjust: '技术调整',
  other: '其他'
}

export const ASSET_CATEGORIES = ['business', 'field', 'api', 'config', 'other'] as const
export type AssetCategory = (typeof ASSET_CATEGORIES)[number]

export const ASSET_CATEGORY_LABELS: Record<AssetCategory, string> = {
  business: '业务逻辑',
  field: '字段',
  api: '接口',
  config: '配置',
  other: '其他'
}

/** 列表视图：日常 / 归档 / 回收站 */
export const PROJECT_VIEWS = ['active', 'archived', 'trash'] as const
export type ProjectView = (typeof PROJECT_VIEWS)[number]

// ——— 领域对象 ———

/** 一组可空的时间字段（毫秒 Unix 时间戳） */
export interface ProjectTimeFields {
  startAt: number | null
  endAt: number | null
  actualStartAt: number | null
  actualEndAt: number | null
}

export interface ProjectFlags {
  isArchived: boolean
  archivedAt: number | null
  isDeleted: boolean
  deletedAt: number | null
}

export interface Project extends ProjectTimeFields, ProjectFlags {
  id: string
  name: string
  kind: ProjectKind
  rootPath: string | null
  category: string
  tags: string[]
  color: string | null
  status: ProjectStatus
  description: string
  sortOrder: number
  createdAt: number
  updatedAt: number
}

export interface ProjectTask extends ProjectTimeFields, ProjectFlags {
  id: string
  projectId: string | null
  title: string
  description: string
  status: WorkStatus
  priority: Priority
  progress: number
  sortOrder: number
  createdAt: number
  updatedAt: number
}

export interface WorkItem extends ProjectTimeFields, ProjectFlags {
  id: string
  projectId: string | null
  taskId: string | null
  title: string
  description: string
  /** 主提示词：手写的长文本，唯一真源 */
  prompt: string
  status: WorkStatus
  priority: Priority
  progress: number
  sortOrder: number
  createdAt: number
  updatedAt: number
}

export interface WorkItemChange {
  id: string
  workItemId: string
  title: string
  content: string
  type: ChangeType
  sortOrder: number
  createdAt: number
  updatedAt: number
}

export interface ProjectAsset extends ProjectFlags {
  id: string
  /** 可空 = 公共资料库 */
  projectId: string | null
  label: string
  category: AssetCategory
  refPath: string
  refLineStart: number | null
  refLineEnd: number | null
  note: string
  tags: string[]
  sortOrder: number
  createdAt: number
  updatedAt: number
}

/** 连接表：本期只建表，不写入、不查询 */
export interface ProjectLink {
  id: string
  fromType: 'work_item' | 'change'
  fromId: string
  toType: 'asset' | 'phrase'
  toId: string
  toGroupId: string | null
  createdAt: number
}

// ——— 写入载荷 ———

export interface ProjectDraft {
  name: string
  kind: ProjectKind
  rootPath: string | null
  category: string
  tags: string[]
  color: string | null
  status: ProjectStatus
  description: string
  startAt: number | null
  endAt: number | null
  actualStartAt: number | null
  actualEndAt: number | null
  sortOrder: number
}

export type ProjectPatch = Partial<ProjectDraft>

export interface ProjectTaskDraft {
  projectId: string | null
  title: string
  description: string
  status: WorkStatus
  priority: Priority
  progress: number
  startAt: number | null
  endAt: number | null
  actualStartAt: number | null
  actualEndAt: number | null
  sortOrder: number
}

export type ProjectTaskPatch = Partial<ProjectTaskDraft>

export interface WorkItemDraft {
  projectId: string | null
  taskId: string | null
  title: string
  description: string
  prompt: string
  status: WorkStatus
  priority: Priority
  progress: number
  startAt: number | null
  endAt: number | null
  actualStartAt: number | null
  actualEndAt: number | null
  sortOrder: number
}

export type WorkItemPatch = Partial<WorkItemDraft>

export interface WorkItemChangeDraft {
  title: string
  content: string
  type: ChangeType
  sortOrder: number
}

export type WorkItemChangePatch = Partial<WorkItemChangeDraft>

export interface ProjectAssetDraft {
  projectId: string | null
  label: string
  category: AssetCategory
  refPath: string
  refLineStart: number | null
  refLineEnd: number | null
  note: string
  tags: string[]
  sortOrder: number
}

export type ProjectAssetPatch = Partial<ProjectAssetDraft>

/** 归档 / 恢复 / 移入回收站 / 还原 / 彻底删除 */
export interface ProjectFlagsPatch {
  archived?: boolean
  deleted?: boolean
  /** true = 物理删除（仅回收站内允许），忽略 archived / deleted */
  purge?: boolean
}

// ——— 查询与结果 ———

export interface ListProjectsParams {
  view?: ProjectView
}

export interface ListTasksParams {
  projectId?: string | null
  view?: ProjectView
}

export interface ListWorkItemsParams {
  projectId?: string | null
  taskId?: string | null
  view?: ProjectView
}

export interface ListAssetsParams {
  projectId?: string | null
  /** true = 只看公共资料库（projectId IS NULL） */
  publicOnly?: boolean
  view?: ProjectView
}

export interface ProjectMutationResult<T> {
  ok: boolean
  item?: T
  error?: string
}

export interface ProjectOperationResult {
  ok: boolean
  error?: string
}

export interface ProjectSummary {
  taskCount: number
  workItemCount: number
  completedCount: number
}

export interface PickProjectDirResult {
  canceled: boolean
  path?: string
}

// ——— IPC 通道 ———

export const PROJECT_IPC = {
  // 项目
  GET_PROJECTS: 'project:get-projects',
  GET_PROJECT: 'project:get-project',
  CREATE_PROJECT: 'project:create-project',
  UPDATE_PROJECT: 'project:update-project',
  SET_PROJECT_FLAGS: 'project:set-project-flags',
  PICK_PROJECT_DIR: 'project:pick-project-dir',
  GET_PROJECT_SUMMARY: 'project:get-project-summary',

  // 任务
  GET_TASKS: 'project:get-tasks',
  CREATE_TASK: 'project:create-task',
  UPDATE_TASK: 'project:update-task',
  SET_TASK_FLAGS: 'project:set-task-flags',

  // 工作项
  GET_WORK_ITEMS: 'project:get-work-items',
  GET_WORK_ITEM: 'project:get-work-item',
  CREATE_WORK_ITEM: 'project:create-work-item',
  UPDATE_WORK_ITEM: 'project:update-work-item',
  SET_WORK_ITEM_FLAGS: 'project:set-work-item-flags',
  COPY_WORK_ITEM_PROMPT: 'project:copy-work-item-prompt',

  // 重要变更
  GET_CHANGES: 'project:get-changes',
  CREATE_CHANGE: 'project:create-change',
  UPDATE_CHANGE: 'project:update-change',
  DELETE_CHANGE: 'project:delete-change',

  // 资料库
  GET_ASSETS: 'project:get-assets',
  CREATE_ASSET: 'project:create-asset',
  UPDATE_ASSET: 'project:update-asset',
  DELETE_ASSET: 'project:delete-asset',

  // 分类 / 标记字典（project_dict，只读）
  GET_DICTS: 'project:get-dicts',

  // 任务列表提示词统计：按工作项聚合的重要变更条数（只读）
  GET_CHANGE_COUNTS: 'project:get-change-counts'
} as const
