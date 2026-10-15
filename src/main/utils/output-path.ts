import { existsSync } from 'fs'
import { copyFile, mkdir, rename, rm } from 'fs/promises'
import { basename, dirname, join, relative } from 'path'
import type { ConflictPolicy, OutputConfig } from '../../shared/types/output'
import { mlog, merror } from './logger'

/** 单文件 IO 超过这个毫秒数就打一条告警，便于定位「卡在哪一个文件」 */
const SLOW_IO_MS = 1000
/** 冲突探测日志最多打多少条，避免大量同名时刷爆日志 */
const MAX_CONFLICT_LOGS = 20

let conflictLogCount = 0

/**
 * 慢操作看门狗：不打断实际操作，只在超过阈值时先打一条日志。
 * 这样「卡住了」时能立刻看到卡在哪个文件的哪一步。
 */
async function watchSlow<T>(label: string, detail: string, p: Promise<T>): Promise<T> {
  let slow = false
  const timer = setTimeout(() => {
    slow = true
    merror('output-path', `⚠ 卡住告警 ${label} 超过 ${SLOW_IO_MS}ms: ${detail}`)
  }, SLOW_IO_MS)
  const t = Date.now()
  try {
    return await p
  } finally {
    clearTimeout(timer)
    if (slow) mlog('output-path', `慢操作恢复 ${label} 耗时 ${Date.now() - t}ms: ${detail}`)
  }
}

/** Windows 路径大小写不敏感，比对时统一小写 */
function norm(p: string): string {
  return process.platform === 'win32' ? p.toLowerCase() : p
}

/** 在扩展名之前插入后缀：a.jpg + _copy → a_copy.jpg */
export function insertBeforeExt(name: string, suffix: string): string {
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return name + suffix
  return name.slice(0, dot) + suffix + name.slice(dot)
}

/** 按输出方式计算目标路径 */
export function resolveTargetPath(params: {
  sourcePath: string
  rootDir: string
  newName: string
  config: OutputConfig
}): string {
  const { sourcePath, rootDir, newName, config } = params
  if (config.mode === 'overwrite') {
    return join(dirname(sourcePath), newName)
  }
  if (config.mode === 'copy') {
    return join(dirname(sourcePath), insertBeforeExt(newName, config.copySuffix ?? '_copy'))
  }
  if (!config.outputDir) {
    throw new Error('缺少输出目录')
  }
  if (config.flatten) {
    return join(config.outputDir, newName)
  }
  const relDir = dirname(relative(rootDir, sourcePath))
  const sub = !relDir || relDir === '.' || relDir.startsWith('..') ? '' : relDir
  return join(config.outputDir, sub, newName)
}

/**
 * 冲突消解。used 记录本批次已占用的目标，
 * 用于捕捉「批内多对一」和 Windows 大小写同名（磁盘上还看不到）。
 * 返回 null 表示跳过。
 */
export async function ensureNoConflict(
  target: string,
  policy: ConflictPolicy,
  used: Set<string>
): Promise<string | null> {
  const key = norm(target)
  if (!existsSync(target) && !used.has(key)) {
    used.add(key)
    return target
  }
  if (conflictLogCount < MAX_CONFLICT_LOGS) {
    conflictLogCount++
    mlog(
      'output-path',
      `目标已占用: ${target} (磁盘存在=${existsSync(target)}, 批内已用=${used.has(key)}), 策略=${policy}`
    )
  }
  if (policy === 'overwrite') {
    used.add(key)
    return target
  }
  if (policy === 'skip') return null

  const dir = dirname(target)
  const nm = basename(target)
  const dot = nm.lastIndexOf('.')
  const stem = dot > 0 ? nm.slice(0, dot) : nm
  const ext = dot > 0 ? nm.slice(dot) : ''
  const t0 = Date.now()
  for (let i = 1; i < 100000; i++) {
    const candidate = join(dir, `${stem}_${i}${ext}`)
    const ck = norm(candidate)
    if (!existsSync(candidate) && !used.has(ck)) {
      used.add(ck)
      if (i > 50 || Date.now() - t0 > 200) {
        mlog('output-path', `冲突消解较慢: ${target} → ${candidate} (试了 ${i} 次, ${Date.now() - t0}ms)`)
      }
      return candidate
    }
  }
  merror('output-path', `冲突消解失败，候选耗尽: ${target}`)
  return null
}

export async function ensureDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true })
}

