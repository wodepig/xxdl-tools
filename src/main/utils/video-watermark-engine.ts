/**
 * 视频加水印引擎。
 *
 * 两条绘制路线：
 *  1. 静态水印：用 Jimp 在与视频帧同尺寸的透明画布上跑现有的
 *     drawTiled / drawSingle（与图片水印同一份几何逻辑），生成一张整帧 PNG，
 *     ffmpeg 用 `overlay=0:0` 逐帧贴上去；
 *  2. 移动水印：每个水印单独作为 overlay 输入，位置用 ffmpeg 表达式按时间 t 计算，
 *     多组用链式 overlay 并做相位错开。
 *
 * 视频探测复用 ffmpeg 自身（`-i` 的 stderr），不额外下载 ffprobe。
 */

import { spawn } from 'child_process'
import type { ChildProcess } from 'child_process'
import { Jimp } from 'jimp'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'fs'
import { dirname, join } from 'path'
import type { WatermarkPreset } from '../../shared/types/watermark'
import type { MoveOptions, VideoQuality } from '../../shared/types/video-watermark'
import { VIDEO_QUALITY_OPTIONS } from '../../shared/types/video-watermark'
import { drawSingle, drawTiled, ensureTempDir, genId } from './watermark-engine'
import type { PreparedSource } from './watermark-engine'
import { mlog, mwarn, merror } from './logger'

/** Jimp 实例类型（与 watermark-engine 保持同一套推导，避免 pnpm 双份类型） */
type JimpImage = Awaited<ReturnType<typeof Jimp.read>>

/** 视频探测结果 */
export interface VideoProbe {
  ok: boolean
  width: number
  height: number
  durationSec: number
  /** displaymatrix 记录的旋转角（0/90/-90/180），无则为 0 */
  rotation: number
  /** 10bit / HDR：输出会被降到 SDR */
  isHdr: boolean
  /** 音轨编码（如 aac / pcm_s16le），无音轨为空串 */
  audioCodec: string
  error?: string
}

interface RunResult {
  code: number | null
  stdout: string
  stderr: string
  error?: string
}

/** 视频临时目录：`{watermark-temp}/video/` */
export function ensureVideoTempDir(): string {
  const dir = join(ensureTempDir(), 'video')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

/** 清掉上次残留的预览/水印中间产物 */
export function cleanVideoTemp(): void {
  try {
    rmSync(ensureVideoTempDir(), { recursive: true, force: true })
  } catch {
    /* ignore */
  }
}

// ─────────────────────────── 探测 ───────────────────────────

/**
 * 读视频宽高/时长/旋转/HDR 标记。
 * `ffmpeg -i` 无输出文件时退出码为 1，这是预期行为，信息都在 stderr。
 */
export function probeVideo(ffmpegPath: string, videoPath: string): Promise<VideoProbe> {
  return new Promise((resolvePromise) => {
    const fail = (message: string): void =>
      resolvePromise({
        ok: false,
        width: 0,
        height: 0,
        durationSec: 0,
        rotation: 0,
        isHdr: false,
        audioCodec: '',
        error: message
      })

    let child: ChildProcess
    try {
      child = spawn(ffmpegPath, ['-hide_banner', '-i', videoPath], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      })
    } catch (e) {
      fail((e as Error).message)
      return
    }

    let stderr = ''
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      try {
        child.kill()
      } catch {
        /* ignore */
      }
      fail('探测视频信息超时')
    }, 20_000)

    child.stderr?.on('data', (d: Buffer) => {
      stderr += d.toString()
    })
    child.on('error', (e: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      fail(e.message)
    })
    child.on('close', () => {
      if (settled) return
      settled = true
      clearTimeout(timer)

      try {
        const durationMatch = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr)
        const durationSec = durationMatch
          ? Number(durationMatch[1]) * 3600 +
            Number(durationMatch[2]) * 60 +
            Number(durationMatch[3])
          : 0

        const videoLine = stderr
          .split(/\r?\n/)
          .find((line) => line.includes('Video:') && /\d{2,5}x\d{2,5}/.test(line))
        if (!videoLine) {
          fail('无法识别视频流（可能是音频文件或格式损坏）')
          return
        }
        const sizeMatch = /(\d{2,5})x(\d{2,5})/.exec(videoLine)
        if (!sizeMatch) {
          fail('无法解析视频分辨率')
          return
        }
        let width = Number(sizeMatch[1])
        let height = Number(sizeMatch[2])

        const rotationMatch = /rotation of\s*(-?\d+(?:\.\d+)?)\s*degrees/i.exec(stderr)
        const rotation = rotationMatch ? Math.round(Number(rotationMatch[1])) : 0
        // 转码默认 autorotate：竖屏片会被物理旋转，overlay 看到的是旋转后的尺寸
        if (Math.abs(rotation) % 180 === 90) {
          const tmp = width
          width = height
          height = tmp
        }

        const isHdr = /yuv420p10|yuv422p10|yuv444p10|bt2020|smpte2084|arib-std-b67|HDR/i.test(
          videoLine
        )

        const audioLine = stderr.split(/\r?\n/).find((line) => line.includes('Audio:'))
        const audioCodec = audioLine ? (/Audio:\s*([a-zA-Z0-9_]+)/.exec(audioLine)?.[1] ?? '') : ''

        resolvePromise({ ok: true, width, height, durationSec, rotation, isHdr, audioCodec })
      } catch (e) {
        fail(e instanceof Error ? e.message : String(e))
      }
    })
  })
}

