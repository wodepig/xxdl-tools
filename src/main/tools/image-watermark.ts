import { ipcMain, dialog, shell } from 'electron'
import { copyFile, stat } from 'fs/promises'
import { join } from 'path'
import { existsSync, mkdirSync, rmSync } from 'fs'
import type { WatermarkPreset, WatermarkTextImageRef } from '../../shared/types/watermark'
import {
  IMAGE_WATERMARK_IPC
} from '../../shared/types/image-watermark'
import type {
  WatermarkScanParams,
  WatermarkScanResult,
  WatermarkPreviewParams,
  WatermarkApplyParams,
  WatermarkApplyResult,
  ImageWatermarkConfig
} from '../../shared/types/image-watermark'
import type { ApplyProgress } from '../../shared/types/output'
import { scanDirectory } from '../utils/fs-scan'
import { executeBatch } from '../utils/output-path'
import { getToolData, setToolData } from '../storage'
import { recordDir } from '../db/repositories/dirHistory'
import { loadWatermarkPresets } from '../utils/watermark-presets'
import {
  applyWatermarkToImage,
  generateThumbnail,
  genId,
  ensureTempDir,
  prepareWatermarkSources
} from '../utils/watermark-engine'
import type { PreparedSource } from '../utils/watermark-engine'
import { resolveSourceItems } from '../utils/watermark-source'
import {
  newCancelToken,
  cancelCurrent,
  clearCancelToken,
  sendToRenderer
} from '../utils/progress'

const TOOL_ID = 'image-watermark'

/** 单张图片体积上限，超过则跳过（防止超大图解码 OOM） */
const MAX_IMAGE_BYTES = 25 * 1024 * 1024

/**
 * 把预设解析成可直接绘制的贴图。
 *
 * 贴图只解码/缩放/旋转一次，批量处理时所有图片共用同一份 `prepared`。
 */
async function resolveRender(
  presetId: string,
  textImages?: WatermarkTextImageRef[],
  legacyTextAsImagePath?: string
): Promise<{ preset: WatermarkPreset; prepared: PreparedSource[] } | null> {
  const preset = loadWatermarkPresets().find((p) => p.id === presetId)
  if (!preset) return null
  const sources = resolveSourceItems(preset, { textImages, legacyTextAsImagePath })
  const prepared = await prepareWatermarkSources(preset, sources)
  return { preset, prepared }
}