/** rename 跨盘（EXDEV）时回退为 copy + 删除 */
async function renameOrCopy(src: string, target: string): Promise<void> {
  try {
    await rename(src, target)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EXDEV') {
      await copyFile(src, target)
      await rm(src, { force: true })
    } else {
      throw e
    }
  }
}

/** 执行计划中的一项 */
interface PlanItem {
  src: string
  target: string | null
}

export interface BatchCallbacks {
  onProgress: (p: {
    done: number
    ok: boolean
    currentPath: string
    skipped?: boolean
    err?: string
  }) => void
  shouldCancel: () => boolean
  /** 落盘前对每个目标做一次转换（水印工具用：先复制再打水印） */
  transform?: (target: string, src: string) => Promise<void>
}

export interface BatchOutcome {
  success: number
  failed: number
  skipped: number
  errors: { path: string; message: string }[]
}

/**
 * 批量执行输出。
 *
 * 关键点：覆盖模式下的顺序陷阱（a→b 且 b→c，先做第一步会毁掉 b）。
 * 检测到目标落在「本批次其它源文件」路径上时，走两阶段：
 * 先把所有源文件改名为临时名，再改成最终名。
 */
export async function executeBatch(params: {
  rootDir: string
  items: { path: string; newName: string }[]
  config: OutputConfig
  callbacks: BatchCallbacks
}): Promise<BatchOutcome> {
  const { rootDir, items, config, callbacks } = params
  const { onProgress, shouldCancel, transform } = callbacks
  const used = new Set<string>()
  const outcome: BatchOutcome = { success: 0, failed: 0, skipped: 0, errors: [] }
  let done = 0
  conflictLogCount = 0
  const t0 = Date.now()
  // 本批次的源文件集合：目标是其中之一时说明会先被移走，不算冲突
  const srcSet = new Set(items.map((i) => norm(i.path)))

  mlog(
    'output-path',
    `开始批量执行: ${items.length} 项 | mode=${config.mode} | onConflict=${config.onConflict} | flatten=${!!config.flatten} | outputDir=${config.outputDir ?? '(未设置)'} | rootDir=${rootDir}`
  )

  // —— 1) 解析全部目标 ——
  const tPlan = Date.now()
  const plan: PlanItem[] = []
  for (const item of items) {
    const target = resolveTargetPath({
      sourcePath: item.path,
      rootDir,
      newName: item.newName,
      config
    })
    if (norm(target) === norm(item.path)) {
      // 原地覆盖：无 transform 时视为「无变化」跳过；有 transform 时原地处理
      plan.push({ src: item.path, target: transform ? item.path : null })
      continue
    }
    if (srcSet.has(norm(target))) {
      // 目标将被本批次先移走（走两阶段），直接采用，不做冲突改名
      plan.push({ src: item.path, target })
      continue
    }
    plan.push({
      src: item.path,
      target: await ensureNoConflict(target, config.onConflict, used)
    })
  }
  const skipCount = plan.filter((p) => p.target === null).length
  mlog(
    'output-path',
    `目标解析完成: ${plan.length} 项, 耗时 ${Date.now() - tPlan}ms, 无变化跳过 ${skipCount} 项`
  )
  plan.slice(0, 5).forEach((p, i) => {
    mlog('output-path', `  样例[${i}] ${p.src} → ${p.target ?? '(跳过)'}`)
  })

  // —— 2) 是否需要两阶段 ——
  const twoPhase = plan.some(
    (p) => p.target != null && norm(p.target) !== norm(p.src) && srcSet.has(norm(p.target))
  )

  const finish = (ok: boolean, src: string, skipped = false, err?: string): void => {
    done++
    if (skipped) outcome.skipped++
    else if (ok) outcome.success++
    else {
      outcome.failed++
      if (err) {
        if (outcome.errors.length < 50) outcome.errors.push({ path: src, message: err })
        if (outcome.failed <= 10) merror('output-path', `失败: ${src} ——— ${err}`)
      }
    }
    onProgress({ done, ok, currentPath: src, skipped, err })
  }

  if (twoPhase) {
    mlog('output-path', `检测到目标与本批次源文件重叠，走两阶段（${plan.length} 项）`)
    const r = await runTwoPhase(plan, { config, shouldCancel, transform, finish, outcome })
    mlog(
      'output-path',
      `两阶段结束: 成功 ${r.success} / 失败 ${r.failed} / 跳过 ${r.skipped}, 耗时 ${Date.now() - t0}ms`
    )
    return r
  }

  for (const p of plan) {
    if (shouldCancel()) {
      mlog('output-path', `收到取消请求，在第 ${done}/${plan.length} 项停止`)
      break
    }
    if (!p.target) {
      finish(true, p.src, true)
      continue
    }
    try {
      if (config.mode === 'overwrite') {
        await watchSlow('rename', `${p.src} → ${p.target}`, renameOrCopy(p.src, p.target))
        if (transform) {
          await watchSlow('transform', p.target, transform(p.target, p.src))
        }
      } else {
        await watchSlow('mkdir', dirname(p.target), ensureDir(dirname(p.target)))
        await watchSlow('copyFile', `${p.src} → ${p.target}`, copyFile(p.src, p.target))
        if (transform) {
          await watchSlow('transform', p.target, transform(p.target, p.src))
        }
      }
      finish(true, p.src)
    } catch (e) {
      finish(false, p.src, false, e instanceof Error ? e.message : String(e))
    }
    if (done % 100 === 0) {
      mlog(
        'output-path',
        `进度 ${done}/${plan.length} (成功 ${outcome.success} 失败 ${outcome.failed} 跳过 ${outcome.skipped}), 累计 ${Date.now() - t0}ms`
      )
    }
    if (done % 16 === 0) await new Promise((r) => setImmediate(r))
  }
  mlog(
    'output-path',
    `批量执行结束: 成功 ${outcome.success} / 失败 ${outcome.failed} / 跳过 ${outcome.skipped}, 耗时 ${Date.now() - t0}ms`
  )
  return outcome
}