/** 需要时把奇数宽高补成偶数（libx264 + yuv420p 的硬要求） */
export function paddedSize(width: number, height: number): { width: number; height: number } {
  return {
    width: width % 2 === 0 ? width : width + 1,
    height: height % 2 === 0 ? height : height + 1
  }
}

// ─────────────────────────── 水印 PNG ───────────────────────────

/** 新建一张全透明画布 */
function createTransparentCanvas(width: number, height: number): JimpImage {
  // 构造函数与 Jimp.read 在 pnpm 下解析到两份 @jimp/types，这里统一收口成同一个别名
  return new Jimp({ width, height, color: 0x00000000 }) as unknown as JimpImage
}

/**
 * 静态水印：把预设画到 `width × height` 的透明画布并落盘。
 * 平铺走 drawTiled（多组逐行循环），其余位置走 drawSingle（九宫格）。
 */
export async function writeOverlayPng(
  preset: WatermarkPreset,
  prepared: PreparedSource[],
  width: number,
  height: number,
  outPath: string
): Promise<string> {
  const canvas = createTransparentCanvas(width, height)
  if (prepared.length > 0) {
    if (preset.position === 'tile') {
      drawTiled(canvas, width, height, prepared)
    } else {
      drawSingle(canvas, width, height, preset.position, prepared[0])
    }
  }
  mkdirSync(dirname(outPath), { recursive: true })
  await canvas.write(outPath as unknown as `${string}.${string}`)
  return outPath
}

/** 移动水印：每组单独落盘成 PNG（旋转/透明度已在 prepared 里烘焙好） */
export async function writeMovingPngs(
  prepared: PreparedSource[],
  prefix: string
): Promise<string[]> {
  const dir = ensureVideoTempDir()
  const paths: string[] = []
  for (let i = 0; i < prepared.length; i++) {
    const path = join(dir, `${prefix}_${i}_${genId()}.png`)
    await prepared[i].image.write(path as unknown as `${string}.${string}`)
    paths.push(path)
  }
  return paths
}

// ─────────────────────────── 滤镜表达式 ───────────────────────────

/** 斜扫轨迹：跨多少趟完成一次全屏漂移（3 趟 = 每趟下移 1/3 屏高） */
const DRIFT_PASSES = 3

