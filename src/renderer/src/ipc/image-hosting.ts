import { IMAGE_HOSTING_IPC } from '../../../shared/types/image-hosting'
import type {
  ImageHostingConfig,
  OssConfig,
  ConnectionTestResult,
  UploadedImage,
  UploadResult,
  UploadParams
} from '../../../shared/types/image-hosting'
import type { InvokeIpc } from './workbench'

/** 图床工具 IPC 分组（8 个方法，从 client.ts 抽出，签名与 channel 不变） */
export function createImageHostingApi(invokeIpc: InvokeIpc) {
  return {
    getConfig: (): Promise<ImageHostingConfig | null> =>
      invokeIpc(IMAGE_HOSTING_IPC.GET_CONFIG),
    saveConfig: (config: ImageHostingConfig): Promise<void> =>
      invokeIpc(IMAGE_HOSTING_IPC.SAVE_CONFIG, config),
    testConnection: (oss: OssConfig): Promise<ConnectionTestResult> =>
      invokeIpc(IMAGE_HOSTING_IPC.TEST_CONNECTION, oss),
    upload: (params: UploadParams): Promise<UploadResult> =>
      invokeIpc(IMAGE_HOSTING_IPC.UPLOAD, params),
    list: (): Promise<UploadedImage[]> =>
      invokeIpc(IMAGE_HOSTING_IPC.LIST),
    delete: (key: string): Promise<void> =>
      invokeIpc(IMAGE_HOSTING_IPC.DELETE, key),
    download: (key: string): Promise<void> =>
      invokeIpc(IMAGE_HOSTING_IPC.DOWNLOAD, key),
    openUrl: (url: string): Promise<void> =>
      invokeIpc(IMAGE_HOSTING_IPC.OPEN_URL, url)
  }
}
