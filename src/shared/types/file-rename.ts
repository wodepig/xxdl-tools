/** 文件批量重命名 - 共享类型定义 */

import type { ScannedFile } from './scan'
import type { OutputConfig, ApplyResult } from './output'
import type { RenameRule, SequenceOptions } from '../rename-engine'

/** IPC 通道常量 */
export const FILE_RENAME_IPC = {
  SELECT_DIR: 'file-rename:select-dir',
  SCAN: 'file-rename:scan',
  APPLY: 'file-rename:apply',
  CANCEL: 'file-rename:cancel',
  PROGRESS: 'file-rename:progress',
  OPEN_FOLDER: 'file-rename:open-folder',
  GET_CONFIG: 'file-rename:get-config',
  SET_CONFIG: 'file-rename:set-config',
  GET_LOG_PATH: 'file-rename:get-log-path'
} as const

/** 扫描参数 */
export interface RenameScanParams {
  rootDir: string
  /** 空数组或不传 = 全部文件 */
  extensions?: string[]
  maxFiles?: number
  includeHidden?: boolean
  /** 是否探测图片宽高（模板含 {width}/{height} 时开启） */
  probeImageSize?: boolean
}

export type RenameScanResult =
  | {
      ok: true
      rootDir: string
      files: ScannedFile[]
      truncated: boolean
      errors: string[]
      elapsedMs: number
    }
  | { ok: false; error: string }

/** 应用参数：newName 由渲染层用 rename-engine 算好 */
export interface RenameApplyParams {
  rootDir: string
  items: { path: string; newName: string }[]
  output: OutputConfig
}

export type RenameApplyResult = ApplyResult

/** 工具私有配置（存于 workbench.db 的 tool_file_rename_config 表） */
export interface FileRenameConfig {
  lastRootDir?: string
  lastRule?: RenameRule
  lastSequence?: SequenceOptions
  lastOutput?: OutputConfig
  lastExtensions?: string[]
  /** 上次用的文件名筛选表达式（仅视图层过滤，不参与扫描） */
  lastNameFilter?: string
}
