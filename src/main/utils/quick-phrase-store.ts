/**
 * 快捷短语库存储层（非 IPC 纯逻辑）
 *
 * 目录结构：
 *   <数据目录>/<分组名>.json        分组数据
 *   <数据目录>/<分组名>.meta.json   该分组的编辑/复制统计
 *
 * 约定：
 * - 分组名即文件基名，因此必须做消毒与重名检测
 * - json 与 meta 是两个文件，没有跨文件原子事务，删除/改名要按顺序 + 失败回滚
 * - 所有写操作走按目录串行化的 Promise 队列，避免统计 flush 与保存竞争
 */

import { existsSync } from 'fs'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'fs/promises'
import { basename, dirname, extname, isAbsolute, join } from 'path'
import {
  QUICK_PHRASE_SCHEMA_VERSION
} from '../../shared/types/quick-phrase'
import type {
  QuickPhraseConfig,
  QuickPhraseGroupFile,
  QuickPhraseGroupSummary,
  QuickPhraseItem,
  QuickPhraseItemStats,
  QuickPhraseLoadedGroup,
  QuickPhraseMetaFile,
  QuickPhraseMutation,
  QuickPhraseSearchResult,
  QuickPhraseStatsDelta,
  QuickPhraseBackupFile,
  QuickPhraseBackupGroup,
  QuickPhraseConflictStrategy,
  QuickPhraseConfigPatch,
  QuickPhraseHotkeyBinding,
  QuickPhraseImportResultData
} from '../../shared/types/quick-phrase'
import { getToolData, setToolData } from '../storage'
import { getDataRootDir } from './paths'
import { mlog, mwarn } from './logger'

const TOOL_ID = 'quick-phrase'
const TAG = 'quick-phrase'

/** 单条正文上限 */
const MAX_CONTENT_BYTES = 1024 * 1024
/** 单分组条目上限 */
const MAX_ITEMS_PER_GROUP = 5000
/** 导入文件大小上限 */
const MAX_IMPORT_BYTES = 20 * 1024 * 1024
/** 全局搜索默认返回上限 */
const DEFAULT_SEARCH_LIMIT = 300
/** 导入预览 token 有效期 */
const PREVIEW_TTL_MS = 10 * 60 * 1000

class QuickPhraseError extends Error {
  constructor(
    message: string,
    readonly code:
      | 'NOT_INITIALIZED'
      | 'INVALID_PARAMS'
      | 'INVALID_NAME'
      | 'NAME_CONFLICT'
      | 'GROUP_NOT_FOUND'
      | 'ITEM_NOT_FOUND'
      | 'INVALID_FILE'
      | 'IO_ERROR' = 'IO_ERROR'
  ) {
    super(message)
  }
}

// ————————————————————————————————————————
// 目录与配置
// ————————————————————————————————————————

export function defaultDataDir(): string {
  return join(getDataRootDir(), 'quick-phrase')
}

export function readConfig(): QuickPhraseConfig {
  try {
    const raw = getToolData<QuickPhraseConfig>(TOOL_ID)
    return raw && typeof raw === 'object' ? raw : {}
  } catch {
    return {}
  }
}

function writeConfig(config: QuickPhraseConfig): void {
  setToolData(TOOL_ID, config)
}

/** 已配置的数据目录；未初始化返回 null */
export function resolveDataDir(): string | null {
  const dir = readConfig().dataDir
  return typeof dir === 'string' && dir ? dir : null
}

export function requireDataDir(): string {
  const dir = resolveDataDir()
  if (!dir) throw new QuickPhraseError('尚未选择数据目录', 'NOT_INITIALIZED')
  return dir
}

/** 初始化（或切换）数据目录 */
export async function initializeDataDir(input: string): Promise<void> {
  if (typeof input !== 'string' || !input.trim()) {
    throw new QuickPhraseError('数据目录不能为空', 'INVALID_PARAMS')
  }
  const dir = input.trim()
  if (!isAbsolute(dir)) {
    throw new QuickPhraseError('请使用绝对路径', 'INVALID_PARAMS')
  }
  await mkdir(dir, { recursive: true })
  const prev = readConfig()
  writeConfig({ ...prev, schemaVersion: 1, dataDir: dir, initializedAt: new Date().toISOString() })
  mlog(TAG, `数据目录已设置为 ${dir}`)
}

export function patchConfig(patch: QuickPhraseConfigPatch): void {
  // Patch 类型已排除 dataDir / initializedAt，它们只能由 initializeDataDir 修改
  writeConfig({ ...readConfig(), ...patch })
}

// ————————————————————————————————————————
// 全局快捷键绑定
//
// 绑定存在 tools/quick-phrase.json 里而不是分组文件中：
// 快捷键必须全局唯一，独立成一维数组天然保证唯一；
// 且导出分组给他人时不该带上本机的按键习惯。
// ————————————————————————————————————————

function isBinding(v: unknown): v is QuickPhraseHotkeyBinding {
  if (!v || typeof v !== 'object') return false
  const b = v as Record<string, unknown>
  return (
    typeof b.accelerator === 'string' &&
    b.accelerator !== '' &&
    typeof b.groupId === 'string' &&
    typeof b.itemId === 'string' &&
    typeof b.enabled === 'boolean'
  )
}

/** 读取绑定列表，顺手丢掉结构损坏的条目 */
export function readHotkeys(): QuickPhraseHotkeyBinding[] {
  const raw = readConfig().hotkeys
  if (!Array.isArray(raw)) return []
  return raw.filter(isBinding)
}

function writeHotkeys(list: QuickPhraseHotkeyBinding[]): void {
  writeConfig({ ...readConfig(), hotkeys: list })
}

