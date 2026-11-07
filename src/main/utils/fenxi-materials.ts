/**
 * 分析云工具：素材目录与 req.json 的核心逻辑（纯函数，不碰 IPC / 不碰数据库）
 *
 * 这一层是把 docs/分析云工具 下的两个示例脚本重写后的产物：
 *   - 新建素材目录.ts      -> parseList / createMaterialDirs
 *   - seentao-materials.ts -> scanMaterials / queryParamOf / transformReq / outputSummary
 *
 * 之所以全部写成「传入路径、返回结果」的纯函数：
 *   1) 主进程 handler 只负责编排，业务规则集中在这里，改一处两边一致；
 *   2) 可以脱离 Electron 用断言脚本直接验证（见验证脚本）。
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, copyFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import type {
  FenxiCleanParams,
  FenxiCleanResult,
  FenxiCleanTarget,
  FenxiCreateFailure,
  FenxiCreateResult,
  FenxiListEntry,
  FenxiMaterial,
  FenxiSummaryMatchMode,
  FenxiSummaryRow,
  FenxiSummaryResult
} from '../../shared/types/fenxi-tools'

// ─────────────────────────── 约定 ───────────────────────────

/** 素材文件名 */
export const REQ_FILE = 'req.json'
/** 汇总输出目录名 */
export const RESULT_DIR = 'result'

/** 永远不当作素材目录的目录名 */
export const SKIP_DIRS = new Set(['node_modules', RESULT_DIR, '_driver', '.git', '.idea', '.vscode'])

/**
 * 目录名非法字符：Windows 文件名禁用字符 + 「.」
 * （「.」被禁是因为汇总时目录名要按 . 切段取查询参数，允许它会让规则产生歧义）
 */
