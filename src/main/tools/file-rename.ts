import { ipcMain, dialog, shell } from 'electron'
import { stat } from 'fs/promises'
import {
  FILE_RENAME_IPC
} from '../../shared/types/file-rename'
import type {
  RenameScanParams,
  RenameScanResult,
  RenameApplyParams,
  RenameApplyResult,
  FileRenameConfig
} from '../../shared/types/file-rename'
import type { ApplyProgress } from '../../shared/types/output'
import { scanDirectory } from '../utils/fs-scan'
import { executeBatch } from '../utils/output-path'
import { getToolData, setToolData } from '../storage'
import { recordDir } from '../db/repositories/dirHistory'
import { mlog, merror, logFilePath } from '../utils/logger'
import {
  newCancelToken,
  cancelCurrent,
  clearCancelToken,
  sendToRenderer
} from '../utils/progress'

const TOOL_ID = 'file-rename'

export function registerFileRenameHandlers(): void {
  // 选择主目录
  ipcMain.handle(
    FILE_RENAME_IPC.SELECT_DIR,
    async (_event, title?: string): Promise<string | null> => {
      const result = await dialog.showOpenDialog({
        title: typeof title === 'string' && title ? title : '选择要重命名的主目录',
        properties: ['openDirectory', 'createDirectory']
      })
      if (result.canceled || result.filePaths.length === 0) return null
      const dir = result.filePaths[0]
      recordDir(TOOL_ID, 'lastRootDir', dir)
      return dir
    }
  )

  // 递归扫描
  ipcMain.handle(
    FILE_RENAME_IPC.SCAN,
    async (_event, params: RenameScanParams): Promise<RenameScanResult> => {
      if (!params || typeof params.rootDir !== 'string' || !params.rootDir) {
        return { ok: false, error: '参数无效' }
      }
      const t0 = Date.now()
      mlog(
        'file-rename',
        `开始扫描: rootDir=${params.rootDir}, extensions=${params.extensions?.length ? params.extensions.join('/') : '(全部)'}, probeImageSize=${!!params.probeImageSize}`
      )
      try {
        const result = await scanDirectory({
          rootDir: params.rootDir,
          extensions: params.extensions,
          maxFiles: params.maxFiles,
          includeHidden: params.includeHidden,
          probeImageSize: params.probeImageSize
        })
        mlog(
          'file-rename',
          `扫描完成: ${result.files.length} 个文件, 耗时 ${result.elapsedMs}ms, truncated=${result.truncated}, 无权限目录 ${result.errors.length} 个 (总耗时 ${Date.now() - t0}ms)`
        )
        return {
          ok: true,
          rootDir: result.rootDir,
          files: result.files,
          truncated: result.truncated,
          errors: result.errors,
          elapsedMs: result.elapsedMs
        }
      } catch (e) {
        merror('file-rename', '扫描失败:', e)
        return { ok: false, error: e instanceof Error ? e.message : String(e) }
      }
    }
  )

  // 应用重命名
  ipcMain.handle(
    FILE_RENAME_IPC.APPLY,
    async (_event, params: RenameApplyParams): Promise<RenameApplyResult> => {
      if (!params || !Array.isArray(params.items) || !params.output) {
        merror(
          'file-rename',
          `参数无效: params=${!!params}, items是数组=${Array.isArray(params?.items)}, output=${!!params?.output}`
        )
        return {
          ok: false,
          error: '参数无效',
          total: 0,
          success: 0,
          failed: 0,
          skipped: 0,
          outputRoot: '',
          errors: [],
          cancelled: false
        }
      }

      const t0 = Date.now()
      const token = newCancelToken()
      const total = params.items.length
      let lastPush = 0
      const push = (p: ApplyProgress): void => {
        sendToRenderer(FILE_RENAME_IPC.PROGRESS, p)
        lastPush = Date.now()
      }

      mlog(
        'file-rename',
        `收到应用请求: ${total} 项 | mode=${params.output.mode} | onConflict=${params.output.onConflict} | flatten=${!!params.output.flatten} | outputDir=${params.output.outputDir ?? '(未设置)'} | rootDir=${params.rootDir}`
      )
      params.items.slice(0, 5).forEach((it, i) => {
        mlog('file-rename', `  入参[${i}] ${it.path} → ${it.newName}`)
      })
      const unchanged = params.items.filter(
        (it) => it.newName === (it.path.split(/[\\/]/).pop() ?? '')
      ).length
      if (unchanged > 0) {
        mlog('file-rename', `其中 ${unchanged} 项新名与原名相同（copy/newDir 模式下会落为副本）`)
      }

      push({
        done: 0,
        total,
        success: 0,
        failed: 0,
        skipped: 0,
        currentPath: '',
        cancelled: false
      })

      let successCount = 0
      let failedCount = 0
      let skippedCount = 0

      try {
        const outcome = await executeBatch({
          rootDir: params.rootDir,
          items: params.items,
          config: params.output,
          callbacks: {
            shouldCancel: () => token.isCancelled,
            onProgress: ({ done, ok, currentPath, skipped }) => {
              if (skipped) skippedCount++
              else if (ok) successCount++
              else failedCount++
              const now = Date.now()
              if (done % 10 === 0 || now - lastPush > 150 || done === total) {
                push({
                  done,
                  total,
                  success: successCount,
                  failed: failedCount,
                  skipped: skippedCount,
                  currentPath,
                  cancelled: false
                })
              }
            }
          }
        })

        const outputRoot =
          params.output.mode === 'newDir' ? (params.output.outputDir ?? '') : params.rootDir

        push({
          done: total,
          total,
          success: outcome.success,
          failed: outcome.failed,
          skipped: outcome.skipped,
          currentPath: '',
          cancelled: token.isCancelled
        })

        mlog(
          'file-rename',
          `应用完成: 成功 ${outcome.success} / 失败 ${outcome.failed} / 跳过 ${outcome.skipped}, 耗时 ${Date.now() - t0}ms, cancelled=${token.isCancelled}, outputRoot=${outputRoot}`
        )
        if (outcome.errors.length > 0) {
          merror(
            'file-rename',
            `失败明细(前5条): ${outcome.errors
              .slice(0, 5)
              .map((e) => `${e.path} ——— ${e.message}`)
              .join(' | ')}`
          )
        }

        return {
          ok: true,
          total,
          success: outcome.success,
          failed: outcome.failed,
          skipped: outcome.skipped,
          outputRoot,
          errors: outcome.errors,
          cancelled: token.isCancelled
        }
      } catch (e) {
        merror('file-rename', '应用失败:', e)
        return {
          ok: false,
          error: e instanceof Error ? e.message : String(e),
          total,
          success: 0,
          failed: 0,
          skipped: 0,
          outputRoot: '',
          errors: [],
          cancelled: false
        }
      } finally {
        clearCancelToken()
      }
    }
  )

  // 取消
  ipcMain.handle(FILE_RENAME_IPC.CANCEL, (): { ok: boolean } => {
    mlog('file-rename', '收到取消请求')
    cancelCurrent()
    return { ok: true }
  })

  // 在文件管理器中显示
  ipcMain.handle(FILE_RENAME_IPC.OPEN_FOLDER, async (_event, targetPath: string): Promise<void> => {
    if (typeof targetPath !== 'string' || !targetPath) return
    try {
      const st = await stat(targetPath)
      if (st.isDirectory()) {
        await shell.openPath(targetPath)
      } else {
        shell.showItemInFolder(targetPath)
      }
    } catch {
      /* ignore */
    }
  })

  // 读取持久化配置
  ipcMain.handle(FILE_RENAME_IPC.GET_CONFIG, (): FileRenameConfig => {
    try {
      return getToolData<FileRenameConfig>(TOOL_ID) ?? {}
    } catch {
      return {}
    }
  })

  // 写入持久化配置
  ipcMain.handle(FILE_RENAME_IPC.SET_CONFIG, (_event, config: FileRenameConfig): { ok: boolean } => {
    try {
      setToolData(TOOL_ID, config ?? {})
      return { ok: true }
    } catch (e) {
      merror('file-rename', '保存配置失败:', e)
      return { ok: false }
    }
  })

  // 主进程日志路径（排查用：点了没反应时可以打开日志看主进程走到哪一步）
  ipcMain.handle(FILE_RENAME_IPC.GET_LOG_PATH, (): string => {
    return logFilePath()
  })
}
