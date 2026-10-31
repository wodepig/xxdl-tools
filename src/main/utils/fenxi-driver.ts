/**
 * mysql2 驱动管理（分析云工具专用）
 *
 * 设计背景：mysql2 没有打进安装包（体积 + 并非每个用户都要连库），
 * 所以工具自己在首次使用时按需获取，三种途径：
 *   1. 自动下载：从 npm registry 拉 mysql2 及其运行时依赖的 tarball，解开到驱动目录；
 *   2. 指定 URL：把 registry 换成内网镜像 / 私有源（默认用国内镜像，下载更快）；
 *   3. 手动指定：指向任意一个已经放好 mysql2 的 node_modules 目录（比如公司内网共享目录）。
 *
 * 默认存放位置：{工具工作目录}/_driver/node_modules
 *
 * 关于依赖：mysql2 运行时依赖 denque / lru-cache / named-placeholders / seq-queue / sqlstring，
 * 所以下载不是「一个 tarball 就完事」，要按 package.json 的 dependencies 递归拉齐，
 * 全部平铺在同一个 node_modules 下（不需要嵌套解析）。
 */

import { app, net } from 'electron'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import type { FenxiDriverProgress, FenxiDriverStatus } from '../../shared/types/fenxi-tools'
import { extractTgz } from './tar'
import { pickVersion } from './fenxi-semver'
import { mlog, mwarn } from './logger'

const TAG = '[fenxi-driver]'

/** 默认 registry（国内镜像，比 npmjs 快很多） */
export const DEFAULT_REGISTRY = 'https://registry.npmmirror.com'

/** 递归下载的包数量上限，防呆（mysql2 实际 6 个左右） */
const MAX_PACKAGES = 40

/** 单个网络请求的超时（毫秒） */
const REQUEST_TIMEOUT = 30_000

/** 主进程里用来加载 CJS 模块的 require（基准路径放 app 目录，dev 与打包都可用） */
function appRequire(): NodeRequire {
  return createRequire(join(app.getAppPath(), 'package.json'))
}

// ─────────────────────────── 目录判定 ───────────────────────────

/**
 * 把一个用户给的目录规整成「node_modules 根目录」：
 *   - 目录里直接有 mysql2      -> 它本身就是 node_modules
 *   - 目录下有 node_modules/mysql2 -> 返回它的 node_modules
 *   - 都不是                    -> null
 */
export function normalizeDriverDir(input: string): string | null {
  if (!input) return null
  const dir = resolve(input)
  if (existsSync(join(dir, 'mysql2', 'package.json'))) return dir
  const nested = join(dir, 'node_modules')
  if (existsSync(join(nested, 'mysql2', 'package.json'))) return nested
  return null
}

/** 读取驱动状态 */
export function resolveDriverStatus(
  driverDir: string,
  defaultDir: string
): FenxiDriverStatus {
  const empty: FenxiDriverStatus = {
    ready: false,
    source: 'none',
    dir: driverDir || defaultDir,
    version: '',
    path: '',
    message: '驱动未就绪'
  }
  const dir = normalizeDriverDir(driverDir) ?? normalizeDriverDir(defaultDir)
  if (!dir) {
    empty.message = '未找到 mysql2 驱动，请先下载或手动指定目录'
    return empty
  }
  const pkgPath = join(dir, 'mysql2', 'package.json')
  let version = ''
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as { version?: string }
    version = typeof pkg.version === 'string' ? pkg.version : ''
  } catch {
    version = ''
  }
  const entry = join(dir, 'mysql2', 'promise.js')
  if (!existsSync(entry)) {
    return {
      ...empty,
      dir,
      version,
      path: join(dir, 'mysql2'),
      message: 'mysql2 目录缺少 promise.js，驱动不完整'
    }
  }
  return {
    ready: true,
    source: dir === resolve(defaultDir) ? 'downloaded' : 'custom',
    dir,
    version,
    path: join(dir, 'mysql2'),
    message: '驱动已就绪'
  }
}

/** 加载 mysql2 的 promise API；失败会抛出带人话的 Error */
export function loadMysqlPromise(driverDir: string): any {
  const entry = join(driverDir, 'mysql2', 'promise.js')
  if (!existsSync(entry)) {
    throw new Error(`驱动目录里没有 mysql2/promise.js：${entry}`)
  }
  try {
    const mod = appRequire()(entry) as any
    return mod?.default ?? mod
  } catch (e) {
    throw new Error(`加载 mysql2 失败：${(e as Error).message}`)
  }
}