const ILLEGAL_CHARS = /[/\\:*?"<>|.]|^\s+|\s+$/

/** 查询条件：普通任务（11）+ 扩展任务（999） */
export const TASK_TYPES = ['11', '999'] as const

/** 业务表（库名来自 .env 的 DB_NAME，默认 xxdl_finance） */
export const TASK_TABLE = 'seentao_course_task'
export const DEFAULT_DB_NAME = 'xxdl_finance'

/** 结果名取自哪一列 */
export const RESULT_NAME_COLUMN = 'task_id'

/** 查不到结果时的占位结果名 */
export const NOT_FOUND = '未找到'

/**
 * 查询参数的匹配条件：
 *   exact -> task_name = 值
 *   fuzzy -> task_name LIKE %值%，值里的 % _ \ 转义成字面量
 */
export function taskQueryOf(
  queryParam: string,
  mode: FenxiSummaryMatchMode = 'exact'
): { operator: '=' | 'LIKE'; value: string } {
  if (mode !== 'fuzzy') return { operator: '=', value: queryParam }
  const escaped = queryParam.replace(/[\\%_]/g, (ch) => `\\${ch}`)
  return { operator: 'LIKE', value: `%${escaped}%` }
}

/** 目录名分隔符与取段下标 */
const DIR_SEPARATOR = '.'
const DIR_PARAM_INDEX = 1

/** 全局文本替换表（纯字面量替换，区分大小写，占位符的大括号原样保留） */
export const TEXT_REPLACEMENTS: { from: string; to: string }[] = [
  { from: '数据集ID', to: '{{datasetId}}' },
  { from: '数据集PUID', to: '{{datasetPuid}}' },
  { from: '故事板id', to: '{{storyboardId}}' },
  { from: '相对23年6月的年份数字', to: '{{relativeMonthFrom2023June}}' },
  { from: '相对23年9月的年份数字', to: '{{relativeMonthFrom2023Sep}}' }
]

/** JSON 层替换的目标字段名 */
const STORY_UID_KEY = 'storyUid'
const STORY_UID_VALUE = '{{storyboardId}}'
const BQC_TABLE_PATH = ['dataviewDsModel', 'bqcTable'] as const
const BQC_DATASET_ID_KEYS = ['id', 'code'] as const
const BQC_DATASET_ID_VALUE = '{{datasetId}}'
const BQC_PARENT_ID_KEY = 'parentId'
const BQC_PARENT_ID_VALUE = '{{datasetPuid}}'
const UID_KEY = 'uid'
const DATAVIEW_OBJS_KEY = 'dataviewObjs'

// ─────────────────────────── 步骤 3：清单解析与建目录 ───────────────────────────

/**
 * 解析清单数组。
 * 合法形态：[{ "<id>": "<中文名>" }, ...]，每个对象恰好一个键。
 * 已存在 req.json 的目录标记为 exists（默认不覆盖，由 force 决定）。
 */
export function parseList(raw: unknown, workDir: string): FenxiListEntry[] {
  const entries: FenxiListEntry[] = []
  if (!Array.isArray(raw)) return entries

  const seenName = new Map<string, string>()
  const seenId = new Map<string, string>()

  for (const item of raw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      entries.push({ id: '', name: '', status: 'invalid', message: '必须是对象' })
      continue
    }
    const keys = Object.keys(item as object)
    if (keys.length !== 1) {
      entries.push({
        id: '',
        name: '',
        status: 'invalid',
        message: `对象里必须恰好有一个键（当前 ${keys.length} 个）`
      })
      continue
    }
    const id = keys[0]
    const rawName = (item as Record<string, unknown>)[id]
    if (typeof rawName !== 'string' || rawName.trim() === '') {
      entries.push({ id, name: '', status: 'invalid', message: 'value（中文名）必须是非空字符串' })
      continue
    }
    const name = rawName.trim()

    if (ILLEGAL_CHARS.test(name)) {
      entries.push({
        id,
        name,
        status: 'invalid',
        message: '中文名含非法字符（Windows 禁用字符或「.」）'
      })
      continue
    }
    if (SKIP_DIRS.has(name)) {
      entries.push({ id, name, status: 'reserved', message: `「${name}」是保留目录名` })
      continue
    }
    const prevIdByName = seenName.get(name)
    if (prevIdByName !== undefined) {
      entries.push({
        id,
        name,
        status: 'duplicate',
        message: prevIdByName === id ? '清单里重复出现，已去重' : `中文名重复，先出现的是 id=${prevIdByName}`
      })
      continue
    }
    const prevNameById = seenId.get(id)
    if (prevNameById !== undefined) {
      entries.push({
        id,
        name,
        status: 'duplicate',
        message: `id 重复，先出现的是「${prevNameById}」`
      })
      continue
    }
    seenName.set(name, id)
    seenId.set(id, name)

    const exists = existsSync(join(workDir, name, REQ_FILE))
    entries.push({ id, name, status: exists ? 'exists' : 'new', message: exists ? '已存在 req.json' : '' })
  }

  return entries
}

/** 只保留可以落盘的条目（new / exists） */
export function actionableEntries(entries: FenxiListEntry[]): FenxiListEntry[] {
  return entries.filter((e) => e.status === 'new' || e.status === 'exists')
}

/**
 * 按清单创建素材目录与 req.json。
 * @param force 已存在 req.json 时是否覆盖
 */
export function createMaterialDirs(
  workDir: string,
  entries: FenxiListEntry[],
  force: boolean
): FenxiCreateResult {
  const result: FenxiCreateResult = { created: 0, skipped: 0, failed: [], dirs: [] }
  mkdirSync(workDir, { recursive: true })

  for (const entry of entries) {
    if (entry.status !== 'new' && entry.status !== 'exists') continue
    const dir = join(workDir, entry.name)
    const reqPath = join(dir, REQ_FILE)

    if (entry.status === 'exists' && !force) {
      result.skipped += 1
      continue
    }
    try {
      mkdirSync(dir, { recursive: true })
      writeFileSync(reqPath, `${JSON.stringify([{ [entry.id]: entry.name }])}\n`, 'utf-8')
      result.created += 1
      result.dirs.push(entry.name)
    } catch (e) {
      result.failed.push({
        name: entry.name,
        id: entry.id,
        message: (e as Error).message
      } satisfies FenxiCreateFailure)
    }
  }

  return result
}

// ─────────────────────────── 步骤 4/5：扫描素材目录 ───────────────────────────