/** 两阶段：先全部改成临时名，再改成最终名 */
async function runTwoPhase(
  plan: PlanItem[],
  ctx: {
    config: OutputConfig
    shouldCancel: () => boolean
    transform?: (target: string, src: string) => Promise<void>
    finish: (ok: boolean, src: string, skipped?: boolean, err?: string) => void
    outcome: BatchOutcome
  }
): Promise<BatchOutcome> {
  const { config, shouldCancel, transform, finish, outcome } = ctx
  const batchId = Date.now().toString(36)
  const staged: { tmp: string; src: string; target: string | null }[] = []
  const t0 = Date.now()

  mlog('output-path', `两阶段启动: ${plan.length} 项, batchId=${batchId}`)

  // 阶段一：源文件 → 同目录临时名
  for (let i = 0; i < plan.length; i++) {
    const p = plan[i]
    if (!p.target) continue
    const tmp = join(dirname(p.src), `.xxdl-tmp-${batchId}-${i}`)
    try {
      await watchSlow('阶段一rename', `${p.src} → ${tmp}`, rename(p.src, tmp))
      staged.push({ tmp, src: p.src, target: p.target })
    } catch (e) {
      merror('output-path', `阶段一失败: ${p.src} → ${tmp} ——— ${e instanceof Error ? e.message : String(e)}`)
      finish(false, p.src, false, e instanceof Error ? e.message : String(e))
    }
  }
  mlog('output-path', `阶段一完成: 暂存 ${staged.length} 项, 耗时 ${Date.now() - t0}ms`)

  // 阶段二：临时名 → 最终目标
  for (const s of staged) {
    if (shouldCancel()) {
      mlog('output-path', '两阶段收到取消请求')
      break
    }
    if (!s.target) {
      finish(true, s.src, true)
      continue
    }
    try {
      if (config.mode === 'overwrite') {
        await watchSlow('阶段二rename', `${s.tmp} → ${s.target}`, renameOrCopy(s.tmp, s.target))
      } else {
        await watchSlow('mkdir', dirname(s.target), ensureDir(dirname(s.target)))
        await watchSlow('阶段二copy', `${s.tmp} → ${s.target}`, copyFile(s.tmp, s.target))
      }
      if (transform) {
        await watchSlow('transform', s.target, transform(s.target, s.src))
      }
      finish(true, s.src)
    } catch (e) {
      // 尽力回滚到原名
      try {
        await rename(s.tmp, s.src)
      } catch {
        /* 尽力而为 */
      }
      finish(false, s.src, false, e instanceof Error ? e.message : String(e))
    }
    if ((outcome.success + outcome.failed + outcome.skipped) % 16 === 0) {
      await new Promise((r) => setImmediate(r))
    }
  }
  return outcome
}
