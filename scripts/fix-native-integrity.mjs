#!/usr/bin/env node
/**
 * 修复「原生二进制带了低完整性级别(Low IL)标签」导致的 dev 启动失败
 * ---------------------------------------------------------------
 * 典型报错：
 *   X [ERROR] Failed to write to output file: open
 *     ...\deps_temp_xxxx\vue.js: Access is denied.
 *   Error: Error during dependency optimization: ...
 *   ELIFECYCLE  Command failed with exit code 1.
 *
 * 根因：esbuild.exe 被打了「Mandatory Label\Low Mandatory Level」标签后，
 *   它启动出来的进程是 Low 完整性进程；而项目目录是 Medium 完整性，按 Windows 的
 *   「禁止向上写(no-write-up)」规则，Low 进程写不了项目里的任何文件 ——
 *   于是 esbuild 连预构建输出文件都创建不了，全部 Access is denied。
 *   标签通常是在低完整性沙箱里跑 pnpm install（或被安全软件打标）时留下的。
 *   pnpm 的 node_modules 是硬链接到 store 的，标签跟着 inode 走，所以 store 里的实体
 *   文件一旦带标签，所有引用它的项目都会中招（--store 用来清 store 里的存量）。
 *
 * 修复：icacls <二进制> /setintegritylevel medium
 *
 * 幂等：没有 Low 标签时什么都不做（静默、退出码 0），可以放进 predev / prebuild / postinstall。
 * 非 Windows 直接跳过。
 *
 * 用法：
 *   node scripts/fix-native-integrity.mjs            检查并修复 node_modules
 *   node scripts/fix-native-integrity.mjs --check    只检查不改（发现问题时退出码 1）
 *   node scripts/fix-native-integrity.mjs --store    连 pnpm store 一起检查并修复
 */
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'
import { existsSync, readdirSync, realpathSync } from 'node:fs'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const nodeModules = join(projectRoot, 'node_modules')
const checkOnly = process.argv.includes('--check')
const withStore = process.argv.includes('--store')

/**
 * 只处理 exe：完整性标签影响的是「新进程的 IL」。
 * *.node / *.dll 是被加载进已经跑起来的宿主进程，标签不会改变宿主进程的完整性级别。
 */
const EXE_EXT = '.exe'

const run = (cmd, args, opts = {}) =>
  spawnSync(cmd, args, {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
    ...opts
  })

/** node_modules 下的所有 .exe（用 dir /s 枚举，比 JS 递归快得多） */
function listNodeModulesBinaries() {
  const res = run('cmd.exe', ['/c', 'dir', '/b', '/s', '*.exe'], { cwd: nodeModules })
  const paths = (res.stdout || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && s.toLowerCase().endsWith(EXE_EXT))
  if (paths.length > 0) return paths

  // 兜底：dir 不可用时退回 fs 递归
  const out = []
  const walk = (dir) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.name.toLowerCase().endsWith(EXE_EXT)) out.push(full)
    }
  }
  walk(nodeModules)
  return out
}

/** pnpm store 里的可执行实体文件（内容寻址文件名没有扩展名，靠 -exec 后缀识别） */
function listStoreBinaries() {
  // pnpm 在 Windows 上是 .cmd 垫片，用 cmd /c 调，避免 shell:true 的转义问题
  const res = run('cmd.exe', ['/c', 'pnpm store path'], { cwd: projectRoot })
  const storePath = (res.stdout || '').trim().split(/\r?\n/).pop()
  if (!storePath || !existsSync(storePath)) {
    console.warn('[integrity] 拿不到 pnpm store 路径，跳过 store 检查')
    return []
  }

  const out = []
  const walk = (dir) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.name.toLowerCase().endsWith('-exec')) out.push(full)
    }
  }
  walk(join(storePath, 'files'))
  return out
}

/**
 * pnpm 的 node_modules 里有 junction，同一个文件可能出现多次；
 * store 里同一个文件也可能被多处硬链接。按真实路径去重，避免重复检查/重复报错。
 */
function dedupe(paths) {
  const seen = new Set()
  const out = []
  for (const path of paths) {
    let real = path
    try {
      real = realpathSync.native(path)
    } catch {
      // 解析不了就按原路径处理
    }
    const key = real.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(real)
  }
  return out
}

/** 查单个文件的完整性标签（icacls 一次只能查一个文件名，用并发压开销） */
function hasLowIntegrity(file) {
  return new Promise((resolvePromise) => {
    const child = spawn('icacls.exe', [file], { windowsHide: true })
    let out = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => (out += chunk))
    child.on('error', () => resolvePromise(false))
    child.on('close', () => resolvePromise(/Low Mandatory/i.test(out)))
  })
}

async function findLowIntegrity(paths, concurrency = 24) {
  const low = []
  let cursor = 0
  const worker = async () => {
    while (cursor < paths.length) {
      const file = paths[cursor++]
      if (await hasLowIntegrity(file)) low.push(file)
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, paths.length) }, worker))
  return low
}

/** 把完整性级别改回 medium；返回修不掉的条目 */
function repair(paths) {
  const failed = []
  for (const file of paths) {
    const res = run('icacls.exe', [file, '/setintegritylevel', 'medium'])
    if (res.status !== 0) failed.push({ file, status: res.status })
  }
  return failed
}

async function main() {
  if (process.platform !== 'win32') return 0

  const collected = []
  if (existsSync(nodeModules)) collected.push(...listNodeModulesBinaries())
  if (withStore) collected.push(...listStoreBinaries())

  const binaries = dedupe(collected)
  if (binaries.length === 0) return 0

  const low = await findLowIntegrity(binaries)
  if (low.length === 0) return 0

  if (checkOnly) {
    console.error(
      `[integrity] 发现 ${low.length} 个带 Low 完整性标签的二进制（会让 dev 报 Access is denied）：`
    )
    for (const file of low) console.error(`  ${file}`)
    console.error('[integrity] 运行 node scripts/fix-native-integrity.mjs 修复')
    return 1
  }

  const failed = repair(low)
  const failedPaths = new Set(failed.map((entry) => entry.file))
  const fixedFiles = low.filter((file) => !failedPaths.has(file))
  if (fixedFiles.length > 0) {
    console.log(`[integrity] 已把 ${fixedFiles.length} 个二进制的完整性级别改回 medium：`)
    for (const file of fixedFiles) console.log(`  ${file}`)
  }
  if (failed.length > 0) {
    for (const { file, status } of failed) {
      console.warn(`  [!!] 修复失败(icacls 退出码 ${status}): ${file}`)
    }
    console.warn('  [!!] SACL 改不动时，删掉这些文件重新 pnpm install 也能修好')
    return 1
  }
  return 0
}

process.exit(await main())
