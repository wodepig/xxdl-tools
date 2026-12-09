/** 快捷短语批量管理 - 共享类型定义 */

/** 分组文件 / meta 文件的结构版本号 */
export const QUICK_PHRASE_SCHEMA_VERSION = 1 as const

/** 搜索范围 */
export type QuickPhraseSearchScope = 'group' | 'global'

/** 排序模式 */
export type QuickPhraseSortMode = 'manual' | 'hot' | 'updated-desc' | 'created-desc' | 'title-asc'

/** 导入冲突策略 */
export type QuickPhraseConflictStrategy = 'overwrite' | 'skip' | 'rename'

/**
 * 导入来源：单个备份文件，或整个旧版数据文件夹。
 *
 * 文件夹模式下每个 `<分组名>.json` 会与同目录的 `<分组名>.meta.json`
 * （或按 groupId 命中的 `meta.json`）配对，把使用次数一起恢复。
 */
export type QuickPhraseImportMode = 'file' | 'directory'

/** 导出范围 */
export type QuickPhraseExportScope = 'group' | 'library'

/** 导出格式（CSV 仅支持单分组） */
export type QuickPhraseExportFormat = 'json' | 'csv'

/** 失败原因，便于渲染层提示 */
export type QuickPhraseErrorCode =
  | 'NOT_INITIALIZED'
  | 'INVALID_PARAMS'
  | 'INVALID_NAME'
  | 'NAME_CONFLICT'
  | 'GROUP_NOT_FOUND'
  | 'ITEM_NOT_FOUND'
  | 'INVALID_FILE'
  | 'IO_ERROR'

/** 带载荷的成功结果 */
export type QuickPhraseResult<T extends object> =
  | ({ ok: true } & T)
  | { ok: false; error: string; code?: QuickPhraseErrorCode }

/** 无载荷的操作结果 */
export type QuickPhraseOperationResult =
  | { ok: true }
  | { ok: false; error: string; code?: QuickPhraseErrorCode }

// ——— 数据结构 ———

export interface QuickPhraseGroup {
  id: string
  name: string
  createdAt: string
  updatedAt: string
}

