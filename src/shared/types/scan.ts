/** 目录递归扫描 - 共享类型定义 */

/** 已知图片扩展名（小写、不含点） */
export const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'tiff', 'tif'] as const

/** 默认排除的目录名（不区分大小写） */
export const DEFAULT_EXCLUDE_DIRS = [
  'node_modules',
  '.git',
  'dist',
  'out',
  'build',
  '$RECYCLE.BIN',
  'System Volume Information',
  '__pycache__',
  '.cache'
] as const

/** 扫描到的单个文件 */
export interface ScannedFile {
  /** 绝对路径 */
  path: string
  /** 相对主目录的路径，分隔符统一为 '/' */
  relPath: string
  /** 文件名（含扩展名） */
  name: string
  /** 文件名（不含扩展名） */
  baseName: string
  /** 扩展名，小写不含点；无扩展名为 '' */
  ext: string
  /** 所在目录绝对路径 */
  dirPath: string
  /** 所在文件夹名（主目录直属文件取主目录名） */
  dirName: string
  /** 所在目录相对主目录（主目录直属为 ''） */
  dirRelPath: string
  /** 文件大小（字节） */
  size: number
  /** 创建时间（ms）；部分文件系统为 0 */
  createdAt: number
  /** 修改时间（ms） */
  modifiedAt: number
  /** 图片宽度（仅 probeImageSize 时填充） */
  width?: number | null
  /** 图片高度（仅 probeImageSize 时填充） */
  height?: number | null
}

/** 扫描参数 */
export interface ScanOptions {
  rootDir: string
  /** 小写无点扩展名白名单；不传或空数组 = 所有文件 */
  extensions?: string[]
  /** 命中上限，默认 5000 */
  maxFiles?: number
  /** 最大递归深度，默认 64 */
  maxDepth?: number
  /** 是否包含隐藏文件/目录，默认 false */
  includeHidden?: boolean
  /** 额外排除的目录名 */
  excludeDirNames?: string[]
  /** 是否探测图片宽高，默认 false */
  probeImageSize?: boolean
  /** 时间预算(ms)，默认 15000 */
  timeBudgetMs?: number
}

/** 扫描结果 */
export interface ScanResult {
  rootDir: string
  files: ScannedFile[]
  /** 触及 maxFiles 或 timeBudget 被截断 */
  truncated: boolean
  /** 无法访问的路径（最多 20 条） */
  errors: string[]
  elapsedMs: number
}
