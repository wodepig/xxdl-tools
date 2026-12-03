/** 批量图片加水印 - 共享类型定义 */

import type { ScannedFile } from './scan'
import type { OutputConfig, ApplyResult } from './output'
import type { WatermarkTextImageRef } from './watermark'

/** IPC 通道常量 */
export const IMAGE_WATERMARK_IPC = {
  SELECT_DIR: 'image-watermark:select-dir',
  SELECT_OUTPUT_DIR: 'image-watermark:select-output-dir',
  SCAN: 'image-watermark:scan',
  THUMBNAIL: 'image-watermark:thumbnail',
  PREVIEW: 'image-watermark:preview',
  APPLY: 'image-watermark:apply',
  CANCEL: 'image-watermark:cancel',
  PROGRESS: 'image-watermark:progress',
  OPEN_FOLDER: 'image-watermark:open-folder',
  GET_CONFIG: 'image-watermark:get-config',
  SET_CONFIG: 'image-watermark:set-config'
} as const

/**
 * 可勾选的图片格式。
 * 注意：jimp 1.6.1 未安装 webp 插件，故不提供 WebP。
 */
export const IMAGE_FORMAT_OPTIONS = [
  { label: 'PNG', value: 'png' },
  { label: 'JPG', value: 'jpg' },
  { label: 'JPEG', value: 'jpeg' },
  { label: 'BMP', value: 'bmp' },
  { label: 'TIFF', value: 'tiff' },
  { label: 'GIF（动图将转为静态）', value: 'gif' }
] as const

/** 默认勾选的格式 */
export const DEFAULT_IMAGE_FORMATS = ['png', 'jpg', 'jpeg'] as const

/** 扫描参数 */
export interface WatermarkScanParams {
  rootDir: string
  /** 勾选的格式，小写无点 */
  extensions: string[]
  maxFiles?: number
  includeHidden?: boolean
  /** 列表是否展示宽高（会触发图片头解析） */
  probeImageSize?: boolean
}

export type WatermarkScanResult =
  | {
      ok: true
      rootDir: string
      files: ScannedFile[]
      truncated: boolean
      errors: string[]
      elapsedMs: number
    }
  | { ok: false; error: string }

/** 单张预览参数 */
export interface WatermarkPreviewParams {
  /** 原图绝对路径 */
  sourcePath: string
  /** 预设 id；主进程从 tool_watermark_presets 表读取，保证与保存的一致 */
  presetId: string
  /** 文字水印的预渲染贴图路径（渲染层 Canvas 生成后落盘）；等价于 items[0] */
  textAsImagePath?: string
  /** 多组文字水印的预渲染贴图，index 对应 items 下标 */
  textImages?: WatermarkTextImageRef[]
  /** 缩略图最长边，默认 320 */
  maxSize?: number
}

/** 批量应用参数 */
export interface WatermarkApplyParams {
  rootDir: string
  /** 待处理图片；newName 一般等于原文件名 */
  items: { path: string; newName: string }[]
  presetId: string
  /** 文字水印预渲染贴图路径；等价于 items[0] */
  textAsImagePath?: string
  /** 多组文字水印的预渲染贴图，index 对应 items 下标 */
  textImages?: WatermarkTextImageRef[]
  output: OutputConfig
}

export type WatermarkApplyResult = ApplyResult

/** 工具私有配置（存于 workbench.db 的 tool_image_watermark_config 表） */
export interface ImageWatermarkConfig {
  lastRootDir?: string
  lastExtensions?: string[]
  lastPresetId?: string
  lastOutput?: OutputConfig
  /** 上次用的文件名筛选表达式（仅视图层过滤，不参与扫描） */
  lastNameFilter?: string
}
