/**
 * 快捷短语库存储层（SQLite 版）
 *
 * 分组 / 条目 / 统计分别落在 workbench.db 的三张表里：
 *   tool_quick_phrase_groups / _items / _item_stats
 *
 * 2026-12-09 起三表不再有 data_json 快照，业务字段全部是真实列
 * （items 的 pinned / favorite、stats 的 last_edited_at / last_copied_at 都是列）；
 * 备份文件同时改为 v2 扁平格式（一行一条短语），旧 v1 信封与
 * `<分组名>.json + .meta.json` 目录仅保留兼容读取。
 */

import { readFile, readdir, stat } from 'fs/promises'
import { basename, dirname, extname, join } from 'path'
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
  QuickPhraseFlatBackup,
  QuickPhraseFlatGroup,
  QuickPhraseFlatItem,
  QuickPhraseBackupGroup,
  QuickPhraseConflictStrategy,
  QuickPhraseConfigPatch,
  QuickPhraseHotkeyBinding,
  QuickPhraseImportMode,
  QuickPhraseImportPreviewGroup,
  QuickPhraseImportResultData
} from '../../shared/types/quick-phrase'
import { getToolData, setToolData } from '../storage'
import { getDataRootDir } from './paths'
import { scanDirectory } from './fs-scan'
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
/** 单次导入（文件夹）累计读取上限 */
const MAX_IMPORT_TOTAL_BYTES = 60 * 1024 * 1024
/** 单次导入最多解析的分组文件数 */
const MAX_IMPORT_FILES = 500
/** 文件夹导入的递归深度上限 */
const MAX_IMPORT_DEPTH = 3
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
// 绑定继续留在 tool_config.data_json.hotkeys 里：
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

/** 列里的毫秒时间戳 → ISO 字符串；空/非法 → null */
function fromMs(ms: number | null | undefined): string | null {
  return typeof ms === 'number' && Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

/** 列里的 ms 时间戳 → ISO 字符串（created_at / updated_at 这类 NOT NULL 列） */
function fromMsRequired(ms: number | null | undefined): string {
  return fromMs(ms) ?? nowIso()
}

/** tags_json 列 → 字符串数组；损坏数据只当作空标签，不让整组读取失败 */
function parseTags(text: string): string[] {
  try {
    const value = JSON.parse(text) as unknown
    if (!Array.isArray(value)) return []
    return value.filter((t): t is string => typeof t === 'string' && t.trim() !== '')
  } catch {
    return []
  }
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
  // 老版本 / 手写 meta 可能没有 groupId：此时只按文件名配对，允许套用；
  // 明确写了别的 groupId 则整份丢弃（沿用 docs/plans/02「ID 不一致的 meta 不得套用」）。
  const declared = typeof obj.groupId === 'string' ? obj.groupId : ''
  const usable = declared === '' || declared === groupId
  const rawById =
    usable && obj.statsById && typeof obj.statsById === 'object'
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
  created_at: number
  updated_at: number
}
type ItemRow = {
  id: string
  group_id: string
  title: string
  content: string
  tags_json: string
  pinned: number
  favorite: number
  sort_order: number
  created_at: number
  updated_at: number
}
type StatsRow = {
  item_id: string
  edit_count: number
  copy_count: number
  last_edited_at: number | null
  last_copied_at: number | null
  last_used_at: number | null
  updated_at: number
}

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
  return {
    id: row.id,
    name: row.name,
    createdAt: fromMsRequired(row.created_at),
    updatedAt: fromMsRequired(row.updated_at)
  }
}

function parseItem(row: ItemRow): QuickPhraseItem {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    tags: parseTags(row.tags_json),
    pinned: row.pinned === 1,
    favorite: row.favorite === 1,
    sortOrder: row.sort_order,
    createdAt: fromMsRequired(row.created_at),
    updatedAt: fromMsRequired(row.updated_at)
  }
}

/** 统计行 → 对象（列即真源，不再有 JSON 快照） */
function statsFromRow(row: StatsRow): QuickPhraseItemStats {
  return {
    editCount: row.edit_count,
    copyCount: row.copy_count,
    lastEditedAt: fromMs(row.last_edited_at),
    lastCopiedAt: fromMs(row.last_copied_at),
    lastUsedAt: fromMs(row.last_used_at)
  }
}