// ─────────────────────────── registry 访问 ───────────────────────────

interface AbbreviatedPackument {
  'dist-tags'?: Record<string, string>
  versions?: Record<string, { name?: string; dist?: { tarball?: string }; dependencies?: Record<string, string> }>
}

/** 拉精简版 packument（只含各版本的 dist 与 dependencies，体积比完整版小一个量级） */
async function fetchPackument(registry: string, name: string): Promise<AbbreviatedPackument> {
  const url = `${registry.replace(/\/+$/, '')}/${encodeURIComponent(name).replace('%40', '@')}`
  const res = await net.fetch(url, {
    headers: { accept: 'application/vnd.npm.install-v1+json' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT)
  } as RequestInit)
  if (!res.ok) {
    throw new Error(`获取包信息失败（HTTP ${res.status}）：${name}`)
  }
  return (await res.json()) as AbbreviatedPackument
}

/** 下载 tarball */
async function fetchTarball(url: string): Promise<Buffer> {
  const res = await net.fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT) } as RequestInit)
  if (!res.ok) throw new Error(`下载失败（HTTP ${res.status}）：${url}`)
  const buf = await res.arrayBuffer()
  return Buffer.from(buf)
}

// ─────────────────────────── 下载 ───────────────────────────

export interface DownloadOptions {
  registry: string
  version: string
  dir: string
  onProgress?: (progress: FenxiDriverProgress) => void
}

/**
 * 下载 mysql2 及其依赖到 dir（node_modules 平铺）。
 * @returns 落地的包名与版本
 */
export async function downloadDriver(options: DownloadOptions): Promise<{ name: string; version: string }[]> {
  const registry = (options.registry || DEFAULT_REGISTRY).replace(/\/+$/, '')
  const dir = resolve(options.dir)
  mkdirSync(dir, { recursive: true })

  const report = (progress: FenxiDriverProgress): void => options.onProgress?.(progress)
  const queue: { name: string; range: string }[] = [{ name: 'mysql2', range: options.version || 'latest' }]
  const done = new Set<string>()
  const installed: { name: string; version: string }[] = []

  report({ phase: 'resolve', done: 0, total: 1, current: 'mysql2', message: '正在解析依赖' })

  while (queue.length > 0) {
    if (installed.length >= MAX_PACKAGES) {
      mwarn(TAG, `包数量达到上限 ${MAX_PACKAGES}，停止继续解析依赖`)
      break
    }
    const next = queue.shift()
    if (!next || done.has(next.name)) continue
    done.add(next.name)

    const targetDir = join(dir, next.name)
    const packument = await fetchPackument(registry, next.name)
    const versionList = Object.keys(packument.versions ?? {})
    if (versionList.length === 0) {
      throw new Error(`registry 里没有 ${next.name} 的任何版本：${registry}`)
    }
    const version = pickVersion(versionList, next.range, packument['dist-tags'])
    if (!version) throw new Error(`找不到满足 ${next.range} 的 ${next.name} 版本`)
    const meta = packument.versions?.[version]
    const tarball = meta?.dist?.tarball
    if (!tarball) throw new Error(`${next.name}@${version} 没有 tarball 地址`)

    report({
      phase: 'download',
      done: installed.length,
      total: Math.max(queue.length + installed.length + 1, installed.length + 1),
      current: `${next.name}@${version}`,
      message: `正在下载 ${next.name}@${version}`
    })
    mlog(TAG, `下载 ${next.name}@${version} <- ${tarball}`)
    const tgz = await fetchTarball(tarball)

    report({
      phase: 'extract',
      done: installed.length,
      total: Math.max(queue.length + installed.length + 1, installed.length + 1),
      current: `${next.name}@${version}`,
      message: `正在解压 ${next.name}@${version}`
    })
    extractTgz(tgz, targetDir, 1)
    installed.push({ name: next.name, version })

    // 把它的运行时依赖排进队列
    for (const [depName, depRange] of Object.entries(meta?.dependencies ?? {})) {
      if (done.has(depName)) continue
      queue.push({ name: depName, range: depRange })
    }
  }

  report({
    phase: 'done',
    done: installed.length,
    total: installed.length,
    current: 'mysql2',
    message: `已安装 ${installed.length} 个包`
  })
  return installed
}