export function findHotkey(accelerator: string): QuickPhraseHotkeyBinding | undefined {
  return readHotkeys().find((b) => b.accelerator === accelerator)
}

/** 新增或覆盖一条绑定（同一 accelerator 只保留最后一条） */
export function upsertHotkey(
  accelerator: string,
  groupId: string,
  itemId: string
): QuickPhraseHotkeyBinding[] {
  const now = new Date().toISOString()
  const list = readHotkeys().filter((b) => b.accelerator !== accelerator)
  list.push({ accelerator, groupId, itemId, enabled: true, updatedAt: now })
  writeHotkeys(list)
  mlog(TAG, `快捷键 ${accelerator} 已绑定到 ${groupId}/${itemId}`)
  return list
}

export function removeHotkey(accelerator: string): QuickPhraseHotkeyBinding[] {
  const list = readHotkeys().filter((b) => b.accelerator !== accelerator)
  writeHotkeys(list)
  mlog(TAG, `快捷键 ${accelerator} 已解绑`)
  return list
}

export function setHotkeyEnabled(
  accelerator: string,
  enabled: boolean
): QuickPhraseHotkeyBinding[] {
  const now = new Date().toISOString()
  const list = readHotkeys().map((b) =>
    b.accelerator === accelerator ? { ...b, enabled, updatedAt: now } : b
  )
  writeHotkeys(list)
  return list
}

/** 清空短语库时一并解绑 */
export function clearHotkeys(): void {
  const n = readHotkeys().length
  if (n === 0) return
  writeHotkeys([])
  mlog(TAG, `短语库已清空，解绑 ${n} 条快捷键`)
}

/** 删除分组后清理：返回是否真的删掉了东西（决定是否要重新注册） */
export function pruneHotkeysByGroup(groupId: string): boolean {
  const before = readHotkeys()
  const after = before.filter((b) => b.groupId !== groupId)
  if (after.length === before.length) return false
  writeHotkeys(after)
  mlog(TAG, `分组 ${groupId} 已删除，清理其 ${before.length - after.length} 条快捷键绑定`)
  return true
}

/** 删除条目后清理 */
export function pruneHotkeysByItems(groupId: string, itemIds: string[]): boolean {
  const drop = new Set(itemIds)
  const before = readHotkeys()
  const after = before.filter((b) => !(b.groupId === groupId && drop.has(b.itemId)))
  if (after.length === before.length) return false
  writeHotkeys(after)
  mlog(TAG, `清理 ${before.length - after.length} 条失效的快捷键绑定`)
  return true
}

// ————————————————————————————————————————
// 文件名消毒与路径
// ————————————————————————————————————————

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i
const MAX_NAME_CHARS = 100
const MAX_PATH_CHARS = 240

/** 分组名 → 合法文件基名。非法输入抛 QuickPhraseError(INVALID_NAME) */
export function sanitizeGroupName(input: string): string {
  if (typeof input !== 'string') throw new QuickPhraseError('分组名称无效', 'INVALID_NAME')

  let name = input
    .normalize('NFC')
    .replace(/\.meta\.json$/i, '')
    .replace(/\.json$/i, '')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    // 控制字符 + Windows 非法字符
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[\s.]+|[\s.]+$/g, '')

  if (!name) throw new QuickPhraseError('分组名称不能为空', 'INVALID_NAME')
  if (WINDOWS_RESERVED.test(name)) name = `_${name}`
  // 避免与 meta 文件命名撞车
  if (/\.meta$/i.test(name)) name = `${name}-分组`

  name = Array.from(name).slice(0, MAX_NAME_CHARS).join('')
  name = name.replace(/[\s.]+$/g, '')
  if (!name) throw new QuickPhraseError('分组名称无效', 'INVALID_NAME')
  return name
}

/** 重名比较键：NFC + 小写（Windows 大小写不敏感） */
function canonicalName(value: string): string {
  return value.normalize('NFC').toLowerCase()
}

function groupPathOf(dir: string, name: string): string {
  return join(dir, `${name}.json`)
}

function metaPathOf(dir: string, name: string): string {
  return join(dir, `${name}.meta.json`)
}

/** 排除 meta、临时文件、非 json */
function isGroupFileName(fileName: string): boolean {
  if (!fileName.toLowerCase().endsWith('.json')) return false
  if (fileName.toLowerCase().endsWith('.meta.json')) return false
  if (fileName.startsWith('.qp-')) return false
  if (fileName.startsWith('.')) return false
  return true
}

/** 生成不冲突的导入名：客服话术 → 客服话术 (2) */
function uniqueImportName(base: string, taken: Set<string>): string {
  if (!taken.has(canonicalName(base))) return base
  for (let i = 2; i < 10000; i++) {
    const candidate = `${base} (${i})`
    if (!taken.has(canonicalName(candidate))) return candidate
  }
  return `${base} (${Date.now()})`
}

// ————————————————————————————————————————
// 写队列（按目录串行化）
// ————————————————————————————————————————

const dirLocks = new Map<string, Promise<unknown>>()

function withDirLock<T>(dir: string, fn: () => Promise<T>): Promise<T> {
  const prev = dirLocks.get(dir) ?? Promise.resolve()
  const run = prev.then(fn, fn)
  dirLocks.set(
    dir,
    run.then(
      () => undefined,
      () => undefined
    )
  )
  return run
}

// ————————————————————————————————————————
// 基础读写
// ————————————————————————————————————————

async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true })
  const tmp = join(
    dirname(filePath),
    `.qp-tmp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  )
  await writeFile(tmp, JSON.stringify(data, null, 2), 'utf-8')
  await rename(tmp, filePath)
}

function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 11)}`
}

function nowIso(): string {
  return new Date().toISOString()
}