/** 目录名 -> 查询参数：含 . 时取第 2 段，否则整体作为参数 */
export function queryParamOf(dirName: string): string | null {
  if (dirName.includes(DIR_SEPARATOR)) {
    const segments = dirName.split(DIR_SEPARATOR)
    const raw = segments.length > DIR_PARAM_INDEX ? segments[DIR_PARAM_INDEX] : ''
    return raw.trim() === '' ? null : raw.trim()
  }
  return dirName.trim() === '' ? null : dirName
}

/** 扫描工作目录下的一级子目录，挑出带 req.json 的素材目录 */
export function scanMaterials(workDir: string): FenxiMaterial[] {
  if (!existsSync(workDir)) return []
  const items: FenxiMaterial[] = []

  for (const dirent of readdirSync(workDir, { withFileTypes: true })) {
    if (!dirent.isDirectory()) continue
    if (dirent.name.startsWith('.') || SKIP_DIRS.has(dirent.name)) continue

    const reqPath = join(workDir, dirent.name, REQ_FILE)
    if (!existsSync(reqPath)) continue
    let stat
    try {
      stat = statSync(reqPath)
    } catch {
      continue
    }

    let valid = false
    let isArray = false
    let title = ''
    let message = ''
    try {
      const parsed = JSON.parse(readFileSync(reqPath, 'utf-8')) as unknown
      valid = true
      if (Array.isArray(parsed) && parsed.length > 0 && parsed[0] && typeof parsed[0] === 'object') {
        isArray = true
        const first = Object.values(parsed[0] as Record<string, unknown>)[0]
        title = typeof first === 'string' ? first : ''
      } else {
        message = 'req.json 顶层不是非空数组'
      }
    } catch (e) {
      message = `JSON 解析失败：${(e as Error).message}`
    }

    items.push({
      dirName: dirent.name,
      queryParam: queryParamOf(dirent.name),
      size: stat.size,
      updatedAt: stat.mtimeMs,
      valid,
      isArray,
      title,
      message
    })
  }

  items.sort((a, b) => a.dirName.localeCompare(b.dirName, 'zh-CN'))
  return items
}

// ─────────────────────────── 步骤 5：替换与输出 ───────────────────────────

/** 探测原文缩进（默认 2 空格），尽量保持原有格式 */
function detectIndent(text: string): string | number {
  const matched = /\r?\n([ \t]+)"/.exec(text)
  return matched ? matched[1] : 2
}

/** 递归把任意层级的 storyUid 改成占位符，返回命中数 */
function replaceStoryUidDeep(node: unknown): number {
  let count = 0
  if (Array.isArray(node)) {
    for (const child of node) count += replaceStoryUidDeep(child)
    return count
  }
  if (node && typeof node === 'object') {
    const obj = node as Record<string, unknown>
    if (Object.prototype.hasOwnProperty.call(obj, STORY_UID_KEY)) {
      obj[STORY_UID_KEY] = STORY_UID_VALUE
      count += 1
    }
    for (const child of Object.values(obj)) count += replaceStoryUidDeep(child)
  }
  return count
}

/** 把 dataviewDsModel.bqcTable 的数据集引用改成占位符，返回命中数 */
function replaceBqcTableDataset(json: unknown): number {
  let node: unknown = json
  for (const key of BQC_TABLE_PATH) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return 0
    node = (node as Record<string, unknown>)[key]
  }
  if (!node || typeof node !== 'object' || Array.isArray(node)) return 0

  const bqcTable = node as Record<string, unknown>
  let count = 0
  for (const key of BQC_DATASET_ID_KEYS) {
    if (Object.prototype.hasOwnProperty.call(bqcTable, key)) {
      bqcTable[key] = BQC_DATASET_ID_VALUE
      count += 1
    }
  }
  if (Object.prototype.hasOwnProperty.call(bqcTable, BQC_PARENT_ID_KEY)) {
    bqcTable[BQC_PARENT_ID_KEY] = BQC_PARENT_ID_VALUE
    count += 1
  }
  return count
}