function listItemRows(groupId: string): ItemRow[] {
  return getDb()
    .prepare(
      'SELECT * FROM tool_quick_phrase_items WHERE group_id = ? ORDER BY sort_order, rowid'
    )
    .all(groupId) as unknown as ItemRow[]
}

function readStatsMap(groupId: string): Record<string, QuickPhraseItemStats> {
  const rows = getDb()
    .prepare(
      `SELECT s.* FROM tool_quick_phrase_item_stats s
       JOIN tool_quick_phrase_items i ON i.id = s.item_id
       WHERE i.group_id = ?`
    )
    .all(groupId) as unknown as StatsRow[]
  const out: Record<string, QuickPhraseItemStats> = {}
  for (const row of rows) out[row.item_id] = statsFromRow(row)
  return out
}

function readOneStats(itemId: string): QuickPhraseItemStats {
  const row = getDb()
    .prepare('SELECT * FROM tool_quick_phrase_item_stats WHERE item_id = ?')
    .get(itemId) as unknown as StatsRow | undefined
  return row ? statsFromRow(row) : emptyStats()
}

function readAllStats(): Map<string, QuickPhraseItemStats> {
  const rows = getDb()
    .prepare('SELECT * FROM tool_quick_phrase_item_stats')
    .all() as unknown as StatsRow[]
  const out = new Map<string, QuickPhraseItemStats>()
  for (const row of rows) out.set(row.item_id, statsFromRow(row))
  return out
}

function itemExists(itemId: string): boolean {
  return !!getDb()
    .prepare('SELECT 1 FROM tool_quick_phrase_items WHERE id = ?')
    .get(itemId)
}

/** 该条目当前属于哪个分组；条目不存在返回 null */
function itemOwnerGroupId(itemId: string): string | null {
  const row = getDb()
    .prepare('SELECT group_id FROM tool_quick_phrase_items WHERE id = ?')
    .get(itemId) as unknown as { group_id: string } | undefined
  return row?.group_id ?? null
}

function insertGroup(group: GroupShape): void {
  getDb()
    .prepare(
      `INSERT INTO tool_quick_phrase_groups (id, name, created_at, updated_at)
       VALUES (?, ?, ?, ?)`
    )
    .run(group.id, group.name, toMs(group.createdAt), toMs(group.updatedAt))
}

function updateGroup(group: GroupShape): void {
  getDb()
    .prepare(`UPDATE tool_quick_phrase_groups SET name = ?, updated_at = ? WHERE id = ?`)
    .run(group.name, toMs(group.updatedAt), group.id)
}

