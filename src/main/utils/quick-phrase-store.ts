/**
 * 快捷短语库存储层（SQLite 版）
 *
 * 分组 / 条目 / 统计分别落在 workbench.db 的三张表里：
 *   tool_quick_phrase_groups / _items / _item_stats
 * 旧版「分组名即文件名 + .json/.meta.json 双文件 + 目录锁 + 原子 rename」
 * 全部由 withTransaction() + ON DELETE CASCADE 取代。
 *
 * 对外导出签名与返回结构完全保持不变，因此 quick-phrase.ts handler、
 * 管理页面、导入导出信封（format: 'xxdl-tools.quick-phrase'）都零改动。
 */

import { readFile, stat } from 'fs/promises'
import { basename, extname } from 'path'
import { QUICK_PHRASE_SCHEMA_VERSION } from '../../shared/types/quick-phrase'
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
import { getDb } from '../db/connection'
import { withTransaction } from '../db/transaction'
import { mlog } from './logger'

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
//
// SQL 版不再有独立的短语库目录：所有数据都在 workbench.db。
// 这里保留 dataDir 字段只是为了让「打开目录」按钮和既有配置结构仍可用，
// 它指向工作台的数据根目录（能看到 workbench.db），不再参与读写。
// ————————————————————————————————————————

export function defaultDataDir(): string {
  return getDataRootDir()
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

/** 恒返回工作台数据根目录（不再有「未初始化」状态） */
export function resolveDataDir(): string {
  return getDataRootDir()
}

export function requireDataDir(): string {
  return getDataRootDir()
}

/** 兼容旧入口：只记录一次用户的选择，不再创建/切换任何目录 */
export async function initializeDataDir(input: string): Promise<void> {
  if (typeof input !== 'string' || !input.trim()) {
    throw new QuickPhraseError('数据目录不能为空', 'INVALID_PARAMS')
  }
  const prev = readConfig()
  writeConfig({
    ...prev,
    schemaVersion: 1,
    dataDir: input.trim(),
    initializedAt: new Date().toISOString()
  })
  mlog(TAG, `已记录数据目录 ${input.trim()}（实际数据统一存于 workbench.db）`)
}

export function patchConfig(patch: QuickPhraseConfigPatch): void {
  writeConfig({ ...readConfig(), ...patch })
}

// ————————————————————————————————————————
// 全局快捷键绑定
//
// 绑定继续留在 tool_quick_phrase_config.data_json.hotkeys 里：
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

export function clearHotkeys(): void {
  const n = readHotkeys().length
  if (n === 0) return
  writeHotkeys([])
  mlog(TAG, `短语库已清空，解绑 ${n} 条快捷键`)
}

export function pruneHotkeysByGroup(groupId: string): boolean {
  const before = readHotkeys()
  const after = before.filter((b) => b.groupId !== groupId)
  if (after.length === before.length) return false
  writeHotkeys(after)
  mlog(TAG, `分组 ${groupId} 已删除，清理其 ${before.length - after.length} 条快捷键绑定`)
  return true
}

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
// 名称消毒（不再是文件名，但仍用于校验 / 截断 / 重名判定）
// ————————————————————————————————————————

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i
const MAX_NAME_CHARS = 100

export function sanitizeGroupName(input: string): string {
  if (typeof input !== 'string') throw new QuickPhraseError('分组名称无效', 'INVALID_NAME')

  let name = input
    .normalize('NFC')
    .replace(/\.meta\.json$/i, '')
    .replace(/\.json$/i, '')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[\s.]+|[\s.]+$/g, '')

  if (!name) throw new QuickPhraseError('分组名称不能为空', 'INVALID_NAME')
  if (WINDOWS_RESERVED.test(name)) name = `_${name}`
  if (/\.meta$/i.test(name)) name = `${name}-分组`

  name = Array.from(name).slice(0, MAX_NAME_CHARS).join('')
  name = name.replace(/[\s.]+$/g, '')
  if (!name) throw new QuickPhraseError('分组名称无效', 'INVALID_NAME')
  return name
}

function canonicalName(value: string): string {
  return value.normalize('NFC').toLowerCase()
}

