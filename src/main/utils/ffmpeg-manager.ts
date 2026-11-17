/**
 * ffmpeg 二进制管理（批量视频加水印专用）。
 *
 * 与 fenxi-tools 的 mysql2 一样，ffmpeg 不打进安装包：
 *   - 自动下载：拉 ffmpeg-static 的发行二进制（ffmpeg 6.1.1，单文件 gzip），
 *     经 npmmirror binaries 镜像，解压把 ffmpeg.exe 放到 `{数据根目录}/ffmpeg/`；
 *   - 手动指定：用户选自己机器上已有的 ffmpeg.exe；
 *   - 系统检测：`where ffmpeg` 找 PATH 里已装的版本（只作为候选，不自动采纳）。
 *
 * 下载走流式写入 + 字节进度，可取消；失败最多重试 3 次。
 */

import { dialog, net } from 'electron'
import { spawn } from 'child_process'
import {
  chmodSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'fs'
import { gunzipSync } from 'zlib'
import { join, normalize, resolve } from 'path'
import { getDataRootDir } from './paths'
import { mlog, mwarn, merror } from './logger'
import type {
  FfmpegActionResult,
  FfmpegDownloadProgress,
  FfmpegStatus
} from '../../shared/types/video-watermark'

const TAG = '[ffmpeg]'

/**
 * ffmpeg-static 的 npmmirror 二进制镜像（ffmpeg 6.1.1 官方构建，单文件 gzip）。
 * 官方源在 GitHub Releases，国内访问不稳；npmmirror 的 binaries 镜像同步了同名文件。
 */
const BINARIES_BASE = 'https://cdn.npmmirror.com/binaries/ffmpeg-static'
const RELEASE_TAG = 'b6.1.1'

/** 下载失败重试次数 */
const MAX_ATTEMPTS = 3

// ─────────────────────────── 路径 ───────────────────────────

/** ffmpeg 存放目录：`{数据根目录}/ffmpeg/` */
export function defaultFfmpegDir(): string {
  return join(getDataRootDir(), 'ffmpeg')
}

function binaryName(): string {
  return process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
}

/** 默认下载后的可执行文件路径 */
export function defaultFfmpegPath(): string {
  return join(defaultFfmpegDir(), binaryName())
}

/** 当前平台对应的 ffmpeg-static 二进制文件名（ffmpeg-{platform}-{arch}.gz） */
function platformGzName(): string {
  const supported: Record<string, string[]> = {
    darwin: ['x64', 'arm64'],
    linux: ['x64', 'ia32', 'arm64', 'arm'],
    win32: ['x64', 'ia32']
  }
  const list = supported[process.platform]
  const arch = list?.includes(process.arch) ? process.arch : 'x64'
  return `ffmpeg-${process.platform}-${arch}.gz`
}

/** 二进制下载地址 */
function downloadUrl(): string {
  return `${BINARIES_BASE}/${RELEASE_TAG}/${platformGzName()}`
}

function samePath(a: string, b: string): boolean {
  const na = normalize(resolve(a))
  const nb = normalize(resolve(b))
  return process.platform === 'win32' ? na.toLowerCase() === nb.toLowerCase() : na === nb
}

// ─────────────────────────── 子进程 ───────────────────────────

interface RunResult {
  code: number | null
  stdout: string
  stderr: string
  error?: string
}

/** 跑一个短命令并收输出；超时直接杀进程 */
function run(exePath: string, args: string[], timeoutMs = 10_000): Promise<RunResult> {
  return new Promise((resolvePromise) => {
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(exePath, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (e) {
      resolvePromise({ code: null, stdout: '', stderr: '', error: (e as Error).message })
      return
    }

    let stdout = ''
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
      resolvePromise({ code: null, stdout, stderr, error: '执行超时' })
    }, timeoutMs)

    child.stdout?.on('data', (d: Buffer) => {
      stdout += d.toString()
    })
    child.stderr?.on('data', (d: Buffer) => {
      stderr += d.toString()
    })
    child.on('error', (e: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolvePromise({ code: null, stdout, stderr, error: e.message })
    })
    child.on('close', (code: number | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolvePromise({ code, stdout, stderr })
    })
  })
}

/** 校验一个路径能否当 ffmpeg 用 */
export async function validateFfmpegExe(
  exePath: string
): Promise<{ ok: boolean; version: string; message: string }> {
  if (!exePath) return { ok: false, version: '', message: '未指定 ffmpeg 路径' }
  if (!existsSync(exePath)) return { ok: false, version: '', message: '文件不存在' }

  const r = await run(exePath, ['-version'])
  const text = `${r.stdout}\n${r.stderr}`
  const m = /ffmpeg version (\S+)/i.exec(text)
  if (!m) {
    return {
      ok: false,
      version: '',
      message: r.error ? `无法执行：${r.error}` : '不是有效的 ffmpeg 可执行文件'
    }
  }
  return { ok: true, version: m[1].replace(/^n/, ''), message: 'ffmpeg 可用' }
}

