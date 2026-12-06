/**
 * 项目线索（project_lead）与项目字典（project_dict）共享契约。
 *
 * 设计要点：
 *  - 线索是项目级的「潜在需求 / 机会 / 灵感」，评估后可真实转为任务。
 *  - project_lead 只进 GLOBAL_DDL 幂等建表；不升 SCHEMA_VERSION、不写 migrate。
 *  - 分类 / 标记（线索来源、状态、优先级、项目标签、资料库分类与标签）
 *    落 project_dict 字典表，由 seedGlobal() 幂等生成；customized=1 的用户项不覆盖。
 *  - 固定枚举仍以本文件 TS 常量为真源，字典表提供 UI 可读的展示文案与顺序。
 */

// ——— 线索枚举（分类 / 标记真源） ———

export const LEAD_SOURCES = ['social', 'feedback', 'idea', 'competitor', 'ref'] as const
export type LeadSource = (typeof LEAD_SOURCES)[number]

export const LEAD_SOURCE_LABELS: Record<LeadSource, string> = {
  social: '社媒',
  feedback: '反馈',
  idea: '灵感',
  competitor: '竞品',
  ref: '参考'
}

export const LEAD_STATUSES = ['new', 'following', 'converted', 'dropped'] as const
export type LeadStatus = (typeof LEAD_STATUSES)[number]

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  new: '新线索',
  following: '跟进中',
  converted: '已转化',
  dropped: '已搁置'
}

export const LEAD_PRIORITIES = ['high', 'mid', 'low'] as const
export type LeadPriority = (typeof LEAD_PRIORITIES)[number]

export const LEAD_PRIORITY_LABELS: Record<LeadPriority, string> = {
  high: '高',
  mid: '中',
  low: '低'
}

/** 转为任务时，线索优先级映射到 project_task.priority（0 无 / 1 低 / 2 中 / 3 高） */
export const LEAD_PRIORITY_TO_TASK: Record<LeadPriority, 0 | 1 | 2 | 3> = {
  high: 3,
  mid: 2,
  low: 1
}

// ——— 项目字典（分类 / 标记） ———

export const PROJECT_DICT_TYPES = [
  'lead_source',
  'lead_status',
  'lead_priority',
  'project_tag',
  'asset_category',
  'asset_tag'
] as const
export type ProjectDictType = (typeof PROJECT_DICT_TYPES)[number]

export interface ProjectDictItem {
  type: ProjectDictType
  code: string
  label: string
  icon: string | null
  sortOrder: number
  builtin: boolean
  customized: boolean
  createdAt: number
  updatedAt: number
}

export interface ProjectDictSeed {
  type: ProjectDictType
  code: string
  label: string
  icon?: string | null
  sortOrder: number
}

/**
 * 内置分类 / 标记字典。全部 INSERT OR IGNORE：
 * 已存在的 (type, code) 直接跳过，用户自建或改过的行不会被覆盖。
 */