export function registerImageWatermarkHandlers(): void {
  // 选择主目录
  ipcMain.handle(IMAGE_WATERMARK_IPC.SELECT_DIR, async (): Promise<string | null> => {
    const result = await dialog.showOpenDialog({
      title: '选择图片主目录',
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    const dir = result.filePaths[0]
    recordDir('image-watermark', 'lastRootDir', dir)
    return dir
  })

  // 选择输出目录
  ipcMain.handle(
    IMAGE_WATERMARK_IPC.SELECT_OUTPUT_DIR,
    async (_event, defaultPath?: string): Promise<string | null> => {
      const result = await dialog.showOpenDialog({
        title: '选择输出目录',
        defaultPath: typeof defaultPath === 'string' ? defaultPath : undefined,
        properties: ['openDirectory', 'createDirectory']
      })
      if (result.canceled || result.filePaths.length === 0) return null
      const dir = result.filePaths[0]
      recordDir('image-watermark', 'lastOutput.outputDir', dir)
      return dir
    }
  )

  // 递归扫描（按勾选格式过滤）
  ipcMain.handle(
    IMAGE_WATERMARK_IPC.SCAN,
    async (_event, params: WatermarkScanParams): Promise<WatermarkScanResult> => {
      if (!params || typeof params.rootDir !== 'string' || !params.rootDir) {
        return { ok: false, error: '参数无效' }
      }
      try {
        const result = await scanDirectory({
          rootDir: params.rootDir,
          extensions: params.extensions,
          maxFiles: params.maxFiles,
          includeHidden: params.includeHidden,
          probeImageSize: params.probeImageSize
        })
        console.log(
          `[image-watermark] 扫描完成: ${result.files.length} 张图片, 耗时 ${result.elapsedMs}ms, truncated=${result.truncated}`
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
        console.error('[image-watermark] 扫描失败:', e)
        return { ok: false, error: e instanceof Error ? e.message : String(e) }
      }
    }
  )

  // 单张缩略图（按需加载，避免扫描阶段爆内存）
  ipcMain.handle(
    IMAGE_WATERMARK_IPC.THUMBNAIL,
    async (
      _event,
      params: { path: string; maxSize?: number }
    ): Promise<string | null> => {
      if (!params || typeof params.path !== 'string' || !params.path) return null
      try {
        if (!existsSync(params.path)) return null
        const dataUrl = await generateThumbnail(params.path, params.maxSize ?? 200)
        return dataUrl || null
      } catch (e) {
        console.error('[image-watermark] 生成缩略图失败:', e)
        return null
      }
    }
  )

  // 单张预览（原图 / 加水印后对比）
  ipcMain.handle(
    IMAGE_WATERMARK_IPC.PREVIEW,
    async (
      _event,
      params: WatermarkPreviewParams
    ): Promise<{ original: string; watermarked: string } | null> => {
      if (!params || typeof params.sourcePath !== 'string' || !params.sourcePath) return null
      if (!existsSync(params.sourcePath)) return null
      const resolved = await resolveRender(
        params.presetId,
        params.textImages,
        params.textAsImagePath
      )
      if (!resolved) return null

      const maxSize = params.maxSize ?? 320
      const original = await generateThumbnail(params.sourcePath, maxSize)

      // 复制到临时文件，避免改动原图
      const tempDir = join(ensureTempDir(), 'preview')
      if (!existsSync(tempDir)) mkdirSync(tempDir, { recursive: true })
      const tempPath = join(tempDir, `preview_${genId()}.png`)
      try {
        await copyFile(params.sourcePath, tempPath)
        await applyWatermarkToImage(tempPath, resolved.preset, undefined, {
          prepared: resolved.prepared
        })
        const watermarked = await generateThumbnail(tempPath, maxSize)
        return { original, watermarked }
      } catch (e) {
        console.error('[image-watermark] 预览失败:', e)
        return null
      } finally {
        try {
          rmSync(tempPath, { force: true })
        } catch {
          /* ignore */
        }
      }
    }
  )

  // 批量应用
  ipcMain.handle(
    IMAGE_WATERMARK_IPC.APPLY,
    async (_event, params: WatermarkApplyParams): Promise<WatermarkApplyResult> => {
      if (!params || !Array.isArray(params.items) || !params.output) {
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

      const resolved = await resolveRender(
        params.presetId,
        params.textImages,
        params.textAsImagePath
      )
      if (!resolved) {
        return {
          ok: false,
          error: '未找到所选水印预设',
          total: 0,
          success: 0,
          failed: 0,
          skipped: 0,
          outputRoot: '',
          errors: [],
          cancelled: false
        }
      }

      const token = newCancelToken()
      const total = params.items.length
      let lastPush = 0
      let successCount = 0
      let failedCount = 0
      let skippedCount = 0

      const push = (p: ApplyProgress): void => {
        sendToRenderer(IMAGE_WATERMARK_IPC.PROGRESS, p)
        lastPush = Date.now()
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
            },
            // 目标文件就位后再打水印，源文件始终不动
            transform: async (target) => {
              const st = await stat(target)
              if (st.size > MAX_IMAGE_BYTES) {
                throw new Error(
                  `文件过大(${(st.size / 1048576).toFixed(1)}MB)，已跳过`
                )
              }
              await applyWatermarkToImage(target, resolved.preset, undefined, {
                prepared: resolved.prepared
              })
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

        console.log(
          `[image-watermark] 应用完成: 成功 ${outcome.success} / 失败 ${outcome.failed} / 跳过 ${outcome.skipped}`
        )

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
        console.error('[image-watermark] 应用失败:', e)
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
  ipcMain.handle(IMAGE_WATERMARK_IPC.CANCEL, (): { ok: boolean } => {
    cancelCurrent()
    return { ok: true }
  })

  // 在文件管理器中显示
  ipcMain.handle(
    IMAGE_WATERMARK_IPC.OPEN_FOLDER,
    async (_event, targetPath: string): Promise<void> => {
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
    }
  )

  // 读取持久化配置
  ipcMain.handle(IMAGE_WATERMARK_IPC.GET_CONFIG, (): ImageWatermarkConfig => {
    try {
      return getToolData<ImageWatermarkConfig>(TOOL_ID) ?? {}
    } catch {
      return {}
    }
  })

  // 写入持久化配置
  ipcMain.handle(
    IMAGE_WATERMARK_IPC.SET_CONFIG,
    (_event, config: ImageWatermarkConfig): { ok: boolean } => {
      try {
        setToolData(TOOL_ID, config ?? {})
        return { ok: true }
      } catch (e) {
        console.error('[image-watermark] 保存配置失败:', e)
        return { ok: false }
      }
    }
  )
}
