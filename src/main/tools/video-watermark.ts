import { ipcMain, dialog, shell } from 'electron'
import { stat, statfs } from 'fs/promises'
import { basename, join } from 'path'
import { existsSync, renameSync, rmSync } from 'fs'
import type { WatermarkPreset, WatermarkTextImageRef } from '../../shared/types/watermark'
import { VIDEO_WATERMARK_IPC } from '../../shared/types/video-watermark'
import type {
  FfmpegActionResult,
  MoveOptions,
  VideoApplyParams,
  VideoApplyResult,
  VideoPreviewParams,
  VideoPreviewResult,
  VideoScanParams,
  VideoScanResult,
  VideoWatermarkConfig,
  VideoQuality
} from '../../shared/types/video-watermark'
import type { ApplyProgress } from '../../shared/types/output'
import { scanDirectory } from '../utils/fs-scan'
import { executeBatch } from '../utils/output-path'
import { getToolData, setToolData } from '../storage'
import { recordDir } from '../db/repositories/dirHistory'
import { loadWatermarkPresets } from '../utils/watermark-presets'
import { genId, prepareWatermarkSources } from '../utils/watermark-engine'
import type { PreparedSource } from '../utils/watermark-engine'
import { resolveSourceItems } from '../utils/watermark-source'
import { newCancelToken, cancelCurrent, clearCancelToken, sendToRenderer } from '../utils/progress'
import {
  cancelFfmpegDownload,
  defaultFfmpegDir,
  detectSystemFfmpeg,
  downloadFfmpeg,
  pickFfmpegFile,
  resolveFfmpegStatus,
  validateFfmpegExe
} from '../utils/ffmpeg-manager'
import {
  applyWatermarkToVideo,
  cleanVideoTemp,
  ensureVideoTempDir,
  extractPreviewFrames,
  killActiveFfmpeg,
  paddedSize,
  probeVideo,
  writeMovingPngs,
  writeOverlayPng
} from '../utils/video-watermark-engine'
import type { VideoProbe } from '../utils/video-watermark-engine'
import { mlog, merror, mwarn } from '../utils/logger'

const TOOL_ID = 'video-watermark'

/** 单文件体积上限，超过跳过（避免磁盘/时间被单个超大文件拖死） */
const MAX_VIDEO_BYTES = 8 * 1024 * 1024 * 1024

function readConfig(): VideoWatermarkConfig {
  try {
    return getToolData<VideoWatermarkConfig>(TOOL_ID) ?? {}
  } catch {
    return {}
  }
}

/** 合并写入，避免渲染层保存界面配置时把主进程写的 ffmpeg 字段覆盖掉 */
function mergeConfig(patch: VideoWatermarkConfig): void {
  setToolData(TOOL_ID, { ...readConfig(), ...patch })
}

function failResult(error: string, total = 0): VideoApplyResult {
  return {
    ok: false,
    error,
    total,
    success: 0,
    failed: 0,
    skipped: 0,
    outputRoot: '',
    errors: [],
    cancelled: false
  }
}

/** 输出统一 mp4：替换扩展名，AVI/FLV 等容器不再沿用 */
function toMp4Name(name: string): string {
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  return `${stem}.mp4`
}

/** 这些音轨编码塞进 mp4 兼容性差，直接转 AAC 而不是先尝试 copy */
function needsAacTranscode(audioCodec: string): boolean {
  return /^(pcm_|ac3|eac3|dts|truehd|mlp)/i.test(audioCodec)
}

/** 批量前做一次磁盘空间预检；返回错误文案或 null */
async function checkDiskSpace(params: VideoApplyParams): Promise<string | null> {
  try {
    let totalBytes = 0
    for (const item of params.items) {
      try {
        totalBytes += (await stat(item.path)).size
      } catch {
        /* 单个文件读不到不影响预检 */
      }
    }
    const targetDir = params.output.mode === 'newDir' ? params.output.outputDir : params.rootDir
    if (!targetDir || !existsSync(targetDir)) return null

    const s = await statfs(targetDir)
    const freeBytes = Number(s.bavail) * Number(s.bsize)
    const need = totalBytes * 1.2
    if (freeBytes < need) {
      const mb = (n: number): string => `${(n / 1048576).toFixed(0)}MB`
      return `目标磁盘可用空间不足：预计需要约 ${mb(need)}，当前可用 ${mb(freeBytes)}`
    }
    return null
  } catch {
    // statfs 在个别环境不可用时不做拦截，交给转码失败自己报错
    return null
  }
}

