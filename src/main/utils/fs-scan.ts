import { readdir, stat } from 'fs/promises'
import { basename, dirname, extname, relative, sep } from 'path'
import type { ScanOptions, ScanResult, ScannedFile } from '../../shared/types/scan'
import { DEFAULT_EXCLUDE_DIRS, IMAGE_EXTS } from '../../shared/types/scan'
import { readImageSize } from './image-meta'
import { yieldToEventLoop } from './progress'
import { mlog } from './logger'

const IMAGE_EXT_SET = new Set<string>(IMAGE_EXTS)

function toPosix(p: string): string {
  return p.split(sep).join('/')
}

/**
 * 递归扫描目录。
 *
 * - 用 fs/promises 显式栈迭代，不做同步递归，避免阻塞主进程
 * - 两阶段：先 readdir(withFileTypes) 只收路径（省掉目录的 stat），再对文件批量 stat
 * - maxFiles / timeBudgetMs 双硬上限，触发即停止并标记 truncated
 */
export async function scanDirectory(options: ScanOptions): Promise<ScanResult> {
  const start = Date.now()
  const rootDir = options.rootDir
  const extSet =
    options.extensions && options.extensions.length > 0
      ? new Set(options.extensions.map((e) => e.toLowerCase().replace(/^\./, '')))
      : null
  const maxFiles = options.maxFiles ?? 5000
  const maxDepth = options.maxDepth ?? 64
  const includeHidden = options.includeHidden ?? false
  const excludeDirs = new Set(
    (options.excludeDirNames ?? DEFAULT_EXCLUDE_DIRS).map((d) => d.toLowerCase())
  )
  const deadline = start + (options.timeBudgetMs ?? 15000)
  const rootName = basename(rootDir) || rootDir

  // —— 阶段一：走目录树，只收集文件绝对路径 ——
  const raw: string[] = []
  const errors: string[] = []
  const stack: { dir: string; depth: number }[] = [{ dir: rootDir, depth: 0 }]
  let truncated = false
  let visited = 0

  while (stack.length > 0) {
    if (Date.now() > deadline) {
      truncated = true
      mlog('fs-scan', `阶段一超时中断（预算 ${options.timeBudgetMs ?? 15000}ms），已访问 ${visited} 个目录`)
      break
    }
    const { dir, depth } = stack.pop()!
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      if (errors.length < 20) errors.push(dir)
      continue
    }

    for (const entry of entries) {
      if (!includeHidden && entry.name.startsWith('.')) continue
      const abs = dir + sep + entry.name
      if (entry.isDirectory()) {
        if (depth + 1 <= maxDepth && !excludeDirs.has(entry.name.toLowerCase())) {
          stack.push({ dir: abs, depth: depth + 1 })
        }
      } else if (entry.isFile()) {
        if (raw.length >= maxFiles) {
          truncated = true
          break
        }
        raw.push(abs)
      }
    }

    // 每 8 个目录让出一次事件循环
    if (++visited % 8 === 0) await yieldToEventLoop()
    if (raw.length >= maxFiles) {
      truncated = true
      break
    }
  }

  mlog(
    'fs-scan',
    `阶段一遍历完成: 收集 ${raw.length} 个文件路径, 访问 ${visited} 个目录, 耗时 ${Date.now() - start}ms, 读取失败 ${errors.length} 个目录`
  )

  // —— 阶段二：批量 stat（并发 32），同时做扩展名过滤 ——
  const files: ScannedFile[] = []
  const tStat = Date.now()
  for (let i = 0; i < raw.length; i += 32) {
    if (Date.now() > deadline) {
      truncated = true
      mlog('fs-scan', `阶段二超时中断，已 stat ${i}/${raw.length} 个`)
      break
    }
    const chunk = raw.slice(i, i + 32)
    const stats = await Promise.all(chunk.map((p) => stat(p).catch(() => null)))
    chunk.forEach((abs, k) => {
      const st = stats[k]
      if (!st || !st.isFile()) {
        if (errors.length < 20) errors.push(abs)
        return
      }
      const ext = extname(abs).slice(1).toLowerCase()
      if (extSet && !extSet.has(ext)) return
      const rel = toPosix(relative(rootDir, abs))
      const relDir = dirname(rel)
      const dirRelPath = relDir === '.' || relDir === '' ? '' : relDir
      files.push({
        path: abs,
        relPath: rel,
        name: basename(abs),
        baseName: ext ? basename(abs, '.' + ext) : basename(abs),
        ext,
        dirPath: dirname(abs),
        dirName: dirRelPath === '' ? rootName : basename(dirname(abs)),
        dirRelPath,
        size: st.size,
        createdAt: st.birthtimeMs || st.ctimeMs || 0,
        modifiedAt: st.mtimeMs,
        width: null,
        height: null
      })
    })
  }

  mlog(
    'fs-scan',
    `阶段二 stat 完成: 保留 ${files.length}/${raw.length} 个文件（扩展名过滤后）, 耗时 ${Date.now() - tStat}ms`
  )

  // —— 阶段三：稳定排序（目录优先，再按文件名自然序）——
  files.sort((a, b) => {
    if (a.dirRelPath !== b.dirRelPath) {
      return a.dirRelPath.localeCompare(b.dirRelPath, undefined, {
        numeric: true,
        sensitivity: 'base'
      })
    }
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
  })

  // —— 阶段四：按需探测图片宽高（并发 8）——
  if (options.probeImageSize) {
    const targets = files.filter((f) => IMAGE_EXT_SET.has(f.ext))
    const tProbe = Date.now()
    for (let i = 0; i < targets.length; i += 8) {
      if (Date.now() > deadline) {
        truncated = true
        mlog('fs-scan', `阶段四超时中断，已探测 ${i}/${targets.length} 张图片`)
        break
      }
      const chunk = targets.slice(i, i + 8)
      const sizes = await Promise.all(chunk.map((f) => readImageSize(f.path)))
      chunk.forEach((f, k) => {
        const s = sizes[k]
        if (s) {
          f.width = s.width
          f.height = s.height
        }
      })
      await yieldToEventLoop()
    }
    mlog('fs-scan', `阶段四图片尺寸探测完成: ${targets.length} 张, 耗时 ${Date.now() - tProbe}ms`)
  }

  mlog(
    'fs-scan',
    `扫描结束: ${files.length} 个文件, 总耗时 ${Date.now() - start}ms, truncated=${truncated}`
  )
  return {
    rootDir,
    files,
    truncated,
    errors,
    elapsedMs: Date.now() - start
  }
}