function emptyStats(): QuickPhraseItemStats {
  return {
    editCount: 0,
    copyCount: 0,
    lastEditedAt: null,
    lastCopiedAt: null,
    lastUsedAt: null
  }
}

/** 把任意输入收敛成合法条目字段，不抛异常 */
function normalizeDraftPart(raw: unknown): {
  title: string
  content: string
  tags: string[]
  pinned: boolean
  favorite: boolean
} {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  let content = typeof obj.content === 'string' ? obj.content : ''
  if (content.length > MAX_CONTENT_BYTES) content = content.slice(0, MAX_CONTENT_BYTES)

  let title = typeof obj.title === 'string' ? obj.title : ''
  if (title.length > 200) title = title.slice(0, 200)

  const rawTags = Array.isArray(obj.tags) ? obj.tags : []
  const tags: string[] = []
  for (const t of rawTags) {
    if (typeof t !== 'string') continue
    const v = t.trim()
    if (!v || v.length > 40 || tags.includes(v)) continue
    tags.push(v)
    if (tags.length >= 10) break
  }

  return {
    title,
    content,
    tags,
    pinned: obj.pinned === true,
    favorite: obj.favorite === true
  }
}

/** 结构校验 + 补全；返回 null 表示文件不可用 */
function normalizeGroupFile(raw: unknown, fallbackName: string): QuickPhraseGroupFile | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  const groupRaw = (obj.group && typeof obj.group === 'object' ? obj.group : {}) as Record<
    string,
    unknown
  >
  if (!Array.isArray(obj.items)) return null

  const name =
    typeof groupRaw.name === 'string' && groupRaw.name.trim()
      ? groupRaw.name.trim().slice(0, MAX_NAME_CHARS)
      : fallbackName
  const id = typeof groupRaw.id === 'string' && groupRaw.id ? groupRaw.id : newId('group')
  const ts = nowIso()
  const createdAt =
    typeof groupRaw.createdAt === 'string' && groupRaw.createdAt ? groupRaw.createdAt : ts
  const updatedAt =
    typeof groupRaw.updatedAt === 'string' && groupRaw.updatedAt ? groupRaw.updatedAt : ts

  const items: QuickPhraseItem[] = []
  for (const it of obj.items.slice(0, MAX_ITEMS_PER_GROUP)) {
    if (!it || typeof it !== 'object') continue
    const r = it as Record<string, unknown>
    const part = normalizeDraftPart(r)
    if (!part.content.trim()) continue
    const itemTs = nowIso()
    items.push({
      id: typeof r.id === 'string' && r.id ? r.id : newId('phrase'),
      ...part,
      sortOrder: typeof r.sortOrder === 'number' && isFinite(r.sortOrder) ? r.sortOrder : 0,
      createdAt: typeof r.createdAt === 'string' && r.createdAt ? r.createdAt : itemTs,
      updatedAt: typeof r.updatedAt === 'string' && r.updatedAt ? r.updatedAt : itemTs
    })
  }

  return {
    schemaVersion: QUICK_PHRASE_SCHEMA_VERSION,
    group: { id, name, createdAt, updatedAt },
    items
  }
}

function normalizeMetaFile(raw: unknown, groupId: string): QuickPhraseMetaFile {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  // groupId 不一致的 meta 不能直接套用
  const rawById =
    obj.groupId === groupId && obj.statsById && typeof obj.statsById === 'object'
      ? (obj.statsById as Record<string, unknown>)
      : {}

  const statsById: Record<string, QuickPhraseItemStats> = {}
  for (const [key, value] of Object.entries(rawById)) {
    if (!value || typeof value !== 'object') continue
    const s = value as Record<string, unknown>
    const num = (v: unknown): number => (typeof v === 'number' && isFinite(v) && v > 0 ? Math.floor(v) : 0)
    statsById[key] = {
      editCount: num(s.editCount),
      copyCount: num(s.copyCount),
      lastEditedAt: typeof s.lastEditedAt === 'string' ? s.lastEditedAt : null,
      lastCopiedAt: typeof s.lastCopiedAt === 'string' ? s.lastCopiedAt : null,
      lastUsedAt: typeof s.lastUsedAt === 'string' ? s.lastUsedAt : null
    }
  }
  return {
    schemaVersion: QUICK_PHRASE_SCHEMA_VERSION,
    groupId,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : nowIso(),
    statsById
  }
}

async function readJsonFile(filePath: string): Promise<unknown> {
  const raw = await readFile(filePath, 'utf-8')
  return JSON.parse(raw)
}

async function loadPair(dir: string, name: string): Promise<QuickPhraseLoadedGroup> {
  const gp = groupPathOf(dir, name)
  const mp = metaPathOf(dir, name)
  const groupFile = normalizeGroupFile(await readJsonFile(gp), name)
  if (!groupFile) throw new QuickPhraseError('分组文件结构无效', 'INVALID_FILE')
  const metaFile = existsSync(mp)
    ? normalizeMetaFile(await readJsonFile(mp), groupFile.group.id)
    : normalizeMetaFile(null, groupFile.group.id)
  return { groupFile, metaFile }
}

/** 按 groupId 找到对应文件名 */
async function findNameByGroupId(dir: string, groupId: string): Promise<string | null> {
  const entries = await readdir(dir).catch(() => [] as string[])
  for (const fileName of entries) {
    if (!isGroupFileName(fileName)) continue
    const base = basename(fileName, extname(fileName))
    try {
      const raw = await readJsonFile(join(dir, fileName))
      const gf = normalizeGroupFile(raw, base)
      if (gf && gf.group.id === groupId) return gf.group.name
    } catch {
      continue
    }
  }
  return null
}

