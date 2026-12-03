/**
 * 分析云工具（fenxi-tools）共享类型与 IPC channel 常量
 *
 * 业务流程（界面上是 5 步向导，可自由点选，不强制顺序）：
 *   1. 工作目录    —— 选定工具工作目录（默认 {数据根目录}/fenxi_tools）
 *   2. 数据库      —— 配置 .env（DB_*）+ 准备 mysql2 驱动 + 测试连接
 *   3. 导入清单    —— 解析清单 JSON，按中文名建素材目录并写 req.json
 *   4. 编辑 req    —— 逐个编辑素材目录里的 req.json
 *   5. 汇总输出    —— 查库拿 task_id、占位符替换、输出到 result/ 并写对照表
 *
 * 约定与项目其它工具一致：
 *   - 返回 { ok: true, ... } | { ok: false, error }
 *   - 结构化的业务结果类型放在这里，主进程与渲染层共用
 */

// ─────────────────────────── IPC ───────────────────────────

export const FENXI_IPC = {
  /** 读取整体状态（工作目录 / env / 驱动 / 素材数） */
  GET_STATE: 'fenxi-tools:get-state',
  /** 弹出目录选择框（通用，给工作目录与驱动目录复用） */
  PICK_DIR: 'fenxi-tools:pick-dir',
  /** 设置工作目录 */
  SET_WORK_DIR: 'fenxi-tools:set-work-dir',
  /** 在文件管理器中打开目录（子路径可选） */
  OPEN_DIR: 'fenxi-tools:open-dir',
  /** 记录当前所在步骤（仅用于界面回显） */
  SET_STEP: 'fenxi-tools:set-step',

  /** 读取 .env */
  GET_ENV: 'fenxi-tools:get-env',
  /** 保存 .env */
  SAVE_ENV: 'fenxi-tools:save-env',

  /** 查询驱动状态 */
  DRIVER_STATUS: 'fenxi-tools:driver-status',
  /** 下载驱动（可指定 registry / 版本 / 存放目录） */
  DRIVER_DOWNLOAD: 'fenxi-tools:driver-download',
  /** 指定已有的驱动目录 */
  DRIVER_SET_DIR: 'fenxi-tools:driver-set-dir',
  /** 下载进度事件（主进程 -> 渲染层） */
  DRIVER_PROGRESS: 'fenxi-tools:driver-progress',

  /** 测试数据库连接 */
  TEST_CONNECTION: 'fenxi-tools:test-connection',

  /** 选择清单文件 */
  PICK_LIST_FILE: 'fenxi-tools:pick-list-file',
  /** 解析清单（文件或粘贴的文本） */
  PARSE_LIST: 'fenxi-tools:parse-list',
  /** 按清单创建素材目录与 req.json */
  CREATE_MATERIALS: 'fenxi-tools:create-materials',

  /** 列出素材目录（含 req.json） */
  LIST_MATERIALS: 'fenxi-tools:list-materials',
  /** 读取某个 req.json 原文 */
  READ_REQ: 'fenxi-tools:read-req',
  /** 保存 req.json（会做 JSON 校验） */
  SAVE_REQ: 'fenxi-tools:save-req',
  /** 把素材目录从列表里移除（只改清单，不动磁盘上的目录与 req.json） */
  REMOVE_FROM_LIST: 'fenxi-tools:remove-from-list',

  /** 保存汇总输出配置（result 目录里的汇总文件名） */
  SAVE_OUTPUT_CONFIG: 'fenxi-tools:save-output-config',

  /** 汇总预览：扫描 + 查库，返回每个目录的命中情况（多条时给出候选，可带手动覆盖项） */
  SUMMARY_PREVIEW: 'fenxi-tools:summary-preview',
  /** 执行汇总：按覆盖项与点选结果输出 result/ 与对照表 */
  SUMMARY_RUN: 'fenxi-tools:summary-run',

  /** 列出可清理的目录（result/ + 素材目录） */
  LIST_CLEAN_TARGETS: 'fenxi-tools:list-clean-targets',
  /** 清理目录：删除 result/ 与选中的素材目录 */
  CLEAN_DIRS: 'fenxi-tools:clean-dirs'
} as const

// ─────────────────────────── 配置 ───────────────────────────