/** 删除根级 uid 与 dataviewObjs[].uid，返回删除数 */
function removeUidFields(json: unknown): number {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return 0
  const root = json as Record<string, unknown>
  let count = 0
  if (Object.prototype.hasOwnProperty.call(root, UID_KEY)) {
    delete root[UID_KEY]
    count += 1
  }
  const dataviewObjs = root[DATAVIEW_OBJS_KEY]
  if (Array.isArray(dataviewObjs)) {
    for (const child of dataviewObjs) {
      if (!child || typeof child !== 'object' || Array.isArray(child)) continue
      const childObj = child as Record<string, unknown>
      if (Object.prototype.hasOwnProperty.call(childObj, UID_KEY)) {
        delete childObj[UID_KEY]
        count += 1
      }
    }
  }
  return count
}

/** JSON 解析失败时的兜底：正则替换 storyUid 的值 */
function replaceStoryUidByRegex(text: string): { text: string; count: number } {
  const pattern = new RegExp(`("${STORY_UID_KEY}"\\s*:\\s*)("(?:[^"\\\\]|\\\\.)*"|[^,}\\]\\s]+)`, 'g')
  let count = 0
  const next = text.replace(pattern, (_whole, prefix: string) => {
    count += 1
    return `${prefix}"${STORY_UID_VALUE}"`
  })
  return { text: next, count }
}

export interface TransformResult {
  text: string
  /** storyUid 替换处数 */
  storyUid: number
  /** bqcTable 替换处数 */
  bqc: number
  /** 删除的 uid 处数 */
  uid: number
  /** 文本替换逐项命中数 */
  textHits: { from: string; count: number }[]
  /** 是否走了正则兜底 */
  fallback: boolean
  message: string
}

/**
 * 对单个 req.json 内容做全套处理：
 *   1) 全局字面量替换（数据集ID / 数据集PUID / 故事板id / 相对月份）
 *   2) 按 JSON 解析后：storyUid -> {{storyboardId}}、bqcTable 数据集引用 -> 占位符、删 uid
 *   3) JSON 坏了就退回正则兜底，保证 storyUid 至少被改掉
 */
export function transformReq(text: string): TransformResult {
  let next = text
  const textHits: { from: string; count: number }[] = []
  for (const rule of TEXT_REPLACEMENTS) {
    const count = next.split(rule.from).length - 1
    if (count > 0) next = next.split(rule.from).join(rule.to)
    textHits.push({ from: rule.from, count })
  }

  const indent = detectIndent(next)
  const hadTrailingNewline = /\n$/.test(text)

  try {
    const json = JSON.parse(next) as unknown
    const storyUid = replaceStoryUidDeep(json)
    const bqc = replaceBqcTableDataset(json)
    const uid = removeUidFields(json)
    const output = JSON.stringify(json, null, indent) + (hadTrailingNewline ? '\n' : '')
    const notes: string[] = []
    if (storyUid === 0) notes.push('未找到 storyUid')
    if (bqc === 0) notes.push('未找到 dataviewDsModel.bqcTable')
    if (uid === 0) notes.push('未找到可删除的 uid')
    return {
      text: output,
      storyUid,
      bqc,
      uid,
      textHits,
      fallback: false,
      message: notes.join('；')
    }
  } catch (e) {
    const fallback = replaceStoryUidByRegex(next)
    return {
      text: fallback.text,
      storyUid: fallback.count,
      bqc: 0,
      uid: 0,
      textHits,
      fallback: true,
      message: `JSON 解析失败，已用正则兜底：${(e as Error).message}`
    }
  }
}

/** 结果名去重：第 1 次用原名，之后补 _2 / _3 ... */
function uniqueName(base: string, used: Map<string, number>): { name: string; duplicated: boolean } {
  const times = (used.get(base) ?? 0) + 1
  used.set(base, times)
  return { name: times === 1 ? base : `${base}_${times}`, duplicated: times > 1 }
}

/** 汇总对照表默认文件名 */
export const DEFAULT_MAP_FILE = 'fenxi_tools.json'

/**
 * 规范化对照表文件名：去非法字符、保证 .json 结尾、空则用默认值。
 * 用户可能填 "fenxi_tools" / "fenxi_tools.json" / " 汇总 " 之类，这里统一收口。
 */