/** 重排 sortOrder 为 1000/2000/3000… */
function reindex(items: QuickPhraseItem[]): void {
  const sorted = [...items].sort((a, b) => a.sortOrder - b.sortOrder)
  sorted.forEach((it, i) => {
    it.sortOrder = (i + 1) * 1000
  })
}

// ————————————————————————————————————————
// 分组列表
// ————————————————————————————————————————

export interface GroupListResult {
  groups: QuickPhraseGroupSummary[]
  warnings: string[]
}

export async function listGroups(): Promise<GroupListResult> {
  const dir = requireDataDir()
  await mkdir(dir, { recursive: true })
  const entries = await readdir(dir).catch(() => [] as string[])
  const groups: QuickPhraseGroupSummary[] = []
  const warnings: string[] = []

  for (const fileName of entries) {
    if (!isGroupFileName(fileName)) continue
    const base = basename(fileName, extname(fileName))
    const gp = join(dir, fileName)
    try {
      const gf = normalizeGroupFile(await readJsonFile(gp), base)
      if (!gf) {
        warnings.push(`${fileName} 结构无效，已跳过`)
        continue
      }
      const metaPath = metaPathOf(dir, gf.group.name)
      const meta = existsSync(metaPath)
        ? normalizeMetaFile(await readJsonFile(metaPath), gf.group.id)
        : normalizeMetaFile(null, gf.group.id)

      let totalCopyCount = 0
      for (const s of Object.values(meta.statsById)) totalCopyCount += s.copyCount

      groups.push({
        id: gf.group.id,
        name: gf.group.name,
        fileName: `${gf.group.name}.json`,
        itemCount: gf.items.length,
        favoriteCount: gf.items.filter((i) => i.favorite).length,
        pinnedCount: gf.items.filter((i) => i.pinned).length,
        totalCopyCount,
        createdAt: gf.group.createdAt,
        updatedAt: gf.group.updatedAt
      })
    } catch (e) {
      warnings.push(`${fileName} 读取失败，已跳过`)
      mwarn(TAG, `读取分组文件失败 ${fileName}:`, e)
    }
  }

  groups.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
  return { groups, warnings }
}

// ————————————————————————————————————————
// 分组 CRUD
// ————————————————————————————————————————

async function collectTakenNames(dir: string): Promise<Set<string>> {
  const entries = await readdir(dir).catch(() => [] as string[])
  const taken = new Set<string>()
  for (const fileName of entries) {
    if (!isGroupFileName(fileName)) continue
    taken.add(canonicalName(basename(fileName, extname(fileName))))
  }
  return taken
}

export async function createGroup(input: string): Promise<QuickPhraseLoadedGroup> {
  const dir = requireDataDir()
  const name = sanitizeGroupName(input)
  return withDirLock(dir, async () => {
    await mkdir(dir, { recursive: true })
    const taken = await collectTakenNames(dir)
    if (taken.has(canonicalName(name))) {
      throw new QuickPhraseError(`已存在同名分组「${name}」`, 'NAME_CONFLICT')
    }
    const ts = nowIso()
    const groupFile: QuickPhraseGroupFile = {
      schemaVersion: QUICK_PHRASE_SCHEMA_VERSION,
      group: { id: newId('group'), name, createdAt: ts, updatedAt: ts },
      items: []
    }
    const metaFile = normalizeMetaFile(null, groupFile.group.id)
    await writeJsonAtomic(groupPathOf(dir, name), groupFile)
    await writeJsonAtomic(metaPathOf(dir, name), metaFile)
    mlog(TAG, `新建分组「${name}」`)
    return { groupFile, metaFile }
  })
}

export async function renameGroup(groupId: string, input: string): Promise<QuickPhraseLoadedGroup> {
  const dir = requireDataDir()
  const nextName = sanitizeGroupName(input)
  return withDirLock(dir, async () => {
    const curName = await findNameByGroupId(dir, groupId)
    if (!curName) throw new QuickPhraseError('分组不存在', 'GROUP_NOT_FOUND')
    if (canonicalName(curName) === canonicalName(nextName)) {
      // 仅大小写变化时按「无变化」处理
      const pair = await loadPair(dir, curName)
      return pair
    }

    const taken = await collectTakenNames(dir)
    if (taken.has(canonicalName(nextName))) {
      throw new QuickPhraseError(`已存在同名分组「${nextName}」`, 'NAME_CONFLICT')
    }

    const pair = await loadPair(dir, curName)
    pair.groupFile.group.name = nextName
    pair.groupFile.group.updatedAt = nowIso()
    pair.metaFile.updatedAt = nowIso()

    const newGroupPath = groupPathOf(dir, nextName)
    const newMetaPath = metaPathOf(dir, nextName)
    if (newGroupPath.length > MAX_PATH_CHARS || newMetaPath.length > MAX_PATH_CHARS) {
      throw new QuickPhraseError('分组名称过长，请缩短后重试', 'INVALID_NAME')
    }

    // 顺序：写新 → 删旧；中途失败则清理已生成的新文件
    try {
      await writeJsonAtomic(newGroupPath, pair.groupFile)
      await writeJsonAtomic(newMetaPath, pair.metaFile)
    } catch (e) {
      await rm(newGroupPath, { force: true }).catch(() => undefined)
      await rm(newMetaPath, { force: true }).catch(() => undefined)
      throw new QuickPhraseError('重命名失败，已回滚', 'IO_ERROR')
    }
    await rm(groupPathOf(dir, curName), { force: true }).catch(() => undefined)
    await rm(metaPathOf(dir, curName), { force: true }).catch(() => undefined)

    mlog(TAG, `分组重命名「${curName}」→「${nextName}」`)
    return pair
  })
}