function uniqueImportName(base: string, taken: Set<string>): string {
  if (!taken.has(canonicalName(base))) return base
  for (let i = 2; i < 10000; i++) {
    const candidate = `${base} (${i})`
    if (!taken.has(canonicalName(candidate))) return candidate
  }
  return `${base} (${Date.now()})`
}

// ————————————————————————————————————————
// 通用小工具（与旧版一致）
// ————————————————————————————————————————

function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 11)}`
}

function nowIso(): string {
  return new Date().toISOString()
}

function toMs(iso: string | null | undefined): number {
  const n = Date.parse(iso ?? '')
  return Number.isFinite(n) ? n : Date.now()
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
  const rawById =
    obj.groupId === groupId && obj.statsById && typeof obj.statsById === 'object'
      ? (obj.statsById as Record<string, unknown>)
      : {}

  const statsById: Record<string, QuickPhraseItemStats> = {}
  for (const [key, value] of Object.entries(rawById)) {
    if (!value || typeof value !== 'object') continue
    const s = value as Record<string, unknown>
    const num = (v: unknown): number =>
      typeof v === 'number' && isFinite(v) && v > 0 ? Math.floor(v) : 0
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

/** 重排 sortOrder 为 1000/2000/3000… */
function reindex(items: QuickPhraseItem[]): void {
  const sorted = [...items].sort((a, b) => a.sortOrder - b.sortOrder)
  sorted.forEach((it, i) => {
    it.sortOrder = (i + 1) * 1000
  })
}

// ————————————————————————————————————————
// SQL 底层读写
// ————————————————————————————————————————

type GroupShape = QuickPhraseGroupFile['group']

type GroupRow = {
  id: string
  name: string
  data_json: string
  created_at: number
  updated_at: number
}
type ItemRow = { id: string; group_id: string; data_json: string }
type StatsRow = { item_id: string; data_json: string }

function getGroupRow(groupId: string): GroupRow | null {
  const row = getDb()
    .prepare('SELECT * FROM tool_quick_phrase_groups WHERE id = ?')
    .get(groupId) as unknown as GroupRow | undefined
  return row ?? null
}

function getGroupRowByName(name: string): GroupRow | null {
  const row = getDb()
    .prepare('SELECT * FROM tool_quick_phrase_groups WHERE name = ? COLLATE NOCASE')
    .get(name) as unknown as GroupRow | undefined
  return row ?? null
}

function listGroupRows(): GroupRow[] {
  return getDb()
    .prepare('SELECT * FROM tool_quick_phrase_groups ORDER BY name COLLATE NOCASE')
    .all() as unknown as GroupRow[]
}

function parseGroup(row: GroupRow): GroupShape {
  const fallback: GroupShape = {
    id: row.id,
    name: row.name,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString()
  }
  try {
    const v = JSON.parse(row.data_json) as Record<string, unknown>
    return {
      id: row.id,
      name: typeof v.name === 'string' ? v.name : row.name,
      createdAt: typeof v.createdAt === 'string' ? v.createdAt : fallback.createdAt,
      updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt : fallback.updatedAt
    }
  } catch {
    return fallback
  }
}

function parseItem(row: ItemRow): QuickPhraseItem {
  try {
    const v = JSON.parse(row.data_json) as QuickPhraseItem
    if (v && typeof v.id === 'string' && Array.isArray(v.tags)) return v
  } catch {
    /* 落到兜底 */
  }
  return {
    id: row.id,
    title: '',
    content: '',
    tags: [],
    pinned: false,
    favorite: false,
    sortOrder: 0,
    createdAt: nowIso(),
    updatedAt: nowIso()
  }
}

function listItemRows(groupId: string): ItemRow[] {
  return getDb()
    .prepare(
      'SELECT id, group_id, data_json FROM tool_quick_phrase_items WHERE group_id = ? ORDER BY sort_order, rowid'
    )
    .all(groupId) as unknown as ItemRow[]
}

function readStatsMap(groupId: string): Record<string, QuickPhraseItemStats> {
  const rows = getDb()
    .prepare(
      `SELECT s.item_id, s.data_json FROM tool_quick_phrase_item_stats s
       JOIN tool_quick_phrase_items i ON i.id = s.item_id
       WHERE i.group_id = ?`
    )
    .all(groupId) as unknown as StatsRow[]
  const out: Record<string, QuickPhraseItemStats> = {}
  for (const row of rows) {
    try {
      out[row.item_id] = JSON.parse(row.data_json) as QuickPhraseItemStats
    } catch {
      /* 跳过损坏行 */
    }
  }
  return out
}

function readOneStats(itemId: string): QuickPhraseItemStats {
  const row = getDb()
    .prepare('SELECT data_json FROM tool_quick_phrase_item_stats WHERE item_id = ?')
    .get(itemId) as unknown as StatsRow | undefined
  if (!row) return emptyStats()
  try {
    return JSON.parse(row.data_json) as QuickPhraseItemStats
  } catch {
    return emptyStats()
  }
}

function readAllStats(): Map<string, QuickPhraseItemStats> {
  const rows = getDb()
    .prepare('SELECT item_id, data_json FROM tool_quick_phrase_item_stats')
    .all() as unknown as StatsRow[]
  const out = new Map<string, QuickPhraseItemStats>()
  for (const row of rows) {
    try {
      out.set(row.item_id, JSON.parse(row.data_json) as QuickPhraseItemStats)
    } catch {
      /* 跳过损坏行 */
    }
  }
  return out
}

function itemExists(itemId: string): boolean {
  return !!getDb()
    .prepare('SELECT 1 FROM tool_quick_phrase_items WHERE id = ?')
    .get(itemId)
}

function insertGroup(group: GroupShape): void {
  getDb()
    .prepare(
      `INSERT INTO tool_quick_phrase_groups
       (id, name, data_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`
    )
    .run(group.id, group.name, JSON.stringify(group), toMs(group.createdAt), toMs(group.updatedAt))
}

function updateGroup(group: GroupShape): void {
  getDb()
    .prepare(
      `UPDATE tool_quick_phrase_groups SET name = ?, data_json = ?, updated_at = ? WHERE id = ?`
    )
    .run(group.name, JSON.stringify(group), toMs(group.updatedAt), group.id)
}

/** 插入整组条目 + 统计（不清空，调用方负责先删） */
function insertPairItems(pair: QuickPhraseLoadedGroup): void {
  const db = getDb()
  const groupId = pair.groupFile.group.id
  const t = Date.now()
  const insertItem = db.prepare(
    `INSERT OR REPLACE INTO tool_quick_phrase_items
     (id, group_id, title, content, tags_json, data_json, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  const upsertStats = db.prepare(
    `INSERT INTO tool_quick_phrase_item_stats
     (item_id, edit_count, copy_count, data_json, last_used_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(item_id) DO UPDATE SET
       edit_count = excluded.edit_count, copy_count = excluded.copy_count,
       data_json = excluded.data_json, last_used_at = excluded.last_used_at,
       updated_at = excluded.updated_at`
  )
  for (const item of pair.groupFile.items) {
    insertItem.run(
      item.id,
      groupId,
      item.title,
      item.content,
      JSON.stringify(item.tags),
      JSON.stringify(item),
      item.sortOrder,
      toMs(item.createdAt),
      toMs(item.updatedAt)
    )
    const s = pair.metaFile.statsById[item.id] ?? emptyStats()
    upsertStats.run(
      item.id,
      s.editCount,
      s.copyCount,
      JSON.stringify(s),
      s.lastUsedAt ? toMs(s.lastUsedAt) : null,
      t
    )
  }
}

/** 整组覆盖写（DELETE items 会级联删掉 stats） */
function persistPair(pair: QuickPhraseLoadedGroup): void {
  const groupId = pair.groupFile.group.id
  getDb().prepare('DELETE FROM tool_quick_phrase_items WHERE group_id = ?').run(groupId)
  updateGroup(pair.groupFile.group)
  insertPairItems(pair)
}

/** 按 groupId 组装出与旧版完全一致的 { groupFile, metaFile } */
function loadPair(groupId: string): QuickPhraseLoadedGroup {
  const row = getGroupRow(groupId)
  if (!row) throw new QuickPhraseError('分组不存在', 'GROUP_NOT_FOUND')
  const items = listItemRows(groupId).map(parseItem)
  const statsById = readStatsMap(groupId)
  const valid = new Set(items.map((i) => i.id))
  for (const id of Object.keys(statsById)) {
    if (!valid.has(id)) delete statsById[id]
  }
  for (const item of items) {
    if (!statsById[item.id]) statsById[item.id] = emptyStats()
  }
  return {
    groupFile: {
      schemaVersion: QUICK_PHRASE_SCHEMA_VERSION,
      group: parseGroup(row),
      items
    },
    metaFile: {
      schemaVersion: QUICK_PHRASE_SCHEMA_VERSION,
      groupId,
      updatedAt: nowIso(),
      statsById
    }
  }
}

// ————————————————————————————————————————
// 分组列表
// ————————————————————————————————————————

export interface GroupListResult {
  groups: QuickPhraseGroupSummary[]
  warnings: string[]
}

export async function listGroups(): Promise<GroupListResult> {
  const groups: QuickPhraseGroupSummary[] = []
  for (const row of listGroupRows()) {
    const items = listItemRows(row.id).map(parseItem)
    let totalCopyCount = 0
    for (const s of Object.values(readStatsMap(row.id))) totalCopyCount += s.copyCount
    const g = parseGroup(row)
    groups.push({
      id: row.id,
      name: g.name,
      fileName: `${g.name}.json`, // 兼容字段：SQL 版已无文件
      itemCount: items.length,
      favoriteCount: items.filter((i) => i.favorite).length,
      pinnedCount: items.filter((i) => i.pinned).length,
      totalCopyCount,
      createdAt: g.createdAt,
      updatedAt: g.updatedAt
    })
  }
  groups.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
  return { groups, warnings: [] }
}

// ————————————————————————————————————————
// 分组 CRUD
// ————————————————————————————————————————

export async function createGroup(input: string): Promise<QuickPhraseLoadedGroup> {
  const name = sanitizeGroupName(input)
  return withTransaction(() => {
    if (getGroupRowByName(name)) {
      throw new QuickPhraseError(`已存在同名分组「${name}」`, 'NAME_CONFLICT')
    }
    const ts = nowIso()
    const group: GroupShape = { id: newId('group'), name, createdAt: ts, updatedAt: ts }
    try {
      insertGroup(group)
    } catch (e) {
      if (String(e).includes('UNIQUE')) {
        throw new QuickPhraseError(`已存在同名分组「${name}」`, 'NAME_CONFLICT')
      }
      throw e
    }
    mlog(TAG, `新建分组「${name}」`)
    return {
      groupFile: { schemaVersion: QUICK_PHRASE_SCHEMA_VERSION, group, items: [] },
      metaFile: {
        schemaVersion: QUICK_PHRASE_SCHEMA_VERSION,
        groupId: group.id,
        updatedAt: ts,
        statsById: {}
      }
    }
  })
}

export async function renameGroup(
  groupId: string,
  input: string
): Promise<QuickPhraseLoadedGroup> {
  const nextName = sanitizeGroupName(input)
  return withTransaction(() => {
    const row = getGroupRow(groupId)
    if (!row) throw new QuickPhraseError('分组不存在', 'GROUP_NOT_FOUND')
    if (canonicalName(row.name) === canonicalName(nextName)) return loadPair(groupId)

    const clash = getGroupRowByName(nextName)
    if (clash && clash.id !== groupId) {
      throw new QuickPhraseError(`已存在同名分组「${nextName}」`, 'NAME_CONFLICT')
    }

    const pair = loadPair(groupId)
    pair.groupFile.group.name = nextName
    pair.groupFile.group.updatedAt = nowIso()
    pair.metaFile.updatedAt = nowIso()
    updateGroup(pair.groupFile.group) // 只改名，条目与统计不动
    mlog(TAG, `分组重命名「${row.name}」→「${nextName}」`)
    return pair
  })
}

export async function deleteGroup(groupId: string): Promise<void> {
  const row = getGroupRow(groupId)
  if (!row) throw new QuickPhraseError('分组不存在', 'GROUP_NOT_FOUND')
  // ON DELETE CASCADE 自动删掉该组的 items 与 item_stats
  getDb().prepare('DELETE FROM tool_quick_phrase_groups WHERE id = ?').run(groupId)
  mlog(TAG, `删除分组「${row.name}」`)
}

export async function loadGroup(groupId: string): Promise<QuickPhraseLoadedGroup> {
  return loadPair(groupId)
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
  return withTransaction(() => {
    const pair = loadPair(groupId)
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
          affected.push(it.id)
        }
        break
      }
      default:
        throw new QuickPhraseError('未知的变更类型', 'INVALID_PARAMS')
    }

    pair.groupFile.group.updatedAt = ts
    pair.metaFile.updatedAt = ts
    persistPair(pair)
    return { group: pair, affectedItemIds: affected }
  })
}