export interface QuickPhraseItem {
  id: string
  title: string
  content: string
  tags: string[]
  pinned: boolean
  favorite: boolean
  /** 手动排序位，间隔 1000；置顶与普通共用一套序号 */
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export interface QuickPhraseGroupFile {
  schemaVersion: 1
  group: QuickPhraseGroup
  items: QuickPhraseItem[]
}

export interface QuickPhraseItemStats {
  editCount: number
  copyCount: number
  lastEditedAt: string | null
  lastCopiedAt: string | null
  lastUsedAt: string | null
}

export interface QuickPhraseMetaFile {
  schemaVersion: 1
  groupId: string
  updatedAt: string
  statsById: Record<string, QuickPhraseItemStats>
}

/** 一个分组的 json + meta 成对数据 */
export interface QuickPhraseLoadedGroup {
  groupFile: QuickPhraseGroupFile
  metaFile: QuickPhraseMetaFile
}

/** 分组列表项（不含条目正文，避免列表接口过重） */
export interface QuickPhraseGroupSummary {
  id: string
  name: string
  fileName: string
  itemCount: number
  favoriteCount: number
  pinnedCount: number
  totalCopyCount: number
  createdAt: string
  updatedAt: string
}

// ——— 全局快捷键 ———

/**
 * 一条快捷键绑定。
 *
 * 存的是 Electron accelerator 规范串（如 `CommandOrControl+Shift+1`），
 * accelerators 全局唯一，所以数组的唯一性由 store 层在写入时校验。
 */
export interface QuickPhraseHotkeyBinding {
  accelerator: string
  groupId: string
  itemId: string
  enabled: boolean
  updatedAt: string
}

/** 渲染层展示用：补上短语标题与「是否还有效」 */
export interface QuickPhraseHotkeyView {
  accelerator: string
  /** 平台化展示串，如 Windows 的 Ctrl+Shift+1 */
  label: string
  groupId: string
  itemId: string
  groupName: string
  itemTitle: string
  /** 分组或短语已被删除则为 false（绑定仍保留，便于用户自己清理） */
  exists: boolean
  enabled: boolean
  /** 是否真的注册成功（被系统/其他程序占用时为 false） */
  registered: boolean
  updatedAt: string
}

export interface QuickPhraseHotkeyListData {
  bindings: QuickPhraseHotkeyView[]
  /** 注册失败的 accelerator 列表 */
  failed: string[]
}

export interface QuickPhraseSetHotkeyParams {
  accelerator: string
  groupId: string
  itemId: string
}

export interface QuickPhraseRemoveHotkeyParams {
  accelerator: string
}

export interface QuickPhraseToggleHotkeyParams {
  accelerator: string
  enabled: boolean
}

/** 全局快捷键触发后主进程推给渲染层的事件载荷 */
export interface QuickPhraseHotkeyFiredPayload {
  accelerator: string
  label: string
  groupId: string
  itemId: string
  title: string
  ok: boolean
  error?: string
}

// ——— 工具私有配置（存于 workbench.db 的 tool_quick_phrase_config 表）———

export interface QuickPhraseConfig {
  schemaVersion?: 1
  dataDir?: string
  initializedAt?: string
  lastSelectedGroupId?: string
  searchScope?: QuickPhraseSearchScope
  sortMode?: QuickPhraseSortMode
  favoriteOnly?: boolean
  lastImportDir?: string
  lastExportDir?: string
  hotkeys?: QuickPhraseHotkeyBinding[]
}

/** SET_CONFIG 只允许改界面偏好，dataDir 必须走 INITIALIZE */
export type QuickPhraseConfigPatch = Partial<
  Pick<
    QuickPhraseConfig,
    | 'lastSelectedGroupId'
    | 'searchScope'
    | 'sortMode'
    | 'favoriteOnly'
    | 'lastImportDir'
    | 'lastExportDir'
  >
>

/** 目录初始化状态 */
export interface QuickPhraseInitState {
  configured: boolean
  dataDir: string
  defaultDataDir: string
  exists: boolean
}

// ——— IPC 参数 ———

export interface QuickPhraseSelectDataDirParams {
  defaultPath?: string
}

export interface QuickPhraseInitializeParams {
  dataDir: string
}

export interface QuickPhraseCreateGroupParams {
  name: string
}

export interface QuickPhraseRenameGroupParams {
  groupId: string
  name: string
}

export interface QuickPhraseDeleteGroupParams {
  groupId: string
}

export interface QuickPhraseLoadGroupParams {
  groupId: string
}

/** 短语可编辑字段 */
export interface QuickPhraseDraft {
  title: string
  content: string
  tags: string[]
  pinned: boolean
  favorite: boolean
}

export type QuickPhrasePatch = Partial<QuickPhraseDraft>

/** 单分组的一次变更，一次 IPC 只做一种 */
export type QuickPhraseMutation =
  | { type: 'create'; draft: QuickPhraseDraft }
  | { type: 'update'; itemId: string; patch: QuickPhrasePatch }
  | { type: 'delete'; itemIds: string[] }
  | { type: 'reorder'; orderedIds: string[] }
  | { type: 'set-flags'; itemIds: string[]; pinned?: boolean; favorite?: boolean }

export interface QuickPhraseSaveGroupParams {
  groupId: string
  mutation: QuickPhraseMutation
}

export interface QuickPhraseMoveItemsParams {
  sourceGroupId: string
  targetGroupId: string
  itemIds: string[]
}

/** 单次统计增量 */
export interface QuickPhraseStatsDelta {
  groupId: string
  itemId: string
  copyDelta?: number
  editDelta?: number
  lastCopiedAt?: string
  lastEditedAt?: string
}

export interface QuickPhraseReportStatsParams {
  deltas: QuickPhraseStatsDelta[]
}

export interface QuickPhraseGlobalSearchParams {
  query: string
  favoriteOnly?: boolean
  limit?: number
}

export interface QuickPhraseSearchResult {
  /** groupId:itemId，用作列表 key */
  key: string
  groupId: string
  groupName: string
  item: QuickPhraseItem
  stats: QuickPhraseItemStats
  matchedFields: ('title' | 'content' | 'tags')[]
}

export interface QuickPhraseGlobalSearchData {
  query: string
  total: number
  truncated: boolean
  results: QuickPhraseSearchResult[]
}

// ——— 导入导出 ———

export interface QuickPhraseBackupGroup {
  groupFile: QuickPhraseGroupFile
  metaFile: QuickPhraseMetaFile
}

/** v1 旧信封（仅用于兼容读取；2026-12-09 起导出不再使用该形状） */
export interface QuickPhraseBackupFile {
  format: 'xxdl-tools.quick-phrase'
  schemaVersion: 1
  scope: QuickPhraseExportScope
  exportedAt: string
  groups: QuickPhraseBackupGroup[]
}

// ——— v2 扁平备份（一行一条短语，统计并列；与三张表的列一一对应）———

/** 分组行：对应 tool_quick_phrase_groups 的列 */
export interface QuickPhraseFlatGroup {
  id: string
  name: string
  createdAt: string
  updatedAt: string
}

/** 短语行：对应 tool_quick_phrase_items + _item_stats 的列 */
export interface QuickPhraseFlatItem extends QuickPhraseItem {
  /** 所属分组 id（替代旧信封的嵌套结构） */
  groupId: string
  editCount: number
  copyCount: number
  lastEditedAt: string | null
  lastCopiedAt: string | null
  lastUsedAt: string | null
}

/** 当前导出格式：groups[] + items[]，不再有 groupFile / metaFile 嵌套 */
export interface QuickPhraseFlatBackup {
  format: 'xxdl-tools.quick-phrase'
  schemaVersion: 2
  scope: QuickPhraseExportScope
  exportedAt: string
  groups: QuickPhraseFlatGroup[]
  items: QuickPhraseFlatItem[]
}

export interface QuickPhraseImportPreviewGroup {
  sourceGroupId: string
  name: string
  itemCount: number
  conflict: boolean
  /** 目录导入时该分组来自哪个文件；文件导入时为空串 */
  sourceFile: string
  /** 可恢复使用统计的条目数（copyCount / editCount > 0） */
  statsCount: number
}

export interface QuickPhraseImportPreview {
  token: string
  sourceName: string
  sourceKind: QuickPhraseImportMode
  /** 参与解析的分组文件数（整库信封按 1 个文件计） */
  fileCount: number
  /** 全部可恢复统计的条目数 */
  statsItemCount: number
  groups: QuickPhraseImportPreviewGroup[]
  warnings: string[]
}

/** 预导入：mode 缺省为 'file'，兼容旧调用 */
export interface QuickPhrasePreviewImportParams {
  mode?: QuickPhraseImportMode
  defaultPath?: string
}

export interface QuickPhraseImportParams {
  token: string
  strategy: QuickPhraseConflictStrategy
}

export interface QuickPhraseImportResultData {
  importedGroups: number
  importedItems: number
  overwrittenGroups: number
  skippedGroups: number
  renamedGroups: number
  /** 本次真正写入的使用统计条目数 */
  restoredStatsItems: number
  warnings: string[]
}

export interface QuickPhraseExportParams {
  scope: QuickPhraseExportScope
  format: QuickPhraseExportFormat
  groupId?: string
}

export interface QuickPhraseExportResultData {
  canceled: boolean
  filePath?: string
  groupCount?: number
  itemCount?: number
}

// ——— IPC 通道常量 ———

export const QUICK_PHRASE_IPC = {
  GET_INIT_STATE: 'quick-phrase:get-init-state',
  SELECT_DATA_DIR: 'quick-phrase:select-data-dir',
  INITIALIZE: 'quick-phrase:initialize',

  LIST_GROUPS: 'quick-phrase:list-groups',
  CREATE_GROUP: 'quick-phrase:create-group',
  RENAME_GROUP: 'quick-phrase:rename-group',
  DELETE_GROUP: 'quick-phrase:delete-group',
  LOAD_GROUP: 'quick-phrase:load-group',
  SAVE_GROUP: 'quick-phrase:save-group',
  MOVE_ITEMS: 'quick-phrase:move-items',

  REPORT_STATS: 'quick-phrase:report-stats',
  GLOBAL_SEARCH: 'quick-phrase:global-search',

  PREVIEW_IMPORT: 'quick-phrase:preview-import',
  IMPORT: 'quick-phrase:import',
  EXPORT: 'quick-phrase:export',

  OPEN_FOLDER: 'quick-phrase:open-folder',
  CLEAR_LIBRARY: 'quick-phrase:clear-library',

  GET_CONFIG: 'quick-phrase:get-config',
  SET_CONFIG: 'quick-phrase:set-config',

  LIST_HOTKEYS: 'quick-phrase:list-hotkeys',
  SET_HOTKEY: 'quick-phrase:set-hotkey',
  REMOVE_HOTKEY: 'quick-phrase:remove-hotkey',
  TOGGLE_HOTKEY: 'quick-phrase:toggle-hotkey',
  /** 主进程 → 渲染层：全局快捷键被触发 */
  HOTKEY_FIRED: 'quick-phrase:hotkey-fired'
} as const