export async function deleteGroup(groupId: string): Promise<void> {
  const dir = requireDataDir()
  return withDirLock(dir, async () => {
    const name = await findNameByGroupId(dir, groupId)
    if (!name) throw new QuickPhraseError('分组不存在', 'GROUP_NOT_FOUND')
    await rm(groupPathOf(dir, name), { force: true })
    await rm(metaPathOf(dir, name), { force: true })
    mlog(TAG, `删除分组「${name}」`)
  })
}

export async function loadGroup(groupId: string): Promise<QuickPhraseLoadedGroup> {
  const dir = requireDataDir()
  const name = await findNameByGroupId(dir, groupId)
  if (!name) throw new QuickPhraseError('分组不存在', 'GROUP_NOT_FOUND')
  const pair = await loadPair(dir, name)
  // meta 里缺的条目补零值，多的条目丢弃
  const valid = new Set(pair.groupFile.items.map((i) => i.id))
  for (const id of Object.keys(pair.metaFile.statsById)) {
    if (!valid.has(id)) delete pair.metaFile.statsById[id]
  }
  for (const item of pair.groupFile.items) {
    if (!pair.metaFile.statsById[item.id]) pair.metaFile.statsById[item.id] = emptyStats()
  }
  return pair
}

// ————————————————————————————————————————
// 条目变更
// ————————————————————————————————————————

export interface SaveGroupOutcome {
  group: QuickPhraseLoadedGroup
  affectedItemIds: string[]
}

export async function saveGroup(
  groupId: string,
  mutation: QuickPhraseMutation
): Promise<SaveGroupOutcome> {
  const dir = requireDataDir()
  return withDirLock(dir, async () => {
    const name = await findNameByGroupId(dir, groupId)
    if (!name) throw new QuickPhraseError('分组不存在', 'GROUP_NOT_FOUND')
    const pair = await loadPair(dir, name)
    const items = pair.groupFile.items
    const ts = nowIso()
    const affected: string[] = []

    switch (mutation.type) {
      case 'create': {
        const part = normalizeDraftPart(mutation.draft)
        if (!part.content.trim()) throw new QuickPhraseError('短语内容不能为空', 'INVALID_PARAMS')
        if (items.length >= MAX_ITEMS_PER_GROUP) {
          throw new QuickPhraseError(`单分组最多 ${MAX_ITEMS_PER_GROUP} 条`, 'INVALID_PARAMS')
        }
        const item: QuickPhraseItem = {
          id: newId('phrase'),
          ...part,
          sortOrder: (items.length + 1) * 1000,
          createdAt: ts,
          updatedAt: ts
        }
        items.push(item)
        pair.metaFile.statsById[item.id] = emptyStats()
        affected.push(item.id)
        break
      }
      case 'update': {
        const target = items.find((i) => i.id === mutation.itemId)
        if (!target) throw new QuickPhraseError('短语不存在', 'ITEM_NOT_FOUND')
        const patch = normalizeDraftPart(mutation.patch)
        if (mutation.patch.title !== undefined) target.title = patch.title
        if (mutation.patch.content !== undefined) {
          if (!patch.content.trim()) throw new QuickPhraseError('短语内容不能为空', 'INVALID_PARAMS')
          target.content = patch.content
        }
        if (mutation.patch.tags !== undefined) target.tags = patch.tags
        if (mutation.patch.pinned !== undefined) target.pinned = patch.pinned
        if (mutation.patch.favorite !== undefined) target.favorite = patch.favorite
        target.updatedAt = ts
        affected.push(target.id)
        break
      }
      case 'delete': {
        const ids = new Set(mutation.itemIds)
        if (ids.size === 0) throw new QuickPhraseError('请先选择要删除的短语', 'INVALID_PARAMS')
        pair.groupFile.items = items.filter((i) => !ids.has(i.id))
        for (const id of ids) delete pair.metaFile.statsById[id]
        reindex(pair.groupFile.items)
        affected.push(...ids)
        break
      }
      case 'reorder': {
        const byId = new Map(items.map((i) => [i.id, i]))
        const next: QuickPhraseItem[] = []
        for (const id of mutation.orderedIds) {
          const it = byId.get(id)
          if (it) next.push(it)
        }
        if (next.length !== items.length) {
          throw new QuickPhraseError('排序数据不完整，已取消', 'INVALID_PARAMS')
        }
        pair.groupFile.items = next
        reindex(pair.groupFile.items)
        affected.push(...mutation.orderedIds)
        break
      }
      case 'set-flags': {
        const ids = new Set(mutation.itemIds)
        for (const it of items) {
          if (!ids.has(it.id)) continue
          if (mutation.pinned !== undefined) it.pinned = mutation.pinned
          if (mutation.favorite !== undefined) it.favorite = mutation.favorite
          // 置顶/收藏不计编辑次数，因此不更新 updatedAt
          affected.push(it.id)
        }
        break
      }
      default:
        throw new QuickPhraseError('未知的变更类型', 'INVALID_PARAMS')
    }

    pair.groupFile.group.updatedAt = ts
    pair.metaFile.updatedAt = ts
    await writeJsonAtomic(groupPathOf(dir, name), pair.groupFile)
    await writeJsonAtomic(metaPathOf(dir, name), pair.metaFile)
    return { group: pair, affectedItemIds: affected }
  })
}