export function normalizeMapFileName(raw: string): string {
  const trimmed = (raw ?? '').trim()
  if (trimmed === '') return DEFAULT_MAP_FILE
  const cleaned = basename(trimmed.replace(/[\\/:*?"<>|]/g, '')).trim()
  if (cleaned === '' || cleaned === '.' || cleaned === '..') return DEFAULT_MAP_FILE
  return /\.json$/i.test(cleaned) ? cleaned : `${cleaned}.json`
}

/**
 * 规范化单行的输出文件名（不含扩展名）：
 * 去掉非法字符与用户可能手填的 .json 后缀，空则返回 '' 交给调用方回落。
 */
export function normalizeOutputName(raw: string): string {
  const trimmed = (raw ?? '').trim()
  if (trimmed === '') return ''
  const cleaned = basename(trimmed.replace(/[\\/:*?"<>|]/g, '')).trim().replace(/\.json$/i, '')
  if (cleaned === '' || cleaned === '.' || cleaned === '..') return ''
  return cleaned
}

export interface OutputSummaryParams {
  workDir: string
  rows: FenxiSummaryRow[]
  /** 只处理状态为 ok 的行 */
  onlyOk?: boolean
  /** 对照表文件名，默认 fenxi_tools.json */
  mapFileName?: string
}

/**
 * 执行输出：把每个素材目录的 req.json 复制到 result/<结果名>.json，
 * 做替换后写回，并生成对照表。
 */
export function outputSummary(params: OutputSummaryParams): FenxiSummaryResult {
  const { workDir, rows } = params
  const resultDir = join(workDir, RESULT_DIR)
  mkdirSync(resultDir, { recursive: true })

  const used = new Map<string, number>()
  const stats = { total: rows.length, ok: 0, notFound: 0, multiple: 0, skipped: 0, badDirName: 0, error: 0 }

  for (const row of rows) {
    row.outputFile = null
    row.storyUid = 0

    if (row.status === 'bad_dir_name') {
      stats.badDirName += 1
      continue
    }
    if (row.status !== 'ok') {
      if (row.status === 'not_found') stats.notFound += 1
      else if (row.status === 'multiple') stats.multiple += 1
      else if (row.status === 'skipped') stats.skipped += 1
      else stats.error += 1
      continue
    }

    const src = join(workDir, row.dirName, REQ_FILE)
    if (!existsSync(src)) {
      row.status = 'error'
      row.message = 'req.json 不存在'
      stats.error += 1
      continue
    }

    try {
      // 手填了输出名就用它，否则跟随结果名
      const base = normalizeOutputName(row.outputName) || normalizeOutputName(row.resultName) || NOT_FOUND
      const { name, duplicated } = uniqueName(base, used)
      const outName = `${name}.json`
      const outPath = join(resultDir, outName)
      if (duplicated) {
        row.message = row.message
          ? `${row.message}；输出名重复，已重命名为 ${outName}`
          : `输出名重复，已重命名为 ${outName}`
      }
      copyFileSync(src, outPath)
      const transformed = transformReq(readFileSync(outPath, 'utf-8'))
      writeFileSync(outPath, transformed.text, 'utf-8')
      row.outputFile = outName
      row.storyUid = transformed.storyUid
      stats.ok += 1
      if (transformed.message) {
        row.message = row.message ? `${row.message}；${transformed.message}` : transformed.message
      }
    } catch (e) {
      row.status = 'error'
      row.message = `处理失败：${(e as Error).message}`
      stats.error += 1
    }
  }

  const mapFile = normalizeMapFileName(params.mapFileName ?? DEFAULT_MAP_FILE)
  const records = rows.map((row) => ({
    index: row.index,
    dirName: row.dirName,
    queryParam: row.queryParam,
    resultName: row.resultName,
    status: row.status,
    outputFile: row.outputFile,
    storyUid: row.storyUid,
    message: row.message
  }))
  writeFileSync(join(resultDir, mapFile), `${JSON.stringify(records, null, 2)}\n`, 'utf-8')

  return { resultDir, mapFile: join(resultDir, mapFile), rows, stats }
}

// ─────────────────────────── 清理目录 ───────────────────────────

/** 统计目录里的文件数与字节数（递归，超过上限就停，只用于展示体积） */
function dirStats(dir: string): { fileCount: number; bytes: number; updatedAt: number } {
  const out = { fileCount: 0, bytes: 0, updatedAt: 0 }
  const stack = [dir]
  const MAX_FILES = 20_000
  while (stack.length > 0 && out.fileCount < MAX_FILES) {
    const current = stack.pop() as string
    let entries
    try {
      entries = readdirSync(current, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const full = join(current, entry.name)
      try {
        if (entry.isDirectory()) {
          stack.push(full)
          continue
        }
        if (!entry.isFile()) continue
        const stat = statSync(full)
        out.fileCount += 1
        out.bytes += stat.size
        if (stat.mtimeMs > out.updatedAt) out.updatedAt = stat.mtimeMs
      } catch {
        // 单个文件读不到就跳过，不影响整体清理
      }
    }
  }
  return out
}

/**
 * 列出可清理的目录：result/ + 工作目录下一级的素材目录。
 * 隐藏目录与保留目录（_driver / node_modules 等）不列出，避免误删驱动。
 */
export function listCleanTargets(workDir: string): FenxiCleanTarget[] {
  const targets: FenxiCleanTarget[] = []
  if (!existsSync(workDir)) return targets

  const resultDir = join(workDir, RESULT_DIR)
  if (existsSync(resultDir)) {
    const stats = dirStats(resultDir)
    targets.push({ name: RESULT_DIR, kind: 'result', ...stats })
  }

  for (const dirent of readdirSync(workDir, { withFileTypes: true })) {
    if (!dirent.isDirectory()) continue
    if (dirent.name.startsWith('.') || SKIP_DIRS.has(dirent.name)) continue
    const stats = dirStats(join(workDir, dirent.name))
    targets.push({ name: dirent.name, kind: 'material', ...stats })
  }

  targets.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'result' ? -1 : 1
    return a.name.localeCompare(b.name, 'zh-CN')
  })
  return targets
}

/**
 * 删除 result/ 与指定的素材目录。
 * 只接受一级目录名（含路径分隔符 / 保留名 / 越界路径一律拒绝），素材目录逐个删除，
 * 单个失败不影响其它，最后回读素材数与 result 文件数。
 */
export function cleanDirectories(workDir: string, params: FenxiCleanParams): FenxiCleanResult {
  const result: FenxiCleanResult = {
    removed: [],
    failed: [],
    freedBytes: 0,
    materialCount: 0,
    resultCount: 0
  }
  if (!existsSync(workDir)) return result

  const root = resolve(workDir)
  // result/ 本身在 SKIP_DIRS 里（素材扫描时要跳过），但清理时是允许的，所以分开判定
  const removable = (name: string, allowReserved: boolean): string | null => {
    if (!name || name.includes('/') || name.includes('\\')) return '目录名不合法'
    if (name === '.' || name === '..') return '目录名不合法'
    if (!allowReserved && SKIP_DIRS.has(name)) return `「${name}」是保留目录，不清理`
    if (resolve(join(workDir, name)) !== join(root, name)) return '路径越界'
    return null
  }

  const remove = (name: string): void => {
    const target = join(workDir, name)
    if (!existsSync(target)) return
    const stats = dirStats(target)
    try {
      rmSync(target, { recursive: true, force: true })
      result.removed.push(name)
      result.freedBytes += stats.bytes
    } catch (e) {
      result.failed.push({ name, message: (e as Error).message })
    }
  }

  if (params.result) {
    const reason = removable(RESULT_DIR, true)
    if (reason === null) remove(RESULT_DIR)
    else result.failed.push({ name: RESULT_DIR, message: reason })
  }

  for (const name of params.dirs ?? []) {
    const reason = removable(name, false)
    if (reason !== null) {
      result.failed.push({ name, message: reason })
      continue
    }
    remove(name)
  }

  result.materialCount = scanMaterials(workDir).length
  const resultDir = join(workDir, RESULT_DIR)
  if (existsSync(resultDir)) {
    try {
      result.resultCount = readdirSync(resultDir).length
    } catch {
      result.resultCount = 0
    }
  }
  return result
}
