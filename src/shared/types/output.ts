/** 输出方式 - 两个批量工具共用 */

/** 输出方式 */
export type OutputMode =
  /** 覆盖：原地改写，原文件消失 */
  | 'overwrite'
  /** 复制：同目录生成副本，原文件保留 */
  | 'copy'
  /** 输出到新目录：原文件保留 */
  | 'newDir'

/** 目标文件已存在时的处理策略 */
export type ConflictPolicy =
  /** 自动改名：xxx_1.ext、xxx_2.ext（默认，最安全） */
  | 'rename'
  /** 跳过该文件 */
  | 'skip'
  /** 直接覆盖（会丢数据） */
  | 'overwrite'

/** 输出配置 */
export interface OutputConfig {
  mode: OutputMode
  /** mode === 'newDir' 时必填：目标根目录绝对路径 */
  outputDir?: string
  /** mode === 'newDir' 时：true = 全部平铺到新目录根下；false = 保持相对子目录结构 */
  flatten?: boolean
  /** 冲突策略，默认 'rename' */
  onConflict: ConflictPolicy
  /** mode === 'copy' 时插在扩展名前的后缀，默认 '_copy' */
  copySuffix?: string
}

/** 单条待处理项 */
export interface OutputItem {
  /** 源文件绝对路径 */
  path: string
  /** 目标文件名（含扩展名，已消毒） */
  newName: string
}

/** 应用进度（主进程 → 渲染进程推送） */
export interface ApplyProgress {
  done: number
  total: number
  success: number
  failed: number
  skipped: number
  currentPath: string
  cancelled: boolean
  /**
   * 当前单文件的处理百分比（0-100）。
   * 只有视频转码这类长任务会填，图片工具不赋值，旧前端可忽略。
   */
  filePercent?: number
}

/** 应用结果 */
export interface ApplyResult {
  ok: boolean
  /** 错误提示（ok 为 false 时） */
  error?: string
  total: number
  success: number
  failed: number
  skipped: number
  /** 输出根目录：overwrite/copy 为主目录，newDir 为用户所选目录 */
  outputRoot: string
  errors: { path: string; message: string }[]
  cancelled: boolean
}
