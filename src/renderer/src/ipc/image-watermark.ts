import { IMAGE_WATERMARK_IPC } from '../../../shared/types/image-watermark'
import type {
  WatermarkScanParams,
  WatermarkScanResult,
  WatermarkPreviewParams,
  WatermarkApplyParams,
  WatermarkApplyResult,
  ImageWatermarkConfig
} from '../../../shared/types/image-watermark'
import type { InvokeIpc } from './workbench'

/**
 * 批量图片水印 IPC 分组（10 个方法，从 client.ts 抽出，签名与 channel 不变）。
 * 预设的读写复用 watermark 分组（getPresets / savePreset / deletePreset）。
 */
export function createImageWatermarkApi(invokeIpc: InvokeIpc) {
  return {
    selectDir: (): Promise<string | null> => invokeIpc(IMAGE_WATERMARK_IPC.SELECT_DIR),
    selectOutputDir: (defaultPath?: string): Promise<string | null> =>
      invokeIpc(IMAGE_WATERMARK_IPC.SELECT_OUTPUT_DIR, defaultPath),
    scan: (params: WatermarkScanParams): Promise<WatermarkScanResult> =>
      invokeIpc(IMAGE_WATERMARK_IPC.SCAN, params),
    thumbnail: (params: { path: string; maxSize?: number }): Promise<string | null> =>
      invokeIpc(IMAGE_WATERMARK_IPC.THUMBNAIL, params),
    preview: (
      params: WatermarkPreviewParams
    ): Promise<{ original: string; watermarked: string } | null> =>
      invokeIpc(IMAGE_WATERMARK_IPC.PREVIEW, params),
    apply: (params: WatermarkApplyParams): Promise<WatermarkApplyResult> =>
      invokeIpc(IMAGE_WATERMARK_IPC.APPLY, params),
    cancel: (): Promise<{ ok: boolean }> => invokeIpc(IMAGE_WATERMARK_IPC.CANCEL),
    openFolder: (path: string): Promise<void> =>
      invokeIpc(IMAGE_WATERMARK_IPC.OPEN_FOLDER, path),
    getConfig: (): Promise<ImageWatermarkConfig> =>
      invokeIpc(IMAGE_WATERMARK_IPC.GET_CONFIG),
    setConfig: (config: ImageWatermarkConfig): Promise<{ ok: boolean }> =>
      invokeIpc(IMAGE_WATERMARK_IPC.SET_CONFIG, config)
  }
}
