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

/** 任务类型：固定枚举，与状态/优先级/模块正交 */
export const TASK_KINDS = ['task', 'feature', 'bug', 'improvement', 'tech'] as const
export type TaskKind = (typeof TASK_KINDS)[number]

export const TASK_KIND_LABELS: Record<TaskKind, string> = {
  task: '普通任务',
  feature: '功能',
  bug: 'Bug',
  improvement: '增强',
  tech: '技术'
}

export const TASK_KIND_ICONS: Record<TaskKind, string> = {
  task: 'i-heroicons-clipboard-document-list',
  feature: 'i-heroicons-sparkles',
  bug: 'i-heroicons-bug-ant',
  improvement: 'i-heroicons-arrow-trending-up',
  tech: 'i-heroicons-wrench-screwdriver'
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

export const ASSET_CATEGORIES = ['role', 'rule', 'format', 'context', 'other'] as const
export type AssetCategory = (typeof ASSET_CATEGORIES)[number]

/** 资料库分类：按写提示词时的用途划分 */
export const ASSET_CATEGORY_LABELS: Record<AssetCategory, string> = {
  role: '角色',
  rule: '规则',
  format: '格式',
  context: '上下文',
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
  /** 本地图标名称；null 时使用项目名称首字 / 色点 */
  icon: string | null
  status: ProjectStatus
  description: string
  sortOrder: number
  createdAt: number
  updatedAt: number
}

export interface ProjectTask extends ProjectTimeFields, ProjectFlags {
  id: string
  projectId: string | null
  /** 归属模块（可空 = 未归属；模块属于项目，未绑定项目的任务恒为空） */
  moduleId: string | null
  /** 项目内创建序号（1 起，只增不减，删除留空号） */
  seq: number
  title: string
  description: string
  /** 任务类型：普通任务 / 功能 / Bug / 增强 / 技术 */
  kind: TaskKind
  status: WorkStatus
  priority: Priority
  progress: number
  sortOrder: number
  createdAt: number
  updatedAt: number
}

/** 项目模块：任务的可选归属维度（软删除） */
export interface ProjectModule {
  id: string
  projectId: string
  name: string
  color: string | null
  sortOrder: number
  isDeleted: boolean
  deletedAt: number | null
  createdAt: number
  updatedAt: number
}

/** 一条提示词记录：直接挂在任务上（工作项层已移除） */
export interface ProjectPrompt {
  id: string
  taskId: string
  projectId: string | null
  title: string
  content: string
  type: ChangeType
  sortOrder: number
  createdAt: number
  updatedAt: number
  /** 软删除：删除后进入提示词回收站，可恢复 */
  isDeleted: boolean
  deletedAt: number | null
  /** 是否已完成；完成状态独立于正文和标题编辑 */
  isCompleted: boolean
  /** 回收站列表 JOIN 派生，仅 view='trash' 时返回 */
  taskTitle?: string
}

/** 提示词归档 / 删除 / 彻底删除（purge 仅回收站内允许） */
export interface PromptFlagsPatch {
  deleted?: boolean
  purge?: boolean
}

/** 资料库条目：一条提示词片段（不是文件引用） */
export interface ProjectAsset extends ProjectFlags {
  id: string
  /** 可空 = 公共资料库 */
  projectId: string | null
  label: string
  category: AssetCategory
  /** 正文（片段本体，@ 提及时插入这段文字） */
  content: string
  note: string
  sortOrder: number
  /** 被 @ 插入的次数，用于热度排序（后端维护） */
  useCount: number
  createdAt: number
  updatedAt: number
}

/** 连接表：本期只建表，不写入、不查询 */
export interface ProjectLink {
  id: string
  fromType: 'task' | 'prompt'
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
  icon: string | null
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
  moduleId: string | null
  title: string
  description: string
  kind: TaskKind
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

export interface ProjectModuleDraft {
  projectId: string
  name: string
  color: string | null
  sortOrder: number
}

export type ProjectModulePatch = Partial<ProjectModuleDraft>

export interface ProjectPromptDraft {
  taskId: string
  title: string
  content: string
  type: ChangeType
  sortOrder: number
}

export type ProjectPromptPatch = Partial<ProjectPromptDraft> & {
  /** 快捷勾选只更新完成状态，不修改标题、正文或分类 */
  isCompleted?: boolean
}

export interface ProjectAssetDraft {
  projectId: string | null
  label: string
  category: AssetCategory
  content: string
  note: string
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

/** 任务列表单次读取上限：默认 500，调用方可在 [1, 1000] 内覆盖 */
export const PROJECT_TASK_LIST_LIMIT = 500
export const PROJECT_TASK_LIST_MAX_LIMIT = 1000

export interface ListTasksParams {
  projectId?: string | null
  view?: ProjectView
  limit?: number
}

export interface ListModulesParams {
  projectId?: string | null
  /** 默认只返回未删除的模块 */
  includeDeleted?: boolean
}

export interface ListPromptsParams {
  taskId?: string | null
  projectId?: string | null
  /** active = 正常列表；trash = 提示词回收站（父任务已删除的不单独展示） */
  view?: 'active' | 'trash'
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
  promptCount: number
  moduleCount: number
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

  // 模块
  LIST_MODULES: 'project:list-modules',
  CREATE_MODULE: 'project:create-module',
  UPDATE_MODULE: 'project:update-module',
  DELETE_MODULE: 'project:delete-module',

  // 提示词（直接挂任务）
  LIST_PROMPTS: 'project:list-prompts',
  CREATE_PROMPT: 'project:create-prompt',
  UPDATE_PROMPT: 'project:update-prompt',
  /** 软删除（移入提示词回收站）；保留旧 channel 名以兼容既有调用 */
  DELETE_PROMPT: 'project:delete-prompt',
  SET_PROMPT_FLAGS: 'project:set-prompt-flags',
  COPY_PROMPT: 'project:copy-prompt',

  // 资料库
  GET_ASSETS: 'project:get-assets',
  /** 按引用 ID 取资料（含归档/软删除，只读展示与复制解析用） */
  GET_ASSETS_BY_IDS: 'project:get-assets-by-ids',
  CREATE_ASSET: 'project:create-asset',
  UPDATE_ASSET: 'project:update-asset',
  DELETE_ASSET: 'project:delete-asset',
  BUMP_ASSET_USE: 'project:bump-asset-use',

  // 分类 / 标记字典（project_dict，只读）
  GET_DICTS: 'project:get-dicts',

  // 任务列表提示词统计：按任务聚合的提示词条数（只读）
  GET_PROMPT_COUNTS: 'project:get-prompt-counts'
} as const