/** 条目连同统计移动到目标分组；目标 ID 冲突时重建条目 ID */
export async function moveItems(
  sourceGroupId: string,
  targetGroupId: string,
  itemIds: string[]
): Promise<{ source: QuickPhraseLoadedGroup; target: QuickPhraseLoadedGroup }> {
  const dir = requireDataDir()
  if (sourceGroupId === targetGroupId) {
    throw new QuickPhraseError('源分组与目标分组相同', 'INVALID_PARAMS')
  }
  return withDirLock(dir, async () => {
    const srcName = await findNameByGroupId(dir, sourceGroupId)
    const dstName = await findNameByGroupId(dir, targetGroupId)
    if (!srcName || !dstName) throw new QuickPhraseError('分组不存在', 'GROUP_NOT_FOUND')

    const src = await loadPair(dir, srcName)
    const dst = await loadPair(dir, dstName)
    const ids = new Set(itemIds)
    const moving = src.groupFile.items.filter((i) => ids.has(i.id))
    if (moving.length === 0) throw new QuickPhraseError('请先选择要移动的短语', 'INVALID_PARAMS')
    if (dst.groupFile.items.length + moving.length > MAX_ITEMS_PER_GROUP) {
      throw new QuickPhraseError(`目标分组最多 ${MAX_ITEMS_PER_GROUP} 条`, 'INVALID_PARAMS')
    }

    const ts = nowIso()
    const dstIds = new Set(dst.groupFile.items.map((i) => i.id))
    for (const item of moving) {
      let id = item.id
      if (dstIds.has(id)) {
        id = newId('phrase')
        dstIds.add(id)
      }
      const copied: QuickPhraseItem = { ...item, id, updatedAt: ts }
      dst.groupFile.items.push(copied)
      dst.metaFile.statsById[id] = { ...(src.metaFile.statsById[item.id] ?? emptyStats()) }
      delete src.metaFile.statsById[item.id]
    }

    src.groupFile.items = src.groupFile.items.filter((i) => !ids.has(i.id))
    reindex(src.groupFile.items)
    reindex(dst.groupFile.items)

    src.groupFile.group.updatedAt = ts
    dst.groupFile.group.updatedAt = ts
    src.metaFile.updatedAt = ts
    dst.metaFile.updatedAt = ts

    await writeJsonAtomic(groupPathOf(dir, srcName), src.groupFile)
    await writeJsonAtomic(metaPathOf(dir, srcName), src.metaFile)
    await writeJsonAtomic(groupPathOf(dir, dstName), dst.groupFile)
    await writeJsonAtomic(metaPathOf(dir, dstName), dst.metaFile)

    mlog(TAG, `移动 ${moving.length} 条短语：${srcName} → ${dstName}`)
    return { source: src, target: dst }
  })
}

// ————————————————————————————————————————
// 统计上报
// ————————————————————————————————————————

/** 合并增量；按 groupId 分组，每个 meta 只读一次写一次 */
export async function reportStats(deltas: QuickPhraseStatsDelta[]): Promise<number> {
  const dir = requireDataDir()
  if (!Array.isArray(deltas) || deltas.length === 0) return 0

  const byGroup = new Map<string, QuickPhraseStatsDelta[]>()
  for (const d of deltas) {
    if (!d || typeof d.groupId !== 'string' || typeof d.itemId !== 'string') continue
    const list = byGroup.get(d.groupId) ?? []
    list.push(d)
    byGroup.set(d.groupId, list)
  }
  if (byGroup.size === 0) return 0

  return withDirLock(dir, async () => {
    let accepted = 0
    for (const [groupId, list] of byGroup) {
      const name = await findNameByGroupId(dir, groupId)
      if (!name) continue
      const metaPath = metaPathOf(dir, name)
      const raw = existsSync(metaPath) ? await readJsonFile(metaPath).catch(() => null) : null
      const meta = normalizeMetaFile(raw, groupId)

      for (const d of list) {
        const cur = meta.statsById[d.itemId] ?? emptyStats()
        cur.editCount += typeof d.editDelta === 'number' && d.editDelta > 0 ? Math.floor(d.editDelta) : 0
        cur.copyCount += typeof d.copyDelta === 'number' && d.copyDelta > 0 ? Math.floor(d.copyDelta) : 0
        if (d.lastEditedAt) cur.lastEditedAt = d.lastEditedAt
        if (d.lastCopiedAt) {
          cur.lastCopiedAt = d.lastCopiedAt
          cur.lastUsedAt = d.lastCopiedAt
        }
        meta.statsById[d.itemId] = cur
        accepted++
      }
      meta.updatedAt = nowIso()
      await writeJsonAtomic(metaPath, meta)
    }
    return accepted
  })
}

// ————————————————————————————————————————
// 全局搜索
// ————————————————————————————————————————

export interface GlobalSearchOutcome {
  query: string
  total: number
  truncated: boolean
  results: QuickPhraseSearchResult[]
}