/** 预设 → 可直接绘制的贴图（批量内只解码一次） */
async function resolvePrepared(
  presetId: string,
  textImages?: WatermarkTextImageRef[]
): Promise<{ preset: WatermarkPreset; prepared: PreparedSource[] } | null> {
  const preset = loadWatermarkPresets().find((p) => p.id === presetId)
  if (!preset) return null
  const sources = resolveSourceItems(preset, { textImages })
  const prepared = await prepareWatermarkSources(preset, sources)
  return { preset, prepared }
}

export function registerVideoWatermarkHandlers(): void {
  // ─────────── 目录 ───────────
  ipcMain.handle(VIDEO_WATERMARK_IPC.SELECT_DIR, async (): Promise<string | null> => {
    const result = await dialog.showOpenDialog({
      title: '选择视频主目录',
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    const dir = result.filePaths[0]
    recordDir('video-watermark', 'lastRootDir', dir)
    return dir
  })

  ipcMain.handle(
    VIDEO_WATERMARK_IPC.SELECT_OUTPUT_DIR,
    async (_event, defaultPath?: string): Promise<string | null> => {
      const result = await dialog.showOpenDialog({
        title: '选择输出目录',
        defaultPath: typeof defaultPath === 'string' ? defaultPath : undefined,
        properties: ['openDirectory', 'createDirectory']
      })
      if (result.canceled || result.filePaths.length === 0) return null
      const dir = result.filePaths[0]
      recordDir('video-watermark', 'lastOutput.outputDir', dir)
      return dir
    }
  )

  // ─────────── 扫描 ───────────
  ipcMain.handle(
    VIDEO_WATERMARK_IPC.SCAN,
    async (_event, params: VideoScanParams): Promise<VideoScanResult> => {
      if (!params || typeof params.rootDir !== 'string' || !params.rootDir) {
        return { ok: false, error: '参数无效' }
      }
      try {
        const result = await scanDirectory({
          rootDir: params.rootDir,
          extensions: params.extensions,
          maxFiles: params.maxFiles,
          includeHidden: params.includeHidden
        })
        mlog(
          'video-watermark',
          `扫描完成: ${result.files.length} 个视频, 耗时 ${result.elapsedMs}ms, truncated=${result.truncated}`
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
        merror('video-watermark', `扫描失败: ${(e as Error).message}`)
        return { ok: false, error: e instanceof Error ? e.message : String(e) }
      }
    }
  )

  // ─────────── ffmpeg 管理 ───────────
  ipcMain.handle(VIDEO_WATERMARK_IPC.FFMPEG_STATUS, async (): Promise<FfmpegActionResult> => {
    const cfg = readConfig()
    const status = await resolveFfmpegStatus(cfg.ffmpegPath)
    // 已保存的自定义路径失效：清掉，避免每次进页面都拿坏路径
    if (!status.ready && cfg.ffmpegPath) {
      mergeConfig({ ffmpegPath: undefined, ffmpegVersion: undefined, ffmpegSource: 'none' })
    }
    return { ok: status.ready, status }
  })

  ipcMain.handle(VIDEO_WATERMARK_IPC.FFMPEG_DOWNLOAD, async (): Promise<FfmpegActionResult> => {
    const result = await downloadFfmpeg({
      onProgress: (p) => sendToRenderer(VIDEO_WATERMARK_IPC.FFMPEG_PROGRESS, p)
    })
    if (result.ok) {
      mergeConfig({
        ffmpegPath: result.status.path,
        ffmpegVersion: result.status.version,
        ffmpegSource: 'downloaded'
      })
    }
    return result
  })

  ipcMain.handle(VIDEO_WATERMARK_IPC.FFMPEG_CANCEL_DOWNLOAD, (): { ok: boolean } => {
    return { ok: cancelFfmpegDownload() }
  })

  ipcMain.handle(
    VIDEO_WATERMARK_IPC.FFMPEG_SET_PATH,
    async (_event, params?: { path?: string }): Promise<FfmpegActionResult> => {
      const cfg = readConfig()
      let chosen = typeof params?.path === 'string' ? params.path.trim() : ''
      if (!chosen) {
        const picked = await pickFfmpegFile(cfg.ffmpegPath || defaultFfmpegDir())
        if (!picked) {
          return { ok: false, status: await resolveFfmpegStatus(cfg.ffmpegPath), error: '已取消' }
        }
        chosen = picked
      }

      const v = await validateFfmpegExe(chosen)
      if (!v.ok) {
        return {
          ok: false,
          status: await resolveFfmpegStatus(cfg.ffmpegPath),
          error: `所选文件不可用：${v.message}`
        }
      }

      mergeConfig({ ffmpegPath: chosen, ffmpegVersion: v.version, ffmpegSource: 'custom' })
      const status = await resolveFfmpegStatus(chosen)
      mlog('video-watermark', `已设置自定义 ffmpeg: ${chosen} (${v.version})`)
      return { ok: true, status }
    }
  )

  ipcMain.handle(
    VIDEO_WATERMARK_IPC.FFMPEG_DETECT_SYSTEM,
    async (): Promise<FfmpegActionResult> => {
      const result = await detectSystemFfmpeg()
      if (result.ok) {
        mergeConfig({
          ffmpegPath: result.status.path,
          ffmpegVersion: result.status.version,
          ffmpegSource: 'system'
        })
      }
      return result
    }
  )

  ipcMain.handle(VIDEO_WATERMARK_IPC.FFMPEG_CLEAR, async (): Promise<FfmpegActionResult> => {
    mergeConfig({ ffmpegPath: undefined, ffmpegVersion: undefined, ffmpegSource: 'none' })
    const status = await resolveFfmpegStatus()
    return { ok: status.ready, status }
  })

  // ─────────── 预览 ───────────
  ipcMain.handle(
    VIDEO_WATERMARK_IPC.PREVIEW,
    async (_event, params: VideoPreviewParams): Promise<VideoPreviewResult> => {
      if (!params || typeof params.sourcePath !== 'string' || !params.sourcePath) {
        return { ok: false, error: '参数无效' }
      }
      if (!existsSync(params.sourcePath)) return { ok: false, error: '文件不存在' }

      const cfg = readConfig()
      const status = await resolveFfmpegStatus(cfg.ffmpegPath)
      if (!status.ready) return { ok: false, error: status.message }

      const resolved = await resolvePrepared(params.presetId, params.textImages)
      if (!resolved) return { ok: false, error: '未找到所选水印预设' }
      if (resolved.prepared.length === 0) {
        return { ok: false, error: '该预设没有可绘制的水印内容' }
      }

      const probe = await probeVideo(status.path, params.sourcePath)
      if (!probe.ok) return { ok: false, error: probe.error }

      const padded = paddedSize(probe.width, probe.height)
      const move = params.move?.enabled ? params.move : undefined
      try {
        let overlayPng: string | undefined
        let movePngs: string[] | undefined
        if (move) {
          movePngs = await writeMovingPngs(resolved.prepared, `preview_${resolved.preset.id}`)
        } else {
          overlayPng = await writeOverlayPng(
            resolved.preset,
            resolved.prepared,
            padded.width,
            padded.height,
            join(ensureVideoTempDir(), `overlay_preview_${genId()}.png`)
          )
        }

        const frames = await extractPreviewFrames({
          ffmpegPath: status.path,
          inputPath: params.sourcePath,
          width: probe.width,
          height: probe.height,
          overlayPng,
          movePngs,
          move
        })
        if (!frames) return { ok: false, error: '抽帧失败，可能是视频编码不受支持' }
        return {
          ok: true,
          original: frames.original,
          watermarked: frames.watermarked,
          width: probe.width,
          height: probe.height,
          durationSec: probe.durationSec,
          isHdr: probe.isHdr
        }
      } catch (e) {
        merror('video-watermark', `预览失败: ${(e as Error).message}`)
        return { ok: false, error: e instanceof Error ? e.message : String(e) }
      }
    }
  )

  // ─────────── 批量应用 ───────────
  ipcMain.handle(
    VIDEO_WATERMARK_IPC.APPLY,
    async (_event, params: VideoApplyParams): Promise<VideoApplyResult> => {
      if (!params || !Array.isArray(params.items) || params.items.length === 0 || !params.output) {
        return failResult('参数无效')
      }

      const cfg = readConfig()
      const status = await resolveFfmpegStatus(cfg.ffmpegPath)
      if (!status.ready) return failResult(status.message, params.items.length)

      const resolved = await resolvePrepared(params.presetId, params.textImages)
      if (!resolved) return failResult('未找到所选水印预设', params.items.length)
      if (resolved.prepared.length === 0) {
        return failResult(
          '该预设没有可绘制的水印内容，请先到「水印管理」补充内容',
          params.items.length
        )
      }

      const diskError = await checkDiskSpace(params)
      if (diskError) return failResult(diskError, params.items.length)

      // 上一轮的中间产物先清掉，再建本轮的
      cleanVideoTemp()
      const move: MoveOptions | undefined = params.move?.enabled ? params.move : undefined
      let movingPngs: string[] | undefined
      if (move) movingPngs = await writeMovingPngs(resolved.prepared, `apply_${resolved.preset.id}`)

      const quality: VideoQuality = params.quality ?? 'medium'
      const token = newCancelToken()
      const total = params.items.length
      const items = params.items.map((item) => ({
        path: item.path,
        newName: toMp4Name(item.newName || basename(item.path))
      }))

      let processed = 0
      let successCount = 0
      let failedCount = 0
      let skippedCount = 0
      let lastPushAt = 0
      const warnings: string[] = []
      const overlayCache = new Map<string, string>()
      const probeCache = new Map<string, VideoProbe>()

      const emit = (currentPath: string, filePercent?: number): void => {
        const p: ApplyProgress = {
          done: processed,
          total,
          success: successCount,
          failed: failedCount,
          skipped: skippedCount,
          currentPath,
          cancelled: token.isCancelled,
          filePercent
        }
        sendToRenderer(VIDEO_WATERMARK_IPC.PROGRESS, p)
      }

      emit('')

      try {
        const outcome = await executeBatch({
          rootDir: params.rootDir,
          items,
          config: params.output,
          callbacks: {
            shouldCancel: () => token.isCancelled,
            onProgress: ({ done, ok, currentPath, skipped }) => {
              processed = done
              if (skipped) skippedCount++
              else if (ok) successCount++
              else failedCount++
              emit(currentPath, done === total ? undefined : 0)
            },
            /**
             * 关键：先转码到 `.wm-tmp.mp4`，成功后才替换目标。
             * 覆盖模式下 executeBatch 已经把源文件改名成目标，若让 ffmpeg 直写目标，
             * 中途失败/取消就会把原片截断。input 因此优先取仍存在的 src，否则取 target。
             */
            transform: async (target, src) => {
              const input = existsSync(src) ? src : target
              let probe = probeCache.get(input)
              if (!probe) {
                probe = await probeVideo(status.path, input)
                if (!probe.ok) throw new Error(probe.error || '无法读取视频信息')
                probeCache.set(input, probe)
              }

              const size = await stat(input).catch(() => null)
              if (size && size.size > MAX_VIDEO_BYTES) {
                throw new Error(`文件过大(${(size.size / 1073741824).toFixed(1)}GB)，已跳过`)
              }

              const padded = paddedSize(probe.width, probe.height)
              let overlayPng: string | undefined
              if (!move) {
                const key = `${padded.width}x${padded.height}`
                overlayPng = overlayCache.get(key)
                if (!overlayPng) {
                  overlayPng = await writeOverlayPng(
                    resolved.preset,
                    resolved.prepared,
                    padded.width,
                    padded.height,
                    join(ensureVideoTempDir(), `overlay_${resolved.preset.id}_${key}.png`)
                  )
                  overlayCache.set(key, overlayPng)
                }
              }

              const tmp = `${target}.wm-tmp.mp4`
              try {
                rmSync(tmp, { force: true })
              } catch {
                /* ignore */
              }

              const result = await applyWatermarkToVideo({
                ffmpegPath: status.path,
                inputPath: input,
                outputPath: tmp,
                quality,
                width: probe.width,
                height: probe.height,
                durationSec: probe.durationSec,
                overlayPng,
                movePngs: movingPngs,
                move,
                preferAacAudio: needsAacTranscode(probe.audioCodec),
                onPercent: (pct) => {
                  const now = Date.now()
                  if (now - lastPushAt < 500) return
                  lastPushAt = now
                  emit(input, Math.round(pct))
                },
                shouldCancel: () => token.isCancelled
              })

              if (!result.ok) {
                try {
                  rmSync(tmp, { force: true })
                } catch {
                  /* ignore */
                }
                throw new Error(result.cancelled ? '已取消' : result.error || '转码失败')
              }
              for (const w of result.warnings) {
                if (!warnings.includes(w)) warnings.push(w)
              }

              // 目标可能还是原文件的副本，先删再改名（Windows 上 rename 不能覆盖正在被占用的旧文件）
              try {
                if (existsSync(target)) rmSync(target, { force: true })
              } catch {
                /* ignore */
              }
              renameSync(tmp, target)
              mlog(
                'video-watermark',
                `完成: ${input} → ${target} (${padded.width}x${padded.height}, ${probe.durationSec.toFixed(1)}s)`
              )
            }
          }
        })

        const outputRoot =
          params.output.mode === 'newDir' ? (params.output.outputDir ?? '') : params.rootDir

        processed = total
        emit('')

        mlog(
          'video-watermark',
          `批量完成: 成功 ${outcome.success} / 失败 ${outcome.failed} / 跳过 ${outcome.skipped}`
        )
        if (warnings.length) mwarn('video-watermark', `音轨降级: ${warnings.join('；')}`)

        return {
          ok: true,
          total,
          success: outcome.success,
          failed: outcome.failed,
          skipped: outcome.skipped,
          outputRoot,
          errors: [
            ...outcome.errors,
            ...warnings.map((w) => ({ path: '', message: `提示：${w}` }))
          ],
          cancelled: token.isCancelled
        }
      } catch (e) {
        merror('video-watermark', `批量失败: ${(e as Error).message}`)
        return failResult(e instanceof Error ? e.message : String(e), total)
      } finally {
        clearCancelToken()
      }
    }
  )

  // ─────────── 取消 ───────────
  ipcMain.handle(VIDEO_WATERMARK_IPC.CANCEL, (): { ok: boolean } => {
    cancelCurrent()
    killActiveFfmpeg()
    return { ok: true }
  })

  // ─────────── 打开目录 / 定位文件 ───────────
  ipcMain.handle(
    VIDEO_WATERMARK_IPC.OPEN_FOLDER,
    async (_event, targetPath: string): Promise<void> => {
      if (typeof targetPath !== 'string' || !targetPath) return
      try {
        const st = await stat(targetPath)
        if (st.isDirectory()) await shell.openPath(targetPath)
        else shell.showItemInFolder(targetPath)
      } catch {
        /* ignore */
      }
    }
  )

  // ─────────── 配置 ───────────
  ipcMain.handle(VIDEO_WATERMARK_IPC.GET_CONFIG, (): VideoWatermarkConfig => readConfig())

  ipcMain.handle(
    VIDEO_WATERMARK_IPC.SET_CONFIG,
    (_event, config: VideoWatermarkConfig): { ok: boolean } => {
      try {
        mergeConfig(config ?? {})
        return { ok: true }
      } catch (e) {
        merror('video-watermark', `保存配置失败: ${(e as Error).message}`)
        return { ok: false }
      }
    }
  )
}