/** 条目连同统计移动到目标分组；目标 ID 冲突时重建条目 ID */
export async function moveItems(
  sourceGroupId: string,
  targetGroupId: string,
  itemIds: string[]
): Promise<{ source: QuickPhraseLoadedGroup; target: QuickPhraseLoadedGroup }> {
  if (sourceGroupId === targetGroupId) {
    throw new QuickPhraseError('源分组与目标分组相同', 'INVALID_PARAMS')
  }
  return withTransaction(() => {
    const src = loadPair(sourceGroupId)
    const dst = loadPair(targetGroupId)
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

    persistPair(src)
    persistPair(dst)

    mlog(TAG, `移动 ${moving.length} 条短语：${src.groupFile.group.name} → ${dst.groupFile.group.name}`)
    return { source: src, target: dst }
  })
}

// ————————————————————————————————————————
// 统计上报
// ————————————————————————————————————————

export async function reportStats(deltas: QuickPhraseStatsDelta[]): Promise<number> {
  if (!Array.isArray(deltas) || deltas.length === 0) return 0

  const byGroup = new Map<string, QuickPhraseStatsDelta[]>()
  for (const d of deltas) {
    if (!d || typeof d.groupId !== 'string' || typeof d.itemId !== 'string') continue
    const list = byGroup.get(d.groupId) ?? []
    list.push(d)
    byGroup.set(d.groupId, list)
  }
  if (byGroup.size === 0) return 0

  return withTransaction(() => {
    const db = getDb()
    const upsert = db.prepare(
      `INSERT INTO tool_quick_phrase_item_stats
       (item_id, edit_count, copy_count, data_json, last_used_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(item_id) DO UPDATE SET
         edit_count = excluded.edit_count, copy_count = excluded.copy_count,
         data_json = excluded.data_json, last_used_at = excluded.last_used_at,
         updated_at = excluded.updated_at`
    )
    let accepted = 0
    for (const [groupId, list] of byGroup) {
      if (!getGroupRow(groupId)) continue
      for (const d of list) {
        if (!itemExists(d.itemId)) continue // 条目已删，统计作废（外键约束）
        const cur = readOneStats(d.itemId)
        cur.editCount += typeof d.editDelta === 'number' && d.editDelta > 0 ? Math.floor(d.editDelta) : 0
        cur.copyCount += typeof d.copyDelta === 'number' && d.copyDelta > 0 ? Math.floor(d.copyDelta) : 0
        if (d.lastEditedAt) cur.lastEditedAt = d.lastEditedAt
        if (d.lastCopiedAt) {
          cur.lastCopiedAt = d.lastCopiedAt
          cur.lastUsedAt = d.lastCopiedAt
        }
        upsert.run(
          d.itemId,
          cur.editCount,
          cur.copyCount,
          JSON.stringify(cur),
          cur.lastUsedAt ? toMs(cur.lastUsedAt) : null,
          Date.now()
        )
        accepted++
      }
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
  const kw = query.trim().toLowerCase()
  const max = typeof limit === 'number' && limit > 0 ? Math.min(limit, 1000) : DEFAULT_SEARCH_LIMIT
  if (!kw) return { query, total: 0, truncated: false, results: [] }

  const rows = getDb()
    .prepare(
      `SELECT i.id, i.group_id, i.data_json, g.name AS group_name
       FROM tool_quick_phrase_items i
       JOIN tool_quick_phrase_groups g ON g.id = i.group_id`
    )
    .all() as unknown as (ItemRow & { group_name: string })[]
  const statsByItem = readAllStats()
  let total = 0
  const scored: { result: QuickPhraseSearchResult; score: number }[] = []

  for (const row of rows) {
    const item = parseItem(row)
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
        key: `${row.group_id}:${item.id}`,
        groupId: row.group_id,
        groupName: row.group_name,
        item,
        stats: statsByItem.get(item.id) ?? emptyStats(),
        matchedFields
      },
      score
    })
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
// 导出（信封保持不变，后续旧数据导入方法可复用同一格式）
// ————————————————————————————————————————

export async function buildBackup(
  scope: 'group' | 'library',
  groupId?: string
): Promise<QuickPhraseBackupFile> {
  const groups: QuickPhraseBackupGroup[] = []
  if (scope === 'library') {
    const { groups: summaries } = await listGroups()
    for (const s of summaries) groups.push(await loadGroup(s.id))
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
  return `\uFEFF${rows.join('\r\n')}\r\n`
}

// ————————————————————————————————————————
// 导入（读用户选的文件仍走 fs，写库走 SQL 单事务）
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
    const gf = normalizeGroupFile(obj, basename(filePath, extname(filePath)))
    if (!gf) throw new QuickPhraseError('不是有效的快捷短语备份文件', 'INVALID_FILE')
    groups.push({ groupFile: gf, metaFile: normalizeMetaFile(null, gf.group.id) })
    warnings.push('按单个分组文件解析')
  }

  if (groups.length === 0) throw new QuickPhraseError('备份文件中没有可用分组', 'INVALID_FILE')

  const taken = new Set(listGroupRows().map((r) => canonicalName(r.name)))
  const existingIds = new Set(listGroupRows().map((r) => r.id))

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

  return { token, sourceName: basename(filePath), groups: preview, warnings }
}

export async function applyImport(
  token: string,
  strategy: QuickPhraseConflictStrategy
): Promise<QuickPhraseImportResultData> {
  gcPendingImports()
  const pending = pendingImports.get(token)
  if (!pending) throw new QuickPhraseError('导入预览已过期，请重新选择文件', 'INVALID_PARAMS')

  return withTransaction(() => {
    const db = getDb()
    const taken = new Set(listGroupRows().map((r) => canonicalName(r.name)))
    const existingById = new Set(listGroupRows().map((r) => r.id))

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
      const conflict = existingById.has(gf.group.id) || taken.has(canonicalName(rawName))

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
        const local = getGroupRow(keepId)
        name = local?.name ?? rawName // 覆盖时保留本地规范名
        result.overwrittenGroups++
      }

      gf.group.name = name
      gf.group.id = keepId
      gf.group.updatedAt = nowIso()

      const meta = normalizeMetaFile(g.metaFile, keepId)
      meta.updatedAt = nowIso()
      const valid = new Set(gf.items.map((i) => i.id))
      for (const id of Object.keys(meta.statsById)) {
        if (!valid.has(id)) delete meta.statsById[id]
      }
      for (const it of gf.items) {
        if (!meta.statsById[it.id]) meta.statsById[it.id] = emptyStats()
      }
      reindex(gf.items)

      const pair: QuickPhraseLoadedGroup = { groupFile: gf, metaFile: meta }
      if (existingById.has(keepId)) {
        // 覆盖：先清掉旧条目（级联删统计），再更新分组行
        db.prepare('DELETE FROM tool_quick_phrase_items WHERE group_id = ?').run(keepId)
        updateGroup(gf.group)
      } else {
        insertGroup(gf.group)
        existingById.add(keepId)
      }
      insertPairItems(pair)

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

/** 清掉三张表，返回删前的分组数；不再依赖任何目录（同步版供单事务清空复用） */
export function clearLibrarySync(): number {
  return withTransaction(() => {
    const db = getDb()
    const row = db
      .prepare('SELECT COUNT(*) AS c FROM tool_quick_phrase_groups')
      .get() as unknown as { c: number }
    db.prepare('DELETE FROM tool_quick_phrase_item_stats').run()
    db.prepare('DELETE FROM tool_quick_phrase_items').run()
    db.prepare('DELETE FROM tool_quick_phrase_groups').run()
    mlog(TAG, `清理快捷短语库，删除 ${row.c} 个分组`)
    return row.c
  })
}

export async function clearLibrary(): Promise<number> {
  return clearLibrarySync()
}

/** 供 handler 把 QuickPhraseError 转成错误码 */
export function errorCodeOf(e: unknown): { error: string; code?: string } {
  if (e instanceof QuickPhraseError) return { error: e.message, code: e.code }
  return { error: e instanceof Error ? e.message : String(e), code: 'IO_ERROR' }
}

export { QuickPhraseError }