export async function globalSearch(
  query: string,
  favoriteOnly: boolean,
  limit: number
): Promise<GlobalSearchOutcome> {
  const dir = requireDataDir()
  const kw = query.trim().toLowerCase()
  const max = typeof limit === 'number' && limit > 0 ? Math.min(limit, 1000) : DEFAULT_SEARCH_LIMIT
  if (!kw) return { query, total: 0, truncated: false, results: [] }

  const entries = await readdir(dir).catch(() => [] as string[])
  let total = 0
  /** 内部评分用，不对外暴露 */
  const scored: { result: QuickPhraseSearchResult; score: number }[] = []

  for (const fileName of entries) {
    if (!isGroupFileName(fileName)) continue
    const base = basename(fileName, extname(fileName))
    try {
      const gf = normalizeGroupFile(await readJsonFile(join(dir, fileName)), base)
      if (!gf) continue
      const metaPath = metaPathOf(dir, gf.group.name)
      const meta = existsSync(metaPath)
        ? normalizeMetaFile(await readJsonFile(metaPath), gf.group.id)
        : normalizeMetaFile(null, gf.group.id)

      for (const item of gf.items) {
        if (favoriteOnly && !item.favorite) continue
        const matchedFields: ('title' | 'content' | 'tags')[] = []
        let score = 0
        if (item.title.toLowerCase().includes(kw)) {
          matchedFields.push('title')
          score += 4
        }
        if (item.tags.some((t) => t.toLowerCase().includes(kw))) {
          matchedFields.push('tags')
          score += 2
        }
        if (item.content.toLowerCase().includes(kw)) {
          matchedFields.push('content')
          score += 1
        }
        if (matchedFields.length === 0) continue
        total++
        scored.push({
          result: {
            key: `${gf.group.id}:${item.id}`,
            groupId: gf.group.id,
            groupName: gf.group.name,
            item,
            stats: meta.statsById[item.id] ?? emptyStats(),
            matchedFields
          },
          score
        })
      }
    } catch {
      continue
    }
  }

  scored.sort((a, b) => {
    if (a.score !== b.score) return b.score - a.score
    const ia = a.result.item
    const ib = b.result.item
    if (ia.pinned !== ib.pinned) return ia.pinned ? -1 : 1
    if (a.result.stats.copyCount !== b.result.stats.copyCount) {
      return b.result.stats.copyCount - a.result.stats.copyCount
    }
    return ib.updatedAt.localeCompare(ia.updatedAt)
  })

  const results = scored.map((s) => s.result)
  const truncated = results.length > max
  return { query, total, truncated, results: results.slice(0, max) }
}

// ————————————————————————————————————————
// 导出
// ————————————————————————————————————————

export async function buildBackup(
  scope: 'group' | 'library',
  groupId?: string
): Promise<QuickPhraseBackupFile> {
  requireDataDir()
  const groups: QuickPhraseBackupGroup[] = []

  if (scope === 'library') {
    const { groups: summaries } = await listGroups()
    for (const s of summaries) {
      groups.push(await loadGroup(s.id))
    }
  } else {
    if (!groupId) throw new QuickPhraseError('缺少分组 ID', 'INVALID_PARAMS')
    groups.push(await loadGroup(groupId))
  }

  return {
    format: 'xxdl-tools.quick-phrase',
    schemaVersion: 1,
    scope,
    exportedAt: nowIso(),
    groups
  }
}