/** 工具私有配置（存于 workbench.db 的 tool_fenxi_tools_config 表） */
export interface FenxiConfig {
  /** 工具工作目录，默认 {数据根目录}/fenxi_tools */
  workDir: string
  /** mysql2 所在的 node_modules 目录（默认 {工作目录}/_driver/node_modules） */
  driverDir: string
  /** npm registry，默认国内镜像 */
  registry: string
  /** mysql2 版本，'latest' 或具体版本号 */
  mysqlVersion: string
  /** result/ 里的汇总文件名（对照表），默认 fenxi_tools.json */
  mapFileName: string
  /** 第三步最近一次导入并成功处理的目录名（步骤 4 可只加载这些） */
  lastDirs: string[]
  /** 界面当前步骤（0-4），仅用于回显 */
  lastStep: number
}

/** mysql2 驱动的来源 */
export type FenxiDriverSource =
  /** 未就绪 */
  | 'none'
  /** 工具工作目录下自动下载的 */
  | 'downloaded'
  /** 用户手动指定的目录 */
  | 'custom'
  /** 项目自带（随安装包打包） */
  | 'bundled'

export interface FenxiDriverStatus {
  ready: boolean
  source: FenxiDriverSource
  /** 驱动所在 node_modules 目录 */
  dir: string
  /** mysql2 版本号，读不到为 '' */
  version: string
  /** mysql2 包目录绝对路径，未就绪为 '' */
  path: string
  /** 就绪判定过程中的说明 / 错误 */
  message: string
}

/** 工具整体状态 */
export interface FenxiState {
  /** 未配置时的默认工作目录 */
  defaultWorkDir: string
  config: FenxiConfig
  workDirExists: boolean
  /** 工作目录下的素材目录数 */
  materialCount: number
  /** result/ 是否已存在及其文件数 */
  resultCount: number
  driver: FenxiDriverStatus
}

// ─────────────────────────── .env ───────────────────────────

/** 数据库连接配置（.env 的五项 + 可选 socketPath 不用） */
export interface FenxiDbConfig {
  host: string
  port: string
  user: string
  password: string
  database: string
}

export interface FenxiEnvInfo {
  /** .env 绝对路径 */
  path: string
  exists: boolean
  /** 解析出的值（缺失项为空串） */
  values: FenxiDbConfig
  /** .env 里出现的、但工具不认识的键（原样保留，不展示） */
  extraKeys: string[]
}

export interface FenxiConnectionResult {
  ok: boolean
  /** 连接目标描述（不含密码） */
  target: string
  /** 数据库服务器版本 */
  serverVersion: string
  /** 当前库下 seentao_course_task 的可访问性 */
  tableOk: boolean
  message: string
}

// ─────────────────────────── 驱动下载 ───────────────────────────

export interface FenxiDriverDownloadParams {
  /** registry 基址，默认取配置 */
  registry?: string
  /** mysql2 版本，默认取配置（'latest' 或具体版本） */
  version?: string
  /** 下载到的 node_modules 目录，默认取配置 */
  dir?: string
}

/** 下载进度（通过 FENXI_IPC.DRIVER_PROGRESS 推送） */
export interface FenxiDriverProgress {
  /** 阶段 */
  phase: 'resolve' | 'download' | 'extract' | 'done' | 'error'
  /** 已完成的包数 */
  done: number
  /** 包总数（解析阶段可能变化） */
  total: number
  /** 当前包名 */
  current: string
  message: string
}

// ─────────────────────────── 步骤 3：导入清单 ───────────────────────────

/** 清单解析后的一条（key = 指标 id，value = 中文名 / 目录名） */
export type FenxiEntryStatus =
  /** 待新建 */
  | 'new'
  /** 目录与 req.json 已存在 */
  | 'exists'
  /** 条目本身不合法 */
  | 'invalid'
  /** 中文名或 id 与前面的条目重复 */
  | 'duplicate'
  /** 命中保留目录名 */
  | 'reserved'

export interface FenxiListEntry {
  id: string
  name: string
  status: FenxiEntryStatus
  message: string
}

export interface FenxiParseResult {
  entries: FenxiListEntry[]
  total: number
  valid: number
  invalid: number
  /** 解析来源（文件路径或「剪贴板文本」） */
  source: string
}

export interface FenxiCreateResult {
  created: number
  skipped: number
  failed: FenxiCreateFailure[]
  /** 创建成功的目录名 */
  dirs: string[]
}

export interface FenxiCreateFailure {
  name: string
  id: string
  message: string
}

// ─────────────────────────── 步骤 4：req.json 编辑 ───────────────────────────

