import type { HttpRequestParams, HttpResponse } from '../../../shared/types/yingdao-study'
import { WATERMARK_IPC } from '../../../shared/types/watermark'
import type {
  WatermarkPreset,
  FileInfo,
  ImageInfo,
  PreviewFileParams,
  WatermarkApplyParams as DocxWatermarkApplyParams
} from '../../../shared/types/watermark'
import type { InvokeIpc } from './workbench'

/**
 * 文档与学习类工具 IPC 分组：影刀学习、DOCX/PPT 水印、JSON 格式化、HAR 查看。
 * 这四组原本内联在 client.ts，方法签名与 channel 保持逐字不变。
 */
export function createDocumentToolsApi(invokeIpc: InvokeIpc) {
  return {
    // ——— 影刀学习时长 ———
    sendHttpRequest: (params: HttpRequestParams): Promise<HttpResponse> =>
      invokeIpc('yingdao-study:send-request', params),

    // ——— DOCX/PPT 水印添加 ———
    watermark: {
      openFile: (): Promise<FileInfo | null> =>
        invokeIpc(WATERMARK_IPC.OPEN_FILE),
      extract: (
        filePath: string,
        fileType: 'docx' | 'pptx'
      ): Promise<{ images: ImageInfo[]; tempDir: string } | null> =>
        invokeIpc(WATERMARK_IPC.EXTRACT, filePath, fileType),
      preview: (imageBase64: string, preset: WatermarkPreset): Promise<string> =>
        invokeIpc(WATERMARK_IPC.PREVIEW, imageBase64, preset),
      previewFile: (
        params: PreviewFileParams
      ): Promise<{ original: string; watermarked: string } | null> =>
        invokeIpc(WATERMARK_IPC.PREVIEW_FILE, params),
      apply: (params: DocxWatermarkApplyParams): Promise<string | null> =>
        invokeIpc(WATERMARK_IPC.APPLY, params),
      saveTempImage: (base64: string): Promise<string> =>
        invokeIpc(WATERMARK_IPC.SAVE_TEMP_IMAGE, base64),
      getPresets: (): Promise<WatermarkPreset[]> =>
        invokeIpc(WATERMARK_IPC.GET_PRESETS),
      savePreset: (preset: WatermarkPreset): Promise<void> =>
        invokeIpc(WATERMARK_IPC.SAVE_PRESET, preset),
      deletePreset: (id: string): Promise<void> =>
        invokeIpc(WATERMARK_IPC.DELETE_PRESET, id),
      openFolder: (filePath: string): Promise<void> =>
        invokeIpc(WATERMARK_IPC.OPEN_FOLDER, filePath)
    },

    // ——— JSON 格式化工具 ———
    jsonFormatter: {
      saveFile: (
        params: {
          defaultName: string
          content: string
        }
      ): Promise<{ ok: boolean; canceled?: boolean; path?: string }> =>
        invokeIpc('json-formatter:save-file', params)
    },

    // ——— HAR 查看工具 ———
    harViewer: {
      openFiles: (): Promise<{
        canceled: boolean
        files?: { name: string; path: string; content: string }[]
      }> => invokeIpc('har-viewer:open-files'),
      readFile: (filePath: string): Promise<string | null> =>
        invokeIpc('har-viewer:read-file', filePath),
      writeFile: (
        filePath: string,
        content: string
      ): Promise<{ ok: boolean; error?: string }> =>
        invokeIpc('har-viewer:write-file', filePath, content)
    }
  }
}