function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`
}

const CSV_HEADER = [
  'id',
  'title',
  'content',
  'tags',
  'pinned',
  'favorite',
  'sortOrder',
  'createdAt',
  'updatedAt',
  'editCount',
  'copyCount',
  'lastUsedAt'
]

export async function buildCsv(groupId: string): Promise<string> {
  const pair = await loadGroup(groupId)
  const rows: string[] = [CSV_HEADER.map(csvCell).join(',')]
  for (const item of pair.groupFile.items) {
    const stats = pair.metaFile.statsById[item.id] ?? emptyStats()
    rows.push(
      [
        item.id,
        item.title,
        item.content,
        JSON.stringify(item.tags),
        item.pinned ? '1' : '0',
        item.favorite ? '1' : '0',
        String(item.sortOrder),
        item.createdAt,
        item.updatedAt,
        String(stats.editCount),
        String(stats.copyCount),
        stats.lastUsedAt ?? ''
      ]
        .map(csvCell)
        .join(',')
    )
  }
  // UTF-8 BOM，便于 Windows Excel 正确识别中文
  return `﻿${rows.join('\r\n')}\r\n`
}

// ————————————————————————————————————————
// 导入
// ————————————————————————————————————————

interface PendingImport {
  groups: QuickPhraseBackupGroup[]
  warnings: string[]
  createdAt: number
}

const pendingImports = new Map<string, PendingImport>()

function gcPendingImports(): void {
  const now = Date.now()
  for (const [token, entry] of pendingImports) {
    if (now - entry.createdAt > PREVIEW_TTL_MS) pendingImports.delete(token)
  }
}

/** 解析导入文件，返回不透明 token（不把任意路径交给后续 IPC） */
export async function parseImportFile(filePath: string): Promise<{
  token: string
  sourceName: string
  groups: { sourceGroupId: string; name: string; itemCount: number; conflict: boolean }[]
  warnings: string[]
}> {
  gcPendingImports()
  const dir = requireDataDir()
  await mkdir(dir, { recursive: true })

  const st = await stat(filePath).catch(() => null)
  if (!st || !st.isFile()) throw new QuickPhraseError('文件不存在', 'INVALID_FILE')
  if (st.size > MAX_IMPORT_BYTES) throw new QuickPhraseError('文件过大（>20MB）', 'INVALID_FILE')
  if (!filePath.toLowerCase().endsWith('.json')) {
    throw new QuickPhraseError('仅支持导入 .json 备份文件', 'INVALID_FILE')
  }

  let raw: unknown
  try {
    raw = JSON.parse(await readFile(filePath, 'utf-8'))
  } catch {
    throw new QuickPhraseError('JSON 解析失败', 'INVALID_FILE')
  }
  const obj = (raw && typeof raw === 'object' ? raw : null) as Record<string, unknown> | null
  if (!obj) throw new QuickPhraseError('文件内容为空', 'INVALID_FILE')

  const warnings: string[] = []
  let groups: QuickPhraseBackupGroup[] = []

  if (obj.format === 'xxdl-tools.quick-phrase' && Array.isArray(obj.groups)) {
    for (const g of obj.groups) {
      if (!g || typeof g !== 'object') continue
      const gr = g as Record<string, unknown>
      const fallback = `导入分组${groups.length + 1}`
      const gf = normalizeGroupFile(gr.groupFile, fallback)
      if (!gf) {
        warnings.push('跳过一个结构无效的分组')
        continue
      }
      groups.push({ groupFile: gf, metaFile: normalizeMetaFile(gr.metaFile, gf.group.id) })
    }
  } else {
    // 兼容：直接是一个分组文件的裸结构
    const gf = normalizeGroupFile(obj, basename(filePath, extname(filePath)))
    if (!gf) throw new QuickPhraseError('不是有效的快捷短语备份文件', 'INVALID_FILE')
    groups.push({ groupFile: gf, metaFile: normalizeMetaFile(null, gf.group.id) })
    warnings.push('按单个分组文件解析')
  }

  if (groups.length === 0) throw new QuickPhraseError('备份文件中没有可用分组', 'INVALID_FILE')

  const taken = await collectTakenNames(dir)
  const { groups: existing } = await listGroups()
  const existingIds = new Set(existing.map((g) => g.id))

  // 文件内部 ID 去重
  const seenIds = new Set<string>()
  for (const g of groups) {
    if (seenIds.has(g.groupFile.group.id)) {
      g.groupFile.group.id = newId('group')
      warnings.push(`分组「${g.groupFile.group.name}」ID 重复，已重新生成`)
    }
    seenIds.add(g.groupFile.group.id)
  }

  const preview = groups.map((g) => ({
    sourceGroupId: g.groupFile.group.id,
    name: g.groupFile.group.name,
    itemCount: g.groupFile.items.length,
    conflict:
      existingIds.has(g.groupFile.group.id) || taken.has(canonicalName(g.groupFile.group.name))
  }))

  const token = newId('imp')
  pendingImports.set(token, { groups, warnings, createdAt: Date.now() })
  mlog(TAG, `导入预览：${groups.length} 个分组，${preview.filter((p) => p.conflict).length} 个冲突`)

  return {
    token,
    sourceName: basename(filePath),
    groups: preview,
    warnings
  }
}

export async function applyImport(
  token: string,
  strategy: QuickPhraseConflictStrategy
): Promise<QuickPhraseImportResultData> {
  gcPendingImports()
  const dir = requireDataDir()
  const pending = pendingImports.get(token)
  if (!pending) throw new QuickPhraseError('导入预览已过期，请重新选择文件', 'INVALID_PARAMS')

  return withDirLock(dir, async () => {
    await mkdir(dir, { recursive: true })
    const taken = await collectTakenNames(dir)
    const { groups: existing } = await listGroups()
    const existingById = new Map(existing.map((g) => [g.id, g]))

    const result: QuickPhraseImportResultData = {
      importedGroups: 0,
      importedItems: 0,
      overwrittenGroups: 0,
      skippedGroups: 0,
      renamedGroups: 0,
      warnings: [...pending.warnings]
    }

    for (const g of pending.groups) {
      const gf = g.groupFile
      const rawName = sanitizeGroupName(gf.group.name)
      const conflict =
        existingById.has(gf.group.id) || taken.has(canonicalName(rawName))

      if (conflict && strategy === 'skip') {
        result.skippedGroups++
        continue
      }

      let name = rawName
      let keepId = gf.group.id

      if (conflict && strategy === 'rename') {
        name = uniqueImportName(rawName, taken)
        keepId = newId('group')
        result.renamedGroups++
      } else if (conflict && strategy === 'overwrite') {
        // 覆盖时保留本地规范名，避免已有配置引用失效
        const localName = await findNameByGroupId(dir, keepId)
        name = localName ?? rawName
        result.overwrittenGroups++
      }

      gf.group.name = name
      gf.group.id = keepId
      gf.group.updatedAt = nowIso()

      const meta = normalizeMetaFile(g.metaFile, keepId)
      meta.updatedAt = nowIso()
      // 只保留仍存在的条目统计
      const valid = new Set(gf.items.map((i) => i.id))
      for (const id of Object.keys(meta.statsById)) {
        if (!valid.has(id)) delete meta.statsById[id]
      }
      for (const it of gf.items) {
        if (!meta.statsById[it.id]) meta.statsById[it.id] = emptyStats()
      }
      reindex(gf.items)

      await writeJsonAtomic(groupPathOf(dir, name), gf)
      await writeJsonAtomic(metaPathOf(dir, name), meta)
      taken.add(canonicalName(name))
      result.importedGroups++
      result.importedItems += gf.items.length
    }

    pendingImports.delete(token)
    mlog(
      TAG,
      `导入完成：新增/覆盖 ${result.importedGroups} 组 ${result.importedItems} 条，跳过 ${result.skippedGroups}，改名 ${result.renamedGroups}`
    )
    return result
  })
}

// ————————————————————————————————————————
// 清理
// ————————————————————————————————————————

/** 只删结构校验通过的分组与 meta，绝不递归删用户自选目录 */
export async function clearLibrary(): Promise<number> {
  const dir = resolveDataDir()
  if (!dir) return 0
  return withDirLock(dir, async () => {
    if (!existsSync(dir)) return 0
    const entries = await readdir(dir).catch(() => [] as string[])
    let deleted = 0
    for (const fileName of entries) {
      if (!isGroupFileName(fileName)) continue
      const base = basename(fileName, extname(fileName))
      try {
        const gf = normalizeGroupFile(await readJsonFile(join(dir, fileName)), base)
        if (!gf) continue
      } catch {
        continue
      }
      await rm(join(dir, fileName), { force: true })
      await rm(metaPathOf(dir, base), { force: true })
      deleted++
    }
    mlog(TAG, `清理快捷短语库，删除 ${deleted} 个分组`)
    return deleted
  })
}

/** 供 handler 把 QuickPhraseError 转成错误码 */
export function errorCodeOf(e: unknown): { error: string; code?: string } {
  if (e instanceof QuickPhraseError) return { error: e.message, code: e.code }
  return { error: e instanceof Error ? e.message : String(e), code: 'IO_ERROR' }
}

export { QuickPhraseError }
