import type { InvokeIpc } from './workbench'

export interface BackupResult {
  ok: boolean
  path?: string
  size?: number
  error?: string
}
export interface BackupOperationResult {
  ok: boolean
  error?: string
}

export interface BackupApi {
  create: () => Promise<BackupResult>
  restore: () => Promise<BackupOperationResult>
  exportJson: () => Promise<BackupResult>
}

/** 数据备份 / 恢复 / JSON 导出（主进程弹系统对话框） */
export function createBackupApi(invokeIpc: InvokeIpc): BackupApi {
  return {
    create: (): Promise<BackupResult> => invokeIpc('backup:create'),
    restore: (): Promise<BackupOperationResult> => invokeIpc('backup:restore'),
    exportJson: (): Promise<BackupResult> => invokeIpc('backup:export-json')
  }
}