// ─────────────────────────── 状态 ───────────────────────────

function emptyStatus(message: string): FfmpegStatus {
  return { ready: false, source: 'none', path: '', version: '', message }
}

/**
 * 解析当前可用的 ffmpeg：
 * 自定义路径 → 下载目录 → 都不可用则报未就绪。
 * （系统 PATH 里的版本不会自动采纳，必须用户点「自动检测」显式确认。）
 */
export async function resolveFfmpegStatus(customPath?: string): Promise<FfmpegStatus> {
  const downloaded = defaultFfmpegPath()

  if (customPath && existsSync(customPath)) {
    const v = await validateFfmpegExe(customPath)
    if (v.ok) {
      return {
        ready: true,
        source: samePath(customPath, downloaded) ? 'downloaded' : 'custom',
        path: customPath,
        version: v.version,
        message: 'ffmpeg 已就绪'
      }
    }
    // 自定义路径失效：不静默回退，把原因带出去让用户重选
    mwarn(TAG, `自定义 ffmpeg 不可用: ${customPath} ——— ${v.message}`)
    return {
      ready: false,
      source: 'none',
      path: customPath,
      version: '',
      message: `已保存的 ffmpeg 路径不可用：${v.message}`
    }
  }

  if (existsSync(downloaded)) {
    const v = await validateFfmpegExe(downloaded)
    if (v.ok) {
      return {
        ready: true,
        source: 'downloaded',
        path: downloaded,
        version: v.version,
        message: 'ffmpeg 已就绪'
      }
    }
    return {
      ready: false,
      source: 'none',
      path: downloaded,
      version: '',
      message: `已下载的 ffmpeg 不可用：${v.message}（可重新下载）`
    }
  }

  return emptyStatus('尚未配置 ffmpeg，请自动下载或选择本机已有的 ffmpeg.exe')
}

/** 检测系统 PATH 里的 ffmpeg（仅候选，需用户确认后由 handler 持久化） */
export async function detectSystemFfmpeg(): Promise<FfmpegActionResult> {
  const finder = process.platform === 'win32' ? 'where' : 'which'
  const r = await run(finder, ['ffmpeg'])
  const first = r.stdout
    .split(/\r?\n/)
    .map((s) => s.trim())
    .find((s) => s.length > 0)
  if (!first) {
    return {
      ok: false,
      status: emptyStatus('系统 PATH 中没有找到 ffmpeg'),
      error: '未检测到系统已安装的 ffmpeg'
    }
  }
  const v = await validateFfmpegExe(first)
  if (!v.ok) {
    return {
      ok: false,
      status: emptyStatus(`检测到的 ffmpeg 不可用：${v.message}`),
      error: v.message
    }
  }
  return {
    ok: true,
    status: {
      ready: true,
      source: 'system',
      path: first,
      version: v.version,
      message: '已检测到系统 ffmpeg'
    }
  }
}

/** 弹框让用户选 ffmpeg.exe */
export async function pickFfmpegFile(defaultPath?: string): Promise<string | null> {
  const result = await dialog.showOpenDialog({
    title: '选择 ffmpeg 可执行文件',
    defaultPath: defaultPath || defaultFfmpegDir(),
    properties: ['openFile'],
    filters:
      process.platform === 'win32'
        ? [{ name: 'ffmpeg', extensions: ['exe'] }]
        : [{ name: '可执行文件', extensions: ['*'] }]
  })
  if (result.canceled || result.filePaths.length === 0) return null
  return result.filePaths[0]
}

// ─────────────────────────── 下载 ───────────────────────────

/** 当前下载的取消控制器 */
let activeAbort: AbortController | null = null
let downloading = false

export function isFfmpegDownloading(): boolean {
  return downloading
}

/** 取消下载；返回是否确实取消了一个进行中的任务 */
export function cancelFfmpegDownload(): boolean {
  if (!activeAbort) return false
  activeAbort.abort()
  return true
}

/** 清掉上次残留的 .part / .staging-* */
function cleanStale(dir: string): void {
  try {
    for (const name of readdirSync(dir)) {
      if (name.startsWith('.staging-') || name.endsWith('.part')) {
        rmSync(join(dir, name), { recursive: true, force: true })
      }
    }
  } catch {
    /* ignore */
  }
}