/** 插入整组条目 + 统计（不清空，调用方负责先删） */
function insertPairItems(pair: QuickPhraseLoadedGroup): void {
  const db = getDb()
  const groupId = pair.groupFile.group.id
  const t = Date.now()
  const insertItem = db.prepare(
    `INSERT OR REPLACE INTO tool_quick_phrase_items
     (id, group_id, title, content, tags_json, pinned, favorite, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  const upsertStats = db.prepare(
    `INSERT INTO tool_quick_phrase_item_stats
     (item_id, edit_count, copy_count, last_edited_at, last_copied_at, last_used_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(item_id) DO UPDATE SET
       edit_count = excluded.edit_count, copy_count = excluded.copy_count,
       last_edited_at = excluded.last_edited_at, last_copied_at = excluded.last_copied_at,
       last_used_at = excluded.last_used_at, updated_at = excluded.updated_at`
  )
  for (const item of pair.groupFile.items) {
    insertItem.run(
      item.id,
      groupId,
      item.title,
      item.content,
      JSON.stringify(item.tags),
      item.pinned ? 1 : 0,
      item.favorite ? 1 : 0,
      item.sortOrder,
      toMs(item.createdAt),
      toMs(item.updatedAt)
    )
    const s = pair.metaFile.statsById[item.id] ?? emptyStats()
    upsertStats.run(
      item.id,
      s.editCount,
      s.copyCount,
      s.lastEditedAt ? toMs(s.lastEditedAt) : null,
      s.lastCopiedAt ? toMs(s.lastCopiedAt) : null,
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
  // 列化之后可以直接在 SQL 里聚合，不用再逐组解析 JSON（原来是 N+1 查询）
  const rows = getDb()
    .prepare(
      `SELECT g.id, g.name, g.created_at, g.updated_at,
              COUNT(i.id) AS item_count,
              COALESCE(SUM(i.favorite), 0) AS favorite_count,
              COALESCE(SUM(i.pinned), 0) AS pinned_count,
              COALESCE(SUM(s.copy_count), 0) AS total_copy_count
         FROM tool_quick_phrase_groups g
         LEFT JOIN tool_quick_phrase_items i ON i.group_id = g.id
         LEFT JOIN tool_quick_phrase_item_stats s ON s.item_id = i.id
        GROUP BY g.id`
    )
    .all() as unknown as {
    id: string
    name: string
    created_at: number
    updated_at: number
    item_count: number
    favorite_count: number
    pinned_count: number
    total_copy_count: number
  }[]

  const groups: QuickPhraseGroupSummary[] = rows.map((row) => ({
    id: row.id,
    name: row.name,
    fileName: `${row.name}.json`, // 兼容字段：SQL 版已无文件
    itemCount: Number(row.item_count ?? 0),
    favoriteCount: Number(row.favorite_count ?? 0),
    pinnedCount: Number(row.pinned_count ?? 0),
    totalCopyCount: Number(row.total_copy_count ?? 0),
    createdAt: fromMsRequired(row.created_at),
    updatedAt: fromMsRequired(row.updated_at)
  }))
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
       (item_id, edit_count, copy_count, last_edited_at, last_copied_at, last_used_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(item_id) DO UPDATE SET
         edit_count = excluded.edit_count, copy_count = excluded.copy_count,
         last_edited_at = excluded.last_edited_at, last_copied_at = excluded.last_copied_at,
         last_used_at = excluded.last_used_at, updated_at = excluded.updated_at`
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
          cur.lastEditedAt ? toMs(cur.lastEditedAt) : null,
          cur.lastCopiedAt ? toMs(cur.lastCopiedAt) : null,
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
      `SELECT i.*, g.name AS group_name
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
// 导出（v2 扁平格式：groups[] + items[]，一行一条短语，统计并列）
//
// 旧 v1 信封（groups[].{groupFile, metaFile}）不再导出，但仍能被导入端识别，
// 见下方 classifyJson 的兼容分支。
// ————————————————————————————————————————

export async function buildBackup(
  scope: 'group' | 'library',
  groupId?: string
): Promise<QuickPhraseFlatBackup> {
  const pairs: QuickPhraseLoadedGroup[] = []
  if (scope === 'library') {
    const { groups: summaries } = await listGroups()
    for (const s of summaries) pairs.push(await loadGroup(s.id))
  } else {
    if (!groupId) throw new QuickPhraseError('缺少分组 ID', 'INVALID_PARAMS')
    pairs.push(await loadGroup(groupId))
  }

  const groups: QuickPhraseFlatGroup[] = []
  const items: QuickPhraseFlatItem[] = []
  for (const pair of pairs) {
    groups.push({ ...pair.groupFile.group })
    for (const item of pair.groupFile.items) {
      const stats = pair.metaFile.statsById[item.id] ?? emptyStats()
      items.push({
        ...item,
        groupId: pair.groupFile.group.id,
        editCount: stats.editCount,
        copyCount: stats.copyCount,
        lastEditedAt: stats.lastEditedAt,
        lastCopiedAt: stats.lastCopiedAt,
        lastUsedAt: stats.lastUsedAt
      })
    }
  }

  return {
    format: 'xxdl-tools.quick-phrase',
    schemaVersion: 2,
    scope,
    exportedAt: nowIso(),
    groups,
    items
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
  'lastEditedAt',
  'lastCopiedAt',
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
        stats.lastEditedAt ?? '',
        stats.lastCopiedAt ?? '',
        stats.lastUsedAt ?? ''
      ]
        .map(csvCell)
        .join(',')
    )
  }
  return `\uFEFF${rows.join('\r\n')}\r\n`
}

// ————————————————————————————————————————
// 导入（文件 / 文件夹两种来源；同目录 meta 自动配对，写库走 SQL 单事务）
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

/** JSON 顶层分类：靠内容而不是文件名后缀，用户写的 `Meta.json` 也能识别 */
type ClassifiedJson =
  | { kind: 'envelope'; groups: QuickPhraseBackupGroup[] }
  | { kind: 'group'; groupFile: QuickPhraseGroupFile }
  | { kind: 'meta'; groupId: string; raw: unknown }
  | { kind: 'skip'; reason: string }

/**
 * v2 扁平备份 → 内部统一的 { groupFile, metaFile }。
 *
 * 不做第二套校验：把分组行与短语行拼回旧形状，仍交给
 * normalizeGroupFile / normalizeMetaFile 做类型、长度、条数上限的钳制。
 */
function flatToBackupGroups(
  raw: Record<string, unknown>,
  warnings: string[]
): QuickPhraseBackupGroup[] {
  const rawGroups = Array.isArray(raw.groups) ? raw.groups : []
  const rawItems = Array.isArray(raw.items) ? raw.items : []

  const rowsByGroup = new Map<string, Record<string, unknown>[]>()
  for (const row of rawItems) {
    if (!row || typeof row !== 'object') continue
    const r = row as Record<string, unknown>
    const gid = typeof r.groupId === 'string' ? r.groupId : ''
    if (!gid) continue
    const list = rowsByGroup.get(gid) ?? []
    list.push(r)
    rowsByGroup.set(gid, list)
  }

  const count = (v: unknown): number =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0
  const iso = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)

  const groups: QuickPhraseBackupGroup[] = []
  const known = new Set<string>()
  let index = 0

  for (const g of rawGroups) {
    if (!g || typeof g !== 'object') continue
    index++
    const groupRow = g as Record<string, unknown>
    const gid = typeof groupRow.id === 'string' ? groupRow.id : ''
    if (gid) known.add(gid)
    const rows = gid ? (rowsByGroup.get(gid) ?? []) : []

    const gf = normalizeGroupFile({ group: g, items: rows }, `导入分组${index}`)
    if (!gf) continue

    const statsById: Record<string, QuickPhraseItemStats> = {}
    for (const r of rows) {
      const id = typeof r.id === 'string' ? r.id : ''
      if (!id) continue
      statsById[id] = {
        editCount: count(r.editCount),
        copyCount: count(r.copyCount),
        lastEditedAt: iso(r.lastEditedAt),
        lastCopiedAt: iso(r.lastCopiedAt),
        lastUsedAt: iso(r.lastUsedAt)
      }
    }

    groups.push({
      groupFile: gf,
      metaFile: normalizeMetaFile(
        {
          schemaVersion: QUICK_PHRASE_SCHEMA_VERSION,
          groupId: gf.group.id,
          updatedAt: nowIso(),
          statsById
        },
        gf.group.id
      )
    })
  }

  let orphans = 0
  for (const [gid, rows] of rowsByGroup) if (!known.has(gid)) orphans += rows.length
  if (orphans > 0) warnings.push(`跳过 ${orphans} 条找不到所属分组的短语`)

  return groups
}

function classifyJson(
  raw: unknown,
  fallbackName: string,
  warnings: string[]
): ClassifiedJson {
  const obj = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null) as Record<
    string,
    unknown
  > | null
  if (!obj) return { kind: 'skip', reason: '内容不是 JSON 对象' }

  // v2 扁平备份：groups[] + items[]（一行一条短语，统计并列）
  if (obj.format === 'xxdl-tools.quick-phrase' && obj.schemaVersion === 2) {
    const groups = flatToBackupGroups(obj, warnings)
    if (groups.length === 0) return { kind: 'skip', reason: '扁平备份里没有可用分组' }
    return { kind: 'envelope', groups }
  }
  if (
    obj.format === 'xxdl-tools.quick-phrase' &&
    typeof obj.schemaVersion === 'number' &&
    obj.schemaVersion > 2
  ) {
    return {
      kind: 'skip',
      reason: `备份版本过高（v${obj.schemaVersion}），请升级应用`
    }
  }

  // v1 信封（仅兼容读取）：groups[].{ groupFile, metaFile }
  if (obj.format === 'xxdl-tools.quick-phrase' && Array.isArray(obj.groups)) {
    const groups: QuickPhraseBackupGroup[] = []
    for (const g of obj.groups) {
      if (!g || typeof g !== 'object') continue
      const gr = g as Record<string, unknown>
      const gf = normalizeGroupFile(gr.groupFile, `导入分组${groups.length + 1}`)
      if (!gf) continue
      groups.push({ groupFile: gf, metaFile: normalizeMetaFile(gr.metaFile, gf.group.id) })
    }
    if (groups.length === 0) return { kind: 'skip', reason: '备份文件里没有可用分组' }
    return { kind: 'envelope', groups }
  }

  if (Array.isArray(obj.items)) {
    const gf = normalizeGroupFile(obj, fallbackName)
    return gf ? { kind: 'group', groupFile: gf } : { kind: 'skip', reason: '分组结构无效' }
  }

  // 旧版统计文件：{ schemaVersion, groupId, updatedAt, statsById }
  if (obj.statsById && typeof obj.statsById === 'object') {
    return {
      kind: 'meta',
      groupId: typeof obj.groupId === 'string' ? obj.groupId : '',
      raw
    }
  }

  return { kind: 'skip', reason: '不是快捷短语分组或统计文件' }
}

/** 读一个 JSON 文件，累计字节受总量上限约束；解析失败按文件粒度报错 */
async function readJsonFile(filePath: string, budget: { bytes: number }): Promise<unknown> {
  const st = await stat(filePath).catch(() => null)
  if (!st || !st.isFile()) throw new QuickPhraseError('文件不存在', 'INVALID_FILE')
  if (st.size > MAX_IMPORT_BYTES) throw new QuickPhraseError('文件过大（>20MB）', 'INVALID_FILE')
  budget.bytes += st.size
  if (budget.bytes > MAX_IMPORT_TOTAL_BYTES) {
    throw new QuickPhraseError('超出单次导入的数据总量限制（>60MB）', 'INVALID_FILE')
  }
  const text = await readFile(filePath, 'utf-8')
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  try {
    return JSON.parse(body)
  } catch {
    throw new QuickPhraseError('JSON 解析失败', 'INVALID_FILE')
  }
}

/** 文件名去掉扩展名与 `.meta` 尾巴，用于按名字配对 */
function sourceStem(filePath: string): string {
  return basename(filePath, extname(filePath)).replace(/\.meta$/i, '')
}

function isMetaFileName(name: string): boolean {
  const lower = name.toLowerCase()
  return lower.endsWith('.meta.json') || lower === 'meta.json'
}

function countStatItems(items: QuickPhraseItem[], meta: QuickPhraseMetaFile | null): number {
  if (!meta) return 0
  let n = 0
  for (const it of items) {
    const s = meta.statsById[it.id]
    if (s && (s.copyCount > 0 || s.editCount > 0)) n++
  }
  return n
}

/** 单文件模式：只额外读取同目录里「看起来是 meta」的文件，不扫整个目录 */
async function collectFileModePaths(filePath: string): Promise<string[]> {
  const dir = dirname(filePath)
  const names = await readdir(dir).catch(() => [] as string[])
  const metas = names.filter(isMetaFileName).map((n) => join(dir, n))
  const target = filePath.toLowerCase()
  return [filePath, ...metas.filter((p) => p.toLowerCase() !== target)]
}

interface RawGroupEntry {
  groupFile: QuickPhraseGroupFile
  metaFile: QuickPhraseMetaFile | null
  sourceFile: string
}

/**
 * 解析一组 JSON：按目录分桶，桶内先收集 meta，再按
 * 「meta.groupId → 文件名 stem」顺序给分组配对（meta 只与同目录分组配对）。
 * 信封文件自带 meta，直接展开。
 */
async function parseSourceFiles(
  files: string[],
  warnings: string[],
  warnLeftoverMeta: boolean
): Promise<{ entries: RawGroupEntry[]; groupFileCount: number }> {
  const budget = { bytes: 0 }
  const buckets = new Map<string, { file: string; json: ClassifiedJson }[]>()
  const entries: RawGroupEntry[] = []
  let groupFileCount = 0

  for (const file of files) {
    let raw: unknown
    try {
      raw = await readJsonFile(file, budget)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      warnings.push(`跳过 ${basename(file)}：${msg}`)
      if (e instanceof QuickPhraseError && /总量限制/.test(e.message)) break
      continue
    }

    const json = classifyJson(raw, sourceStem(file), warnings)
    if (json.kind === 'skip') {
      warnings.push(`跳过 ${basename(file)}：${json.reason}`)
      continue
    }

    if (json.kind === 'envelope') {
      groupFileCount++
      for (const g of json.groups) {
        entries.push({
          groupFile: g.groupFile,
          metaFile: g.metaFile,
          sourceFile: basename(file)
        })
      }
      continue
    }
    if (json.kind === 'group') groupFileCount++

    const dir = dirname(file)
    const list = buckets.get(dir) ?? []
    list.push({ file, json })
    buckets.set(dir, list)
  }

  for (const [dir, list] of buckets) {
    const metaByGroupId = new Map<string, { raw: unknown; file: string }>()
    const metaByStem = new Map<string, { raw: unknown; groupId: string; file: string }>()
    const groupFiles: { file: string; gf: QuickPhraseGroupFile }[] = []

    for (const item of list) {
      if (item.json.kind === 'meta') {
        const meta = item.json
        if (meta.groupId) metaByGroupId.set(meta.groupId, { raw: meta.raw, file: item.file })
        metaByStem.set(sourceStem(item.file).toLowerCase(), {
          raw: meta.raw,
          groupId: meta.groupId,
          file: item.file
        })
      } else if (item.json.kind === 'group') {
        groupFiles.push({ file: item.file, gf: item.json.groupFile })
      }
    }

    const usedMeta = new Set<string>()
    for (const g of groupFiles) {
      const gf = g.gf
      let picked = metaByGroupId.get(gf.group.id) ?? null
      let mismatched: { groupId: string; file: string } | null = null

      if (!picked) {
        const byStem = metaByStem.get(sourceStem(g.file).toLowerCase())
        if (byStem) {
          if (byStem.groupId && byStem.groupId !== gf.group.id) mismatched = byStem
          else picked = { raw: byStem.raw, file: byStem.file }
        }
      }

      if (picked) usedMeta.add(picked.file)
      if (mismatched) {
        // 已经定位到这份 meta，只是拒绝套用；不重复计入「没有匹配到分组」
        usedMeta.add(mismatched.file)
        warnings.push(
          `「${gf.group.name}」的 meta 分组 ID 不匹配（${basename(mismatched.file)}），已忽略统计`
        )
      }
      entries.push({
        groupFile: gf,
        metaFile: picked ? normalizeMetaFile(picked.raw, gf.group.id) : null,
        sourceFile: basename(g.file)
      })
    }

    if (groupFiles.length > 0 && warnLeftoverMeta) {
      const leftover = list.filter(
        (i) => i.json.kind === 'meta' && !usedMeta.has(i.file)
      ).length
      if (leftover > 0) {
        warnings.push(`目录「${basename(dir) || dir}」中有 ${leftover} 个 meta 文件没有匹配到分组`)
      }
    }
  }

  return { entries, groupFileCount }
}

/** 解析导入来源（单文件或文件夹），返回不透明 token（不把任意路径交给后续 IPC） */
export async function parseImportSource(
  inputPath: string,
  mode: QuickPhraseImportMode
): Promise<{
  token: string
  sourceName: string
  sourceKind: QuickPhraseImportMode
  sourceDir: string
  fileCount: number
  statsItemCount: number
  groups: QuickPhraseImportPreviewGroup[]
  warnings: string[]
}> {
  gcPendingImports()

  if (mode !== 'file' && mode !== 'directory') {
    throw new QuickPhraseError('未知的导入方式', 'INVALID_PARAMS')
  }
  const target = (inputPath ?? '').trim()
  if (!target) throw new QuickPhraseError('请选择要导入的位置', 'INVALID_PARAMS')

  const st = await stat(target).catch(() => null)
  if (!st) throw new QuickPhraseError('路径不存在，可能已被移动或删除', 'INVALID_FILE')

  const warnings: string[] = []
  let files: string[]
  let sourceName: string
  let sourceDir: string

  if (mode === 'file') {
    if (!st.isFile()) throw new QuickPhraseError('请选择 .json 备份文件', 'INVALID_FILE')
    if (!target.toLowerCase().endsWith('.json')) {
      throw new QuickPhraseError('仅支持导入 .json 备份文件', 'INVALID_FILE')
    }
    files = await collectFileModePaths(target)
    sourceName = basename(target)
    sourceDir = dirname(target)
  } else {
    if (!st.isDirectory()) throw new QuickPhraseError('请选择文件夹', 'INVALID_FILE')
    const scan = await scanDirectory({
      rootDir: target,
      extensions: ['json'],
      maxFiles: MAX_IMPORT_FILES,
      maxDepth: MAX_IMPORT_DEPTH,
      timeBudgetMs: 8000
    })
    files = scan.files.map((f) => f.path)
    sourceName = basename(target) || target
    sourceDir = target
    if (files.length === 0) {
      throw new QuickPhraseError('所选文件夹中没有 JSON 文件', 'INVALID_FILE')
    }
    if (scan.truncated) {
      warnings.push(
        `文件较多或目录较深，本次只解析前 ${files.length} 个 JSON（最多递归 ${MAX_IMPORT_DEPTH} 层）`
      )
    }
    if (scan.errors.length > 0) warnings.push(`${scan.errors.length} 个路径无法读取，已跳过`)
  }

  const { entries, groupFileCount } = await parseSourceFiles(files, warnings, mode === 'directory')

  if (entries.length === 0) {
    if (groupFileCount === 0) {
      throw new QuickPhraseError(
        mode === 'directory'
          ? `所选文件夹里只有统计文件（${files.length} 个 meta），没有分组 JSON`
          : '所选文件是统计文件（.meta.json），请选择对应的分组 JSON 或整个文件夹',
        'INVALID_FILE'
      )
    }
    throw new QuickPhraseError('没有可导入的分组', 'INVALID_FILE')
  }

  const taken = new Set(listGroupRows().map((r) => canonicalName(r.name)))
  const existingIds = new Set(listGroupRows().map((r) => r.id))
  const seenIds = new Set<string>()
  const preview: QuickPhraseImportPreviewGroup[] = []
  let statsItemCount = 0

  for (const entry of entries) {
    const gf = entry.groupFile
    if (seenIds.has(gf.group.id)) {
      gf.group.id = newId('group')
      warnings.push(`分组「${gf.group.name}」ID 重复，已重新生成`)
    }
    seenIds.add(gf.group.id)

    const key = canonicalName(gf.group.name)
    const conflict = existingIds.has(gf.group.id) || taken.has(key)
    const statsCount = countStatItems(gf.items, entry.metaFile)
    statsItemCount += statsCount
    // 批内同名：后出现的也按冲突处理，与 applyImport 的 taken 递增一致
    taken.add(key)

    preview.push({
      sourceGroupId: gf.group.id,
      name: gf.group.name,
      itemCount: gf.items.length,
      conflict,
      sourceFile: entry.sourceFile,
      statsCount
    })
  }

  const token = newId('imp')
  pendingImports.set(token, {
    groups: entries.map((e) => ({
      groupFile: e.groupFile,
      metaFile: e.metaFile ?? normalizeMetaFile(null, e.groupFile.group.id)
    })),
    warnings,
    createdAt: Date.now()
  })
  mlog(
    TAG,
    `导入预览（${mode}）：${sourceName} → ${entries.length} 个分组，` +
      `${preview.filter((p) => p.conflict).length} 个冲突，${statsItemCount} 条统计`
  )

  return {
    token,
    sourceName,
    sourceKind: mode,
    sourceDir,
    fileCount: groupFileCount,
    statsItemCount,
    groups: preview,
    warnings
  }
}

/** 解析阶段已校验过结构的 meta，换分组 id 时只改 groupId，统计原样保留 */
function rekeyMeta(meta: QuickPhraseMetaFile, groupId: string): QuickPhraseMetaFile {
  return { ...meta, groupId, updatedAt: nowIso(), statsById: { ...meta.statsById } }
}

/**
 * 批量导入时条目 id 可能跨文件重复（同一分组被导出多次，或覆盖同名分组后 id 复用）。
 * 命中的条目换新 id，并把统计搬到新键上，避免 INSERT OR REPLACE 把别的分组的行抢走。
 */
function claimItemIds(
  items: QuickPhraseItem[],
  meta: QuickPhraseMetaFile,
  ownGroupId: string,
  reserved: Set<string>
): void {
  for (const it of items) {
    const owner = itemOwnerGroupId(it.id)
    const clash = reserved.has(it.id) || (owner !== null && owner !== ownGroupId)
    if (!clash) {
      reserved.add(it.id)
      continue
    }
    const nextId = newId('phrase')
    const moved = meta.statsById[it.id]
    if (moved) {
      meta.statsById[nextId] = moved
      delete meta.statsById[it.id]
    }
    it.id = nextId
    reserved.add(nextId)
  }
}

export async function applyImport(
  token: string,
  strategy: QuickPhraseConflictStrategy
): Promise<QuickPhraseImportResultData> {
  gcPendingImports()
  const pending = pendingImports.get(token)
  if (!pending) throw new QuickPhraseError('导入预览已过期，请重新选择', 'INVALID_PARAMS')

  return withTransaction(() => {
    const db = getDb()
    const taken = new Set(listGroupRows().map((r) => canonicalName(r.name)))
    const existingById = new Set(listGroupRows().map((r) => r.id))
    /** 本次事务里已经分配出去的条目 id */
    const reserved = new Set<string>()

    const result: QuickPhraseImportResultData = {
      importedGroups: 0,
      importedItems: 0,
      overwrittenGroups: 0,
      skippedGroups: 0,
      renamedGroups: 0,
      restoredStatsItems: 0,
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

      const meta = rekeyMeta(g.metaFile, keepId)
      meta.updatedAt = nowIso()
      const valid = new Set(gf.items.map((i) => i.id))
      for (const id of Object.keys(meta.statsById)) {
        if (!valid.has(id)) delete meta.statsById[id]
      }
      for (const it of gf.items) {
        if (!meta.statsById[it.id]) meta.statsById[it.id] = emptyStats()
      }

      // 覆盖时先删旧条目（级联删统计），这样 claimItemIds 不会把本组自己的行当成「别人的」
      if (existingById.has(keepId)) {
        db.prepare('DELETE FROM tool_quick_phrase_items WHERE group_id = ?').run(keepId)
      }
      claimItemIds(gf.items, meta, keepId, reserved)
      reindex(gf.items)

      const pair: QuickPhraseLoadedGroup = { groupFile: gf, metaFile: meta }
      if (existingById.has(keepId)) {
        updateGroup(gf.group)
      } else {
        insertGroup(gf.group)
        existingById.add(keepId)
      }
      insertPairItems(pair)

      for (const it of gf.items) {
        const s = meta.statsById[it.id]
        if (s && (s.copyCount > 0 || s.editCount > 0)) result.restoredStatsItems++
      }

      taken.add(canonicalName(name))
      result.importedGroups++
      result.importedItems += gf.items.length
    }

    pendingImports.delete(token)
    mlog(
      TAG,
      `导入完成：新增/覆盖 ${result.importedGroups} 组 ${result.importedItems} 条，` +
        `跳过 ${result.skippedGroups}，改名 ${result.renamedGroups}，恢复统计 ${result.restoredStatsItems} 条`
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
