/** 批量视频加水印 - 共享类型定义 */

import type { ScannedFile } from './scan'
import type { OutputConfig, ApplyResult, ApplyProgress } from './output'
import type { WatermarkTextImageRef } from './watermark'

/** IPC 通道常量 */
export const VIDEO_WATERMARK_IPC = {
  SELECT_DIR: 'video-watermark:select-dir',
  SELECT_OUTPUT_DIR: 'video-watermark:select-output-dir',
  SCAN: 'video-watermark:scan',
  PREVIEW: 'video-watermark:preview',
  APPLY: 'video-watermark:apply',
  CANCEL: 'video-watermark:cancel',
  PROGRESS: 'video-watermark:progress',
  OPEN_FOLDER: 'video-watermark:open-folder',
  GET_CONFIG: 'video-watermark:get-config',
  SET_CONFIG: 'video-watermark:set-config',
  FFMPEG_STATUS: 'video-watermark:ffmpeg-status',
  FFMPEG_DOWNLOAD: 'video-watermark:ffmpeg-download',
  FFMPEG_CANCEL_DOWNLOAD: 'video-watermark:ffmpeg-cancel-download',
  FFMPEG_SET_PATH: 'video-watermark:ffmpeg-set-path',
  FFMPEG_DETECT_SYSTEM: 'video-watermark:ffmpeg-detect-system',
  FFMPEG_CLEAR: 'video-watermark:ffmpeg-clear',
  FFMPEG_PROGRESS: 'video-watermark:ffmpeg-progress'
} as const

/** 可勾选的视频格式 */
export const VIDEO_FORMAT_OPTIONS = [
  { label: 'MP4', value: 'mp4' },
  { label: 'MOV', value: 'mov' },
  { label: 'MKV', value: 'mkv' },
  { label: 'AVI', value: 'avi' },
  { label: 'WebM', value: 'webm' },
  { label: 'FLV', value: 'flv' },
  { label: 'M4V', value: 'm4v' },
  { label: 'TS', value: 'ts' }
] as const

/** 默认勾选的格式 */
export const DEFAULT_VIDEO_FORMATS = ['mp4', 'mov', 'mkv', 'avi', 'webm'] as const

/** 画质档位 */
export type VideoQuality = 'high' | 'medium' | 'low'

export const VIDEO_QUALITY_OPTIONS: {
  value: VideoQuality
  label: string
  crf: number
  desc: string
}[] = [
  { value: 'high', label: '高', crf: 18, desc: '画质优先，体积更大' },
  { value: 'medium', label: '中', crf: 23, desc: '画质与体积平衡' },
  { value: 'low', label: '低', crf: 28, desc: '体积优先，画质有损' }
]

/** 移动轨迹 */
export type MoveTrajectory =
  | 'diagonal'
  | 'horizontal'
  | 'vertical'
  | 'horizontalStagger'
  | 'verticalStagger'

export const MOVE_TRAJECTORY_OPTIONS: {
  value: MoveTrajectory
  label: string
  desc: string
}[] = [
  { value: 'diagonal', label: '对角线', desc: '左上 → 右下扫完全屏后跳回起点循环' },
  { value: 'horizontal', label: '水平往返', desc: '垂直居中，左右往返扫过全屏' },
  { value: 'vertical', label: '垂直往返', desc: '水平居中，上下往返扫过全屏' },
  {
    value: 'horizontalStagger',
    label: '水平斜扫',
    desc: '左右往返的同时持续下移，整体自上而下扫过全屏'
  },
  {
    value: 'verticalStagger',
    label: '垂直斜扫',
    desc: '上下往返的同时持续右移，整体自左而右扫过全屏'
  }
]

/** 移动水印配置（视频工具独有，预设本身不动） */
export interface MoveOptions {
  enabled: boolean
  trajectory: MoveTrajectory
  /** 单趟扫过全屏所需秒数 */
  cycleSec: number
}

export const DEFAULT_MOVE_OPTIONS: MoveOptions = {
  enabled: false,
  trajectory: 'diagonal',
  cycleSec: 8
}

/** ffmpeg 来源 */
export type FfmpegSource = 'none' | 'downloaded' | 'custom' | 'system'

/** ffmpeg 状态 */
export interface FfmpegStatus {
  ready: boolean
  source: FfmpegSource
  /** ffmpeg 可执行文件绝对路径；未就绪时为空 */
  path: string
  /** 解析出的版本号，如 6.1.1 */
  version: string
  /** 给人看的说明 */
  message: string
}

/** 下载进度（主进程推送） */
export interface FfmpegDownloadProgress {
  phase: 'packument' | 'download' | 'extract' | 'verify' | 'done' | 'error'
  /** 0-100 */
  percent: number
  /** 已接收字节 */
  received: number
  /** 总字节（拿不到 Content-Length 时为 0） */
  total: number
  message: string
}

/** ffmpeg 操作统一返回 */
export interface FfmpegActionResult {
  ok: boolean
  status: FfmpegStatus
  error?: string
}

/** 扫描参数 */
export interface VideoScanParams {
  rootDir: string
  /** 勾选的格式，小写无点 */
  extensions: string[]
  maxFiles?: number
  includeHidden?: boolean
}

export type VideoScanResult =
  | {
      ok: true
      rootDir: string
      files: ScannedFile[]
      truncated: boolean
      errors: string[]
      elapsedMs: number
    }
  | { ok: false; error: string }

/** 单视频预览参数（抽第 1 秒一帧做对比） */
export interface VideoPreviewParams {
  sourcePath: string
  presetId: string
  /** 多组文字水印的预渲染贴图，index 对应 items 下标 */
  textImages?: WatermarkTextImageRef[]
  move?: MoveOptions
}

export interface VideoPreviewResult {
  ok: boolean
  error?: string
  original?: string
  watermarked?: string
  width?: number
  height?: number
  durationSec?: number
  /** 10bit / HDR 源，输出会降为 SDR */
  isHdr?: boolean
}

/** 批量应用参数 */
export interface VideoApplyParams {
  rootDir: string
  /** 待处理视频；newName 由渲染层改成 .mp4 后缀 */
  items: { path: string; newName: string }[]
  presetId: string
  textImages?: WatermarkTextImageRef[]
  quality: VideoQuality
  move: MoveOptions
  output: OutputConfig
}

export type VideoApplyResult = ApplyResult

/** 扩展后的进度（带单文件百分比） */
export type VideoApplyProgress = ApplyProgress

/** 工具私有配置（存于 workbench.db 的 tool_video_watermark_config 表） */
export interface VideoWatermarkConfig {
  lastRootDir?: string
  lastExtensions?: string[]
  lastPresetId?: string
  lastQuality?: VideoQuality
  lastOutput?: OutputConfig
  lastNameFilter?: string
  lastMove?: MoveOptions
  /** ffmpeg 相关（由主进程写入，渲染层只读） */
  ffmpegPath?: string
  ffmpegVersion?: string
  ffmpegSource?: FfmpegSource
}