/**
 * 斜扫的漂移进度（0~1，到 1 后回绕）。
 * 与时间线性相关——运动过程中位置一直在变；组偏移按 index/count 均分，
 * 保证同屏各组始终处于不同高度/横向位置。
 */
function driftProgress(
  cycle: number,
  offset: number,
  slot?: { index: number; count: number }
): string {
  const shift = slot && slot.count > 0 ? (slot.index / slot.count).toFixed(4) : '0.0000'
  return `mod((t+${offset.toFixed(3)})/${cycle * DRIFT_PASSES}+${shift},1)`
}

/** 移动轨迹的 x/y 表达式（main_w/main_h 由 ffmpeg 提供，t 为秒） */
export function moveExpressions(
  trajectory: MoveOptions['trajectory'],
  cycleSec: number,
  phaseOffsetSec = 0,
  /** 斜扫轨迹需要知道自己是第几组、共几组（决定漂移相位，避免同屏重合） */
  slot?: { index: number; count: number }
): { x: string; y: string } {
  const cycle = Math.max(1, Number(cycleSec) || 8)
  const offset = Math.max(0, phaseOffsetSec)
  // p 在 [0,1) 内循环；单引号让 ffmpeg 的滤镜解析器把逗号当表达式内容
  const p = `mod(t+${offset.toFixed(3)},${cycle})/${cycle}`
  if (trajectory === 'horizontal') {
    return {
      x: `(main_w-overlay_w)*(1-abs(2*${p}-1))`,
      y: `(main_h-overlay_h)/2`
    }
  }
  if (trajectory === 'vertical') {
    return {
      x: `(main_w-overlay_w)/2`,
      y: `(main_h-overlay_h)*(1-abs(2*${p}-1))`
    }
  }
  if (trajectory === 'horizontalStagger') {
    // 水平斜扫：左右往返的同时高度持续下降（取模回绕到顶部），整体向下覆盖全屏
    return {
      x: `(main_w-overlay_w)*(1-abs(2*${p}-1))`,
      y: `(main_h-overlay_h)*${driftProgress(cycle, offset, slot)}`
    }
  }
  if (trajectory === 'verticalStagger') {
    // 垂直斜扫：上下往返的同时横向位置持续右移（取模回绕到左侧），整体向右覆盖全屏
    return {
      x: `(main_w-overlay_w)*${driftProgress(cycle, offset, slot)}`,
      y: `(main_h-overlay_h)*(1-abs(2*${p}-1))`
    }
  }
  // 对角线：左上 → 右下，扫完跳回起点
  return {
    x: `(main_w-overlay_w)*${p}`,
    y: `(main_h-overlay_h)*${p}`
  }
}

interface FilterPlan {
  /** -i 之后追加的贴图数量 */
  overlayCount: number
  /** -filter_complex 的内容 */
  filter: string
}

/** 组装滤镜链：先 pad（奇数尺寸）再 overlay */
export function buildFilter(params: {
  width: number
  height: number
  /** 静态整帧 PNG 模式 */
  staticOverlay?: boolean
  /** 移动模式：贴图数量 + 轨迹/周期 */
  move?: { count: number; trajectory: MoveOptions['trajectory']; cycleSec: number }
}): FilterPlan {
  const { width, height } = params
  const { width: pw, height: ph } = paddedSize(width, height)
  const needPad = pw !== width || ph !== height

  const base = needPad ? '[vpad]' : '[0:v]'
  const chains: string[] = []
  if (needPad) chains.push(`[0:v]pad=${pw}:${ph}:0:0:color=black[vpad]`)

  if (params.move && params.move.count > 0) {
    const { count, trajectory, cycleSec } = params.move
    const cycle = Math.max(1, cycleSec || 8)
    for (let i = 0; i < count; i++) {
      const phase = (cycle * i) / count
      const { x, y } = moveExpressions(trajectory, cycle, phase, { index: i, count })
      const prev = i === 0 ? base : `[vx${i - 1}]`
      const out = i === count - 1 ? '[vout]' : `[vx${i}]`
      chains.push(`${prev}[${i + 1}:v]overlay=x='${x}':y='${y}'${out}`)
    }
    return { overlayCount: count, filter: chains.join(';') }
  }

  // 静态：整帧透明 PNG 贴在 0:0
  chains.push(`${base}[1:v]overlay=0:0[vout]`)
  return { overlayCount: 1, filter: chains.join(';') }
}