/** 流式下载到文件，按字节回报进度 */
async function downloadToFile(
  url: string,
  dest: string,
  signal: AbortSignal,
  onBytes: (received: number, total: number) => void
): Promise<void> {
  const res = await net.fetch(url, { signal } as RequestInit)
  if (!res.ok) throw new Error(`下载失败（HTTP ${res.status}）`)
  const total = Number(res.headers.get('content-length') || 0)
  const body = res.body
  if (!body) throw new Error('响应体为空，无法下载')

  const reader = body.getReader()
  const ws = createWriteStream(dest)
  let received = 0

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) {
        received += value.byteLength
        onBytes(received, total)
        if (!ws.write(Buffer.from(value))) {
          await new Promise<void>((r) => ws.once('drain', () => r()))
        }
      }
    }
  } finally {
    await new Promise<void>((r) => ws.end(() => r()))
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

/**
 * 下载 ffmpeg 到默认目录。
 * 成功后返回 ready 状态；取消 / 失败返回 ok:false + 原因。
 */
export async function downloadFfmpeg(options?: {
  onProgress?: (p: FfmpegDownloadProgress) => void
}): Promise<FfmpegActionResult> {
  if (downloading) {
    return {
      ok: false,
      status: await resolveFfmpegStatus(),
      error: '已有下载任务在进行中'
    }
  }

  const dir = defaultFfmpegDir()
  const target = defaultFfmpegPath()
  mkdirSync(dir, { recursive: true })
  cleanStale(dir)

  const report = (p: FfmpegDownloadProgress): void => {
    try {
      options?.onProgress?.(p)
    } catch {
      /* 推送失败不影响下载 */
    }
  }

  const controller = new AbortController()
  activeAbort = controller
  downloading = true

  const part = join(dir, 'ffmpeg.download.part')
  const staging = join(dir, `.staging-${Date.now().toString(36)}`)

  try {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        const url = downloadUrl()
        mlog(TAG, `开始下载 <- ${url}`)

        let lastPercent = -1
        await downloadToFile(url, part, controller.signal, (received, total) => {
          const percent = total > 0 ? Math.min(95, Math.round((received / total) * 100)) : 0
          if (percent === lastPercent) return
          lastPercent = percent
          report({
            phase: 'download',
            percent,
            received,
            total,
            message: `正在下载 ${(received / 1048576).toFixed(1)}MB${
              total > 0 ? ` / ${(total / 1048576).toFixed(1)}MB` : ''
            }`
          })
        })

        report({ phase: 'extract', percent: 95, received: 0, total: 0, message: '正在解压' })
        // ffmpeg-static 的发行格式是单文件 gzip（不是 tar），解出来就是可执行文件
        const stagedExe = staging
        writeFileSync(stagedExe, gunzipSync(readFileSync(part)))

        report({ phase: 'verify', percent: 98, received: 0, total: 0, message: '正在校验 ffmpeg' })
        const v = await validateFfmpegExe(stagedExe)
        if (!v.ok) throw new Error(`下载的 ffmpeg 无法运行：${v.message}`)

        if (existsSync(target)) rmSync(target, { force: true })
        renameSync(stagedExe, target)
        if (process.platform !== 'win32') {
          try {
            chmodSync(target, 0o755)
          } catch {
            /* 非关键 */
          }
        }

        report({ phase: 'done', percent: 100, received: 0, total: 0, message: 'ffmpeg 下载完成' })
        mlog(TAG, `ffmpeg 下载完成: ${target} (${v.version})`)

        return {
          ok: true,
          status: {
            ready: true,
            source: 'downloaded',
            path: target,
            version: v.version,
            message: 'ffmpeg 已就绪'
          }
        }
      } catch (e) {
        const aborted = controller.signal.aborted
        const message = e instanceof Error ? e.message : String(e)
        if (aborted) {
          mlog(TAG, '下载已取消')
          return {
            ok: false,
            status: await resolveFfmpegStatus(),
            error: '已取消下载'
          }
        }
        merror(TAG, `第 ${attempt}/${MAX_ATTEMPTS} 次下载失败: ${message}`)
        cleanStale(dir)
        if (attempt >= MAX_ATTEMPTS) {
          report({ phase: 'error', percent: 0, received: 0, total: 0, message })
          return {
            ok: false,
            status: emptyStatus(`下载失败：${message}`),
            error: message
          }
        }
        report({
          phase: 'download',
          percent: 0,
          received: 0,
          total: 0,
          message: `下载失败，${attempt} 秒后重试（${message}）`
        })
        await sleep(attempt * 1000)
      }
    }

    return { ok: false, status: emptyStatus('下载失败'), error: '下载失败' }
  } finally {
    activeAbort = null
    downloading = false
    try {
      rmSync(part, { force: true })
    } catch {
      /* ignore */
    }
    try {
      rmSync(staging, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
  }
}