export const PROJECT_DICT_SEED: ProjectDictSeed[] = [
  // 线索来源（分类）
  { type: 'lead_source', code: 'social', label: '社媒', icon: 'i-heroicons-chat-bubble-left-right', sortOrder: 100 },
  { type: 'lead_source', code: 'feedback', label: '反馈', icon: 'i-heroicons-chat-bubble-bottom-center-text', sortOrder: 200 },
  { type: 'lead_source', code: 'idea', label: '灵感', icon: 'i-heroicons-light-bulb', sortOrder: 300 },
  { type: 'lead_source', code: 'competitor', label: '竞品', icon: 'i-heroicons-presentation-chart-bar', sortOrder: 400 },
  { type: 'lead_source', code: 'ref', label: '参考', icon: 'i-heroicons-book-open', sortOrder: 500 },

  // 线索状态（标记）
  { type: 'lead_status', code: 'new', label: '新线索', icon: 'i-heroicons-sparkles', sortOrder: 100 },
  { type: 'lead_status', code: 'following', label: '跟进中', icon: 'i-heroicons-arrow-path', sortOrder: 200 },
  { type: 'lead_status', code: 'converted', label: '已转化', icon: 'i-heroicons-check-badge', sortOrder: 300 },
  { type: 'lead_status', code: 'dropped', label: '已搁置', icon: 'i-heroicons-archive-box', sortOrder: 400 },

  // 线索优先级（标记）
  { type: 'lead_priority', code: 'high', label: '高', icon: 'i-heroicons-arrow-up', sortOrder: 100 },
  { type: 'lead_priority', code: 'mid', label: '中', icon: 'i-heroicons-minus', sortOrder: 200 },
  { type: 'lead_priority', code: 'low', label: '低', icon: 'i-heroicons-arrow-down', sortOrder: 300 },

  // 项目标签（标记，供详情页头部 tags 选择）
  { type: 'project_tag', code: '工作台', label: '工作台', icon: 'i-heroicons-squares-2x2', sortOrder: 100 },
  { type: 'project_tag', code: '前端', label: '前端', icon: 'i-heroicons-code-bracket', sortOrder: 200 },
  { type: 'project_tag', code: '后端', label: '后端', icon: 'i-heroicons-server', sortOrder: 300 },
  { type: 'project_tag', code: '自用', label: '自用', icon: 'i-heroicons-user', sortOrder: 400 },
  { type: 'project_tag', code: '工具', label: '工具', icon: 'i-heroicons-wrench-screwdriver', sortOrder: 500 },
  { type: 'project_tag', code: '设计', label: '设计', icon: 'i-heroicons-paint-brush', sortOrder: 600 },
  { type: 'project_tag', code: '文档', label: '文档', icon: 'i-heroicons-document-text', sortOrder: 700 },
  { type: 'project_tag', code: '实验', label: '实验', icon: 'i-heroicons-beaker', sortOrder: 800 },

  // 资料库分类（分类）
  { type: 'asset_category', code: 'business', label: '业务逻辑', icon: 'i-heroicons-briefcase', sortOrder: 100 },
  { type: 'asset_category', code: 'field', label: '字段', icon: 'i-heroicons-list-bullet', sortOrder: 200 },
  { type: 'asset_category', code: 'api', label: '接口', icon: 'i-heroicons-arrows-right-left', sortOrder: 300 },
  { type: 'asset_category', code: 'config', label: '配置', icon: 'i-heroicons-cog-6-tooth', sortOrder: 400 },
  { type: 'asset_category', code: 'other', label: '其他', icon: 'i-heroicons-ellipsis-horizontal-circle', sortOrder: 500 },

  // 资料库标签（标记）
  { type: 'asset_tag', code: '设计', label: '设计', icon: 'i-heroicons-paint-brush', sortOrder: 100 },
  { type: 'asset_tag', code: '参考', label: '参考', icon: 'i-heroicons-book-open', sortOrder: 200 },
  { type: 'asset_tag', code: '链接', label: '链接', icon: 'i-heroicons-link', sortOrder: 300 },
  { type: 'asset_tag', code: '截图', label: '截图', icon: 'i-heroicons-photo', sortOrder: 400 },
  { type: 'asset_tag', code: '规范', label: '规范', icon: 'i-heroicons-clipboard-document-check', sortOrder: 500 },
  { type: 'asset_tag', code: '接口', label: '接口', icon: 'i-heroicons-arrows-right-left', sortOrder: 600 }
]

// ——— 领域对象 ———

export interface ProjectLead {
  id: string
  projectId: string | null
  title: string
  note: string
  source: LeadSource
  status: LeadStatus
  priority: LeadPriority
  /** 转为任务后记录任务 id，避免重复转化 */
  convertedTaskId: string | null
  convertedAt: number | null
  sortOrder: number
  isDeleted: boolean
  deletedAt: number | null
  createdAt: number
  updatedAt: number
}

export interface LeadDraft {
  projectId: string | null
  title: string
  note: string
  source: LeadSource
  status: LeadStatus
  priority: LeadPriority
  sortOrder: number
}

export type LeadPatch = Partial<LeadDraft>

export interface LeadStats {
  total: number
  byStatus: Record<LeadStatus, number>
  converted: number
  conversionRate: number
}

export const LEAD_VIEWS = ['active', 'trash'] as const
export type LeadView = (typeof LEAD_VIEWS)[number]

// ——— 写入结果 ———

export interface LeadMutationResult {
  ok: boolean
  item?: ProjectLead
  error?: string
}

export interface LeadOperationResult {
  ok: boolean
  error?: string
}

export interface LeadConvertResult {
  ok: boolean
  lead?: ProjectLead
  taskId?: string
  error?: string
}

// ——— IPC 通道 ———

export const LEAD_IPC = {
  LIST: 'lead:list',
  CREATE: 'lead:create',
  UPDATE: 'lead:update',
  DELETE: 'lead:delete',
  RESTORE: 'lead:restore',
  PURGE: 'lead:purge',
  CONVERT: 'lead:convert',
  STATS: 'lead:stats'
} as const
