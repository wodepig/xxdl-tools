import { VIDEO_WATERMARK_IPC } from '../../../shared/types/video-watermark'
import type {
  FfmpegActionResult,
  FfmpegDownloadProgress,
  VideoApplyParams,
  VideoApplyResult,
  VideoPreviewParams,
  VideoPreviewResult,
  VideoScanParams,
  VideoScanResult,
  VideoWatermarkConfig
} from '../../../shared/types/video-watermark'
import type { ApplyProgress } from '../../../shared/types/output'
import type { InvokeIpc } from './workbench'

type IpcRenderer = typeof window.electron.ipcRenderer

/**
 * 批量视频水印 IPC 分组（含 ffmpeg 状态机与两个进度监听，从 client.ts 抽出）。
 * 预设的读写复用 watermark 分组；签名与 channel 不变。
 */
export function createVideoWatermarkApi(invokeIpc: InvokeIpc) {
  const ipc: IpcRenderer = window.electron.ipcRenderer

  return {
    selectDir: (): Promise<string | null> => invokeIpc(VIDEO_WATERMARK_IPC.SELECT_DIR),
    selectOutputDir: (defaultPath?: string): Promise<string | null> =>
      invokeIpc(VIDEO_WATERMARK_IPC.SELECT_OUTPUT_DIR, defaultPath),
    scan: (params: VideoScanParams): Promise<VideoScanResult> =>
      invokeIpc(VIDEO_WATERMARK_IPC.SCAN, params),
    preview: (params: VideoPreviewParams): Promise<VideoPreviewResult> =>
      invokeIpc(VIDEO_WATERMARK_IPC.PREVIEW, params),
    apply: (params: VideoApplyParams): Promise<VideoApplyResult> =>
      invokeIpc(VIDEO_WATERMARK_IPC.APPLY, params),
    cancel: (): Promise<{ ok: boolean }> => invokeIpc(VIDEO_WATERMARK_IPC.CANCEL),
    openFolder: (path: string): Promise<void> =>
      invokeIpc(VIDEO_WATERMARK_IPC.OPEN_FOLDER, path),
    getConfig: (): Promise<VideoWatermarkConfig> =>
      invokeIpc(VIDEO_WATERMARK_IPC.GET_CONFIG),
    setConfig: (config: VideoWatermarkConfig): Promise<{ ok: boolean }> =>
      invokeIpc(VIDEO_WATERMARK_IPC.SET_CONFIG, config),

    ffmpegStatus: (): Promise<FfmpegActionResult> =>
      invokeIpc(VIDEO_WATERMARK_IPC.FFMPEG_STATUS),
    ffmpegDownload: (): Promise<FfmpegActionResult> =>
      invokeIpc(VIDEO_WATERMARK_IPC.FFMPEG_DOWNLOAD),
    ffmpegCancelDownload: (): Promise<{ ok: boolean }> =>
      invokeIpc(VIDEO_WATERMARK_IPC.FFMPEG_CANCEL_DOWNLOAD),
    ffmpegSetPath: (path?: string): Promise<FfmpegActionResult> =>
      invokeIpc(VIDEO_WATERMARK_IPC.FFMPEG_SET_PATH, { path }),
    ffmpegDetectSystem: (): Promise<FfmpegActionResult> =>
      invokeIpc(VIDEO_WATERMARK_IPC.FFMPEG_DETECT_SYSTEM),
    ffmpegClear: (): Promise<FfmpegActionResult> =>
      invokeIpc(VIDEO_WATERMARK_IPC.FFMPEG_CLEAR),

    /** 批量进度（含单文件百分比） */
    onProgress: (callback: (p: ApplyProgress) => void): (() => void) =>
      ipc.on(VIDEO_WATERMARK_IPC.PROGRESS, (_event, p) => callback(p as ApplyProgress)),
    /** ffmpeg 下载进度 */
    onFfmpegProgress: (callback: (p: FfmpegDownloadProgress) => void): (() => void) =>
      ipc.on(VIDEO_WATERMARK_IPC.FFMPEG_PROGRESS, (_event, p) =>
        callback(p as FfmpegDownloadProgress)
      )
  }
}