// ─────────────────────────── 转码 ───────────────────────────

/** 当前正在跑的 ffmpeg，用于取消 */
let activeChild: ChildProcess | null = null
/** 外部主动 kill 时置位，让本次转码被识别成「已取消」而不是「编码失败」 */
let killRequested = false

/** 杀掉当前转码进程（Windows 下等同 TerminateProcess） */
export function killActiveFfmpeg(): boolean {
  if (!activeChild) return false
  killRequested = true
  try {
    activeChild.kill()
    return true
  } catch {
    return false
  }
}

export interface TranscodeOptions {
  ffmpegPath: string
  inputPath: string
  outputPath: string
  quality: VideoQuality
  width: number
  height: number
  durationSec: number
  /** 静态模式的整帧 PNG */
  overlayPng?: string
  /** 移动模式：每组的 PNG */
  movePngs?: string[]
  move?: MoveOptions
  /** 源音轨与 MP4 兼容性差（PCM/AC3 等）时，直接转 AAC 而不是先尝试 copy */
  preferAacAudio?: boolean
  onPercent?: (percent: number) => void
  shouldCancel?: () => boolean
}

export interface TranscodeResult {
  ok: boolean
  cancelled?: boolean
  error?: string
  warnings: string[]
}

/** 跑一次 ffmpeg，解析 -progress 的 out_time_us 回报单文件进度 */
function runFfmpeg(
  exe: string,
  args: string[],
  opts: { durationSec: number; onPercent?: (p: number) => void; shouldCancel?: () => boolean }
): Promise<RunResult & { cancelled: boolean }> {
  return new Promise((resolvePromise) => {
    let child: ChildProcess
    try {
      child = spawn(exe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (e) {
      resolvePromise({
        code: null,
        stdout: '',
        stderr: '',
        cancelled: false,
        error: (e as Error).message
      })
      return
    }

    activeChild = child
    killRequested = false
    let stdoutBuf = ''
    let stderr = ''
    let cancelled = false
    let settled = false

    const cancelTimer = setInterval(() => {
      if (opts.shouldCancel?.() && !cancelled) {
        cancelled = true
        try {
          child.kill()
        } catch {
          /* ignore */
        }
      }
    }, 300)

    const finish = (r: RunResult): void => {
      if (settled) return
      settled = true
      clearInterval(cancelTimer)
      if (activeChild === child) activeChild = null
      resolvePromise({ ...r, cancelled: cancelled || killRequested })
    }

    child.stdout?.on('data', (d: Buffer) => {
      stdoutBuf += d.toString()
      const lines = stdoutBuf.split(/\r?\n/)
      stdoutBuf = lines.pop() ?? ''
      for (const line of lines) {
        const eq = line.indexOf('=')
        if (eq <= 0) continue
        const key = line.slice(0, eq).trim()
        const value = line.slice(eq + 1).trim()
        if (key !== 'out_time_us' && key !== 'out_time_ms') continue
        const us = Number(value)
        if (!Number.isFinite(us) || us < 0) continue
        const percent =
          opts.durationSec > 0 ? Math.min(100, (us / 1_000_000 / opts.durationSec) * 100) : 0
        opts.onPercent?.(percent)
      }
    })

    // 只留尾部，避免长片把内存吃满
    child.stderr?.on('data', (d: Buffer) => {
      stderr = (stderr + d.toString()).slice(-8000)
    })

    child.on('error', (e: Error) => finish({ code: null, stdout: '', stderr, error: e.message }))
    child.on('close', (code: number | null) => finish({ code, stdout: '', stderr }))
  })
}

/** 音轨相关的报错才值得降级重试 */
function looksLikeAudioError(stderr: string): boolean {
  return /audio|pcm_|aac|mp3|ac3|dts|opus|vorbis|sample rate|channel|Could not find tag for codec/i.test(
    stderr
  )
}

const AUDIO_MODES = ['copy', 'aac', 'none'] as const

function buildTranscodeArgs(
  opts: TranscodeOptions,
  filter: string,
  overlayCount: number,
  audio: (typeof AUDIO_MODES)[number]
): string[] {
  const crf = VIDEO_QUALITY_OPTIONS.find((q) => q.value === opts.quality)?.crf ?? 23
  const inputs: string[] = []
  if (opts.movePngs?.length) {
    for (const p of opts.movePngs) inputs.push('-i', p)
  } else if (opts.overlayPng) {
    inputs.push('-i', opts.overlayPng)
  }
  if (overlayCount > 0 && inputs.length === 0) {
    throw new Error('缺少水印贴图')
  }

  const args = [
    '-y',
    '-hide_banner',
    '-nostdin',
    '-progress',
    'pipe:1',
    '-nostats',
    '-i',
    opts.inputPath,
    ...inputs,
    '-filter_complex',
    filter,
    '-map',
    '[vout]',
    '-map',
    '0:a?',
    '-c:v',
    'libx264',
    '-crf',
    String(crf),
    '-preset',
    'veryfast',
    '-pix_fmt',
    'yuv420p'
  ]

  if (audio === 'copy') args.push('-c:a', 'copy')
  else if (audio === 'aac') args.push('-c:a', 'aac', '-b:a', '192k')
  else args.push('-an')

  args.push('-movflags', '+faststart', opts.outputPath)
  return args
}

/**
 * 转码 + 打水印。
 *
 * 音轨三级回退：直接复制 → AAC 重编码 → 去掉音轨（仅在前一次失败且报错与音轨相关时降级）。
 */
export async function applyWatermarkToVideo(opts: TranscodeOptions): Promise<TranscodeResult> {
  const warnings: string[] = []
  const useMove = Boolean(opts.movePngs?.length && opts.move?.enabled)
  const plan = buildFilter({
    width: opts.width,
    height: opts.height,
    move: useMove
      ? {
          count: opts.movePngs!.length,
          trajectory: opts.move!.trajectory,
          cycleSec: opts.move!.cycleSec
        }
      : undefined
  })

  // 移动模式用多张 PNG，静态模式用一张整帧 PNG
  const taskOpts: TranscodeOptions = {
    ...opts,
    movePngs: useMove ? opts.movePngs : undefined,
    overlayPng: useMove ? undefined : opts.overlayPng
  }

  // PCM/AC3 这类音轨塞进 mp4 兼容性差，直接转 AAC；其余先尝试无损复制
  const modes = opts.preferAacAudio ? (['aac', 'none'] as const) : AUDIO_MODES
  if (opts.preferAacAudio) warnings.push('源音轨与 MP4 兼容性差，已转码为 AAC')

  let lastStderr = ''
  for (let i = 0; i < modes.length; i++) {
    const audio = modes[i]
    if (opts.shouldCancel?.()) return { ok: false, cancelled: true, warnings }

    let args: string[]
    try {
      args = buildTranscodeArgs(taskOpts, plan.filter, plan.overlayCount, audio)
    } catch (e) {
      return { ok: false, error: (e as Error).message, warnings }
    }

    const r = await runFfmpeg(opts.ffmpegPath, args, {
      durationSec: opts.durationSec,
      onPercent: opts.onPercent,
      shouldCancel: opts.shouldCancel
    })

    if (r.code === 0) return { ok: true, warnings }

    if (r.cancelled) {
      mlog('video-engine', '转码已取消')
      return { ok: false, cancelled: true, warnings }
    }

    lastStderr = r.stderr || r.error || ''
    merror('video-engine', `转码失败（audio=${audio}）: ${lastStderr.slice(-600)}`)

    if (audio === 'none') break
    if (audio === 'copy' && !looksLikeAudioError(lastStderr)) break
    if (audio === 'aac' && !looksLikeAudioError(lastStderr)) break
    warnings.push(
      audio === 'copy' ? '音轨无法直接复制，已改用 AAC 重新编码' : '音轨无法编码，已移除音轨'
    )
  }

  return {
    ok: false,
    error: lastStderr.slice(-600) || 'ffmpeg 转码失败',
    warnings
  }
}

// ─────────────────────────── 预览 ───────────────────────────

function readAsDataUrl(path: string): string {
  const buf = readFileSync(path)
  return `data:image/jpeg;base64,${buf.toString('base64')}`
}

/**
 * 抽一帧做对比预览。
 * `-ss` 放在 `-i` 之后（输出侧定位），移动水印才能落在轨迹中段；
 * 视频短于 atSec 时输出为空，回退到第 0 秒重试一次。
 */
export async function extractPreviewFrames(params: {
  ffmpegPath: string
  inputPath: string
  width: number
  height: number
  overlayPng?: string
  movePngs?: string[]
  move?: MoveOptions
  atSec?: number
}): Promise<{ original: string; watermarked: string } | null> {
  const dir = ensureVideoTempDir()
  const atSec = params.atSec ?? 1
  const useMove = Boolean(params.movePngs?.length && params.move?.enabled)

  const plan = buildFilter({
    width: params.width,
    height: params.height,
    move: useMove
      ? {
          count: params.movePngs!.length,
          trajectory: params.move!.trajectory,
          cycleSec: params.move!.cycleSec
        }
      : undefined
  })

  const runAt = async (sec: number): Promise<{ original: string; watermarked: string } | null> => {
    const originalPath = join(dir, `preview_orig_${genId()}.jpg`)
    const markedPath = join(dir, `preview_mark_${genId()}.jpg`)
    // -ss 做输出侧定位（放在所有 -i 之后）：保留原始时间戳，
    // 移动水印才会落在轨迹中段而不是起点；且绝不能放在两个 -i 中间，
    // 否则会被解析成第二个输入（水印 PNG）的输入选项，主视频根本没有被定位。
    const inputs = ['-y', '-hide_banner', '-nostdin', '-i', params.inputPath]
    const overlays: string[] = []
    if (useMove) {
      for (const p of params.movePngs!) overlays.push('-i', p)
    } else if (params.overlayPng) {
      overlays.push('-i', params.overlayPng)
    }

    try {
      const a = await runFfmpeg(
        params.ffmpegPath,
        [...inputs, '-ss', String(sec), '-frames:v', '1', '-q:v', '3', originalPath],
        { durationSec: 0 }
      )
      if (a.code !== 0) return null

      const b = await runFfmpeg(
        params.ffmpegPath,
        [
          ...inputs,
          ...overlays,
          '-filter_complex',
          plan.filter,
          '-map',
          '[vout]',
          '-ss',
          String(sec),
          '-frames:v',
          '1',
          '-q:v',
          '3',
          markedPath
        ],
        { durationSec: 0 }
      )
      if (b.code !== 0) return null

      if (!existsSync(originalPath) || !existsSync(markedPath)) return null
      return { original: readAsDataUrl(originalPath), watermarked: readAsDataUrl(markedPath) }
    } finally {
      try {
        rmSync(originalPath, { force: true })
        rmSync(markedPath, { force: true })
      } catch {
        /* ignore */
      }
    }
  }

  const first = await runAt(atSec)
  if (first) return first
  mwarn('video-engine', `抽帧失败（${atSec}s），回退到 0s 重试`)
  return await runAt(0)
}
