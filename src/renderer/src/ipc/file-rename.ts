import { FILE_RENAME_IPC } from '../../../shared/types/file-rename'
import type {
  RenameScanParams,
  RenameScanResult,
  RenameApplyParams,
  RenameApplyResult,
  FileRenameConfig
} from '../../../shared/types/file-rename'
import type { InvokeIpc } from './workbench'

/** 文件批量重命名 IPC 分组（8 个方法，从 client.ts 抽出，签名与 channel 不变） */
export function createFileRenameApi(invokeIpc: InvokeIpc) {
  return {
    selectDir: (title?: string): Promise<string | null> =>
      invokeIpc(FILE_RENAME_IPC.SELECT_DIR, title),
    scan: (params: RenameScanParams): Promise<RenameScanResult> =>
      invokeIpc(FILE_RENAME_IPC.SCAN, params),
    apply: (params: RenameApplyParams): Promise<RenameApplyResult> =>
      invokeIpc(FILE_RENAME_IPC.APPLY, params),
    cancel: (): Promise<{ ok: boolean }> => invokeIpc(FILE_RENAME_IPC.CANCEL),
    openFolder: (path: string): Promise<void> =>
      invokeIpc(FILE_RENAME_IPC.OPEN_FOLDER, path),
    getConfig: (): Promise<FileRenameConfig> => invokeIpc(FILE_RENAME_IPC.GET_CONFIG),
    setConfig: (config: FileRenameConfig): Promise<{ ok: boolean }> =>
      invokeIpc(FILE_RENAME_IPC.SET_CONFIG, config),
    getLogPath: (): Promise<string> => invokeIpc(FILE_RENAME_IPC.GET_LOG_PATH)
  }
}