export interface FenxiMaterial {
  /** 目录名 */
  dirName: string
  /** 目录名按 . 分割取第 2 段得到的查询参数；无 . 时就是目录名 */
  queryParam: string | null
  /** req.json 字节数 */
  size: number
  /** req.json 最后修改时间（毫秒） */
  updatedAt: number
  /** 是否为合法 JSON */
  valid: boolean
  /** 顶层是否是非空数组 */
  isArray: boolean
  /** 顶层数组里的中文名（Object.values[0]），取不到为 '' */
  title: string
  message: string
}

export interface FenxiReqContent {
  dirName: string
  path: string
  /** 文件原文 */
  text: string
  valid: boolean
  message: string
  updatedAt: number
}

// ─────────────────────────── 步骤 5：汇总 ───────────────────────────

/** 数据库里的一行候选 */
export interface FenxiTaskRow {
  id: string
  task_id: string
  task_name: string
}

export type FenxiSummaryStatus =
  /** 唯一命中并已输出 */
  | 'ok'
  /** 库里 0 条 */
  | 'not_found'
  /** 命中多条，等待用户在界面上选择 */
  | 'multiple'
  /** 命中多条且用户选择不使用 */
  | 'skipped'
  /** 目录名取不到查询参数 */
  | 'bad_dir_name'
  /** 处理出错 */
  | 'error'

/** 查询参数的匹配方式：精准 task_name = ? / 模糊 task_name LIKE %?% */
export type FenxiSummaryMatchMode = 'exact' | 'fuzzy'

export interface FenxiSummaryRow {
  index: number
  dirName: string
  /** 目录名推断出的原始查询参数（不会被覆盖项改写） */
  dirQueryParam: string | null
  /** 实际使用的查询参数（可能是手动改过的） */
  queryParam: string | null
  /** 查询参数是否来自手动指定 */
  queryEdited: boolean
  /** 查询参数的匹配方式 */
  matchMode: FenxiSummaryMatchMode
  /** 结果名（task_id），未命中为「未找到」 */
  resultName: string
  /** 结果名是否来自手动指定 */
  nameEdited: boolean
  /** 输出文件名（不含 .json），空表示跟随结果名 */
  outputName: string
  status: FenxiSummaryStatus
  /** 命中多条时的候选行 */
  candidates: FenxiTaskRow[]
  /** 命中多条时当前选中的候选行 id（'' 表示未选） */
  pickedId: string
  /** 实际输出文件名（相对 result 目录） */
  outputFile: string | null
  /** storyUid 被替换的处数 */
  storyUid: number
  message: string
}

/** 单行的用户覆盖项（键是素材目录名，避免同名查询参数互相串） */
export interface FenxiSummaryOverride {
  /** 手动指定的查询参数 */
  queryParam?: string
  /** 查询参数的匹配方式 */
  matchMode?: FenxiSummaryMatchMode
  /** 手动指定的结果名（task_id），优先于库查询结果 */
  resultName?: string
  /** 手动指定的输出文件名（不含 .json），空表示跟随结果名 */
  outputName?: string
  /** 命中多条时选中的候选行 id */
  pickedId?: string
}

export type FenxiSummaryOverrides = Record<string, FenxiSummaryOverride>

export interface FenxiSummaryResult {
  /** 输出目录（result/） */
  resultDir: string
  /** 对照表文件路径 */
  mapFile: string
  rows: FenxiSummaryRow[]
  stats: {
    total: number
    ok: number
    notFound: number
    multiple: number
    skipped: number
    badDirName: number
    error: number
  }
}

// ─────────────────────────── 清理目录 ───────────────────────────

/** 可清理的一项 */
export interface FenxiCleanTarget {
  /** 'result' 表示汇总输出目录，其它是素材目录名 */
  name: string
  kind: 'result' | 'material'
  fileCount: number
  bytes: number
  updatedAt: number
}

export interface FenxiCleanParams {
  /** 是否删除 result/ 目录 */
  result: boolean
  /** 要删除的素材目录名（空数组表示不删） */
  dirs: string[]
}

export interface FenxiCleanResult {
  /** 删除成功的目录名（'result' 或素材目录名） */
  removed: string[]
  failed: { name: string; message: string }[]
  /** 释放的字节数（统计成功删除的部分） */
  freedBytes: number
  materialCount: number
  resultCount: number
}

// ─────────────────────────── 通用返回 ───────────────────────────

export type FenxiResult<T = unknown> = ({ ok: true } & T) | { ok: false; error: string }
