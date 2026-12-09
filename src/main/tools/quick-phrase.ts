/**
 * 快捷短语批量管理 - 主进程 IPC handlers
 *
 * 约定（与 file-rename / image-watermark 一致）：
 * - 业务入参声明为 unknown，逐字段收窄后再用
 * - 返回 { ok: true, ... } | { ok: false, error, code? }
 * - 日志走 mlog / mwarn / merror（打包版看不到 console）
 */

import { ipcMain, dialog, shell } from 'electron'
import { mkdir, writeFile } from 'fs/promises'
import { dirname, join } from 'path'
import { QUICK_PHRASE_IPC } from '../../shared/types/quick-phrase'
import type {
  QuickPhraseConfig,
  QuickPhraseConfigPatch,
  QuickPhraseInitState,
  QuickPhraseMutation,
  QuickPhraseResult,
  QuickPhraseOperationResult,
  QuickPhraseLoadedGroup,
  QuickPhraseGroupSummary,
  QuickPhraseSearchResult,
  QuickPhraseStatsDelta,
  QuickPhraseImportResultData,
  QuickPhraseImportPreview,
  QuickPhraseImportMode,
  QuickPhrasePreviewImportParams,
  QuickPhraseExportResultData,
  QuickPhraseConflictStrategy,
  QuickPhraseExportFormat,
  QuickPhraseHotkeyListData,
  QuickPhraseSetHotkeyParams,
  QuickPhraseRemoveHotkeyParams,
  QuickPhraseToggleHotkeyParams
} from '../../shared/types/quick-phrase'
import { getToolData } from '../storage'
import { recordDir } from '../db/repositories/dirHistory'
import {
  defaultDataDir,
  readConfig,
  resolveDataDir,
  initializeDataDir,
  patchConfig,
  listGroups,
  createGroup,
  renameGroup,
  deleteGroup,
  loadGroup,
  saveGroup,
  moveItems,
  reportStats,
  globalSearch,
  buildBackup,
  buildCsv,
  parseImportSource,
  applyImport,
  clearLibrary,
  errorCodeOf,
  clearHotkeys,
  pruneHotkeysByGroup,
  pruneHotkeysByItems,
  removeHotkey,
  setHotkeyEnabled,
  upsertHotkey,
  QuickPhraseError
} from '../utils/quick-phrase-store'
import {
  buildHotkeyViews,
  parseAccelerator,
  refreshHotkeys
} from '../utils/quick-phrase-hotkeys'
import { mlog, merror } from '../utils/logger'
import { isObj, str } from '../utils/ipc-guard'

const TOOL_ID = 'quick-phrase'
const TAG = 'quick-phrase'

// ————————————————————————————————————————
// 参数校验（统一收敛工具见 src/main/utils/ipc-guard.ts）
// ————————————————————————————————————————

/** 把 unknown 收敛成合法的 mutation，非法则抛错 */
function parseMutation(raw: unknown): QuickPhraseMutation {
  if (!isObj(raw)) throw new QuickPhraseError('变更参数无效', 'INVALID_PARAMS')
  switch (raw.type) {
    case 'create': {
      if (!isObj(raw.draft)) throw new QuickPhraseError('缺少短语内容', 'INVALID_PARAMS')
      return { type: 'create', draft: raw.draft as never }
    }
    case 'update': {
      if (!str(raw.itemId) || !isObj(raw.patch)) {
        throw new QuickPhraseError('修改参数无效', 'INVALID_PARAMS')
      }
      return { type: 'update', itemId: str(raw.itemId), patch: raw.patch as never }
    }
    case 'delete': {
      const ids = Array.isArray(raw.itemIds) ? raw.itemIds.filter((i) => typeof i === 'string') : []
      if (ids.length === 0) throw new QuickPhraseError('请先选择要删除的短语', 'INVALID_PARAMS')
      return { type: 'delete', itemIds: ids as string[] }
    }
    case 'reorder': {
      const ids = Array.isArray(raw.orderedIds)
        ? raw.orderedIds.filter((i) => typeof i === 'string')
        : []
      if (ids.length === 0) throw new QuickPhraseError('排序数据无效', 'INVALID_PARAMS')
      return { type: 'reorder', orderedIds: ids as string[] }
    }
    case 'set-flags': {
      const ids = Array.isArray(raw.itemIds) ? raw.itemIds.filter((i) => typeof i === 'string') : []
      if (ids.length === 0) throw new QuickPhraseError('请先选择短语', 'INVALID_PARAMS')
      return {
        type: 'set-flags',
        itemIds: ids as string[],
        pinned: typeof raw.pinned === 'boolean' ? raw.pinned : undefined,
        favorite: typeof raw.favorite === 'boolean' ? raw.favorite : undefined
      }
    }
    default:
      throw new QuickPhraseError('未知的变更类型', 'INVALID_PARAMS')
  }
}

function parseDeltas(raw: unknown): QuickPhraseStatsDelta[] {
  if (!Array.isArray(raw)) throw new QuickPhraseError('统计参数无效', 'INVALID_PARAMS')
  const out: QuickPhraseStatsDelta[] = []
  for (const item of raw) {
    if (!isObj(item)) continue
    if (!str(item.groupId) || !str(item.itemId)) continue
    out.push(item as unknown as QuickPhraseStatsDelta)
  }
  return out
}

function buildInitState(): QuickPhraseInitState {
  // SQL 版没有「选择短语库目录」这一步：分组/条目/统计都在 workbench.db，
  // 恒为已配置状态，dataDir 指向工作台数据根目录（供「打开目录」按钮使用）。
  const dir = resolveDataDir()
  return {
    configured: true,
    dataDir: dir,
    defaultDataDir: defaultDataDir(),
    exists: true
  }
}

// ————————————————————————————————————————
// handler 注册
// ————————————————————————————————————————

export function registerQuickPhraseHandlers(): void {
  // 初始化状态
  ipcMain.handle(
    QUICK_PHRASE_IPC.GET_INIT_STATE,
    (): QuickPhraseResult<{ state: QuickPhraseInitState }> => {
      try {
        return { ok: true, state: buildInitState() }
      } catch (e) {
        merror(TAG, '读取初始化状态失败:', e)
        return { ok: false, error: '读取初始化状态失败' }
      }
    }
  )

  // 选择数据目录
  ipcMain.handle(QUICK_PHRASE_IPC.SELECT_DATA_DIR, async (_event, params: unknown) => {
    const defaultPath = isObj(params) ? str(params.defaultPath) || undefined : undefined
    const result = await dialog.showOpenDialog({
      title: '选择快捷短语数据目录',
      defaultPath,
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    const dir = result.filePaths[0]
    recordDir(TOOL_ID, 'dataDir', dir)
    return dir
  })

  // 初始化 / 切换数据目录
  ipcMain.handle(
    QUICK_PHRASE_IPC.INITIALIZE,
    async (_event, params: unknown): Promise<QuickPhraseResult<{ state: QuickPhraseInitState }>> => {
      try {
        const dir = isObj(params) ? str(params.dataDir) : ''
        await initializeDataDir(dir)
        return { ok: true, state: buildInitState() }
      } catch (e) {
        const { error, code } = errorCodeOf(e)
        merror(TAG, '设置数据目录失败:', e)
        return { ok: false, error, code: code as never }
      }
    }
  )

  // 分组列表
  ipcMain.handle(
    QUICK_PHRASE_IPC.LIST_GROUPS,
    async (): Promise<QuickPhraseResult<{ groups: QuickPhraseGroupSummary[]; warnings: string[] }>> => {
      try {
        const { groups, warnings } = await listGroups()
        return { ok: true, groups, warnings }
      } catch (e) {
        const { error, code } = errorCodeOf(e)
        merror(TAG, '读取分组列表失败:', e)
        return { ok: false, error, code: code as never }
      }
    }
  )

  // 新建分组
  ipcMain.handle(
    QUICK_PHRASE_IPC.CREATE_GROUP,
    async (_event, params: unknown): Promise<QuickPhraseResult<{ group: QuickPhraseLoadedGroup }>> => {
      try {
        const name = isObj(params) ? str(params.name) : ''
        const group = await createGroup(name)
        return { ok: true, group }
      } catch (e) {
        const { error, code } = errorCodeOf(e)
        merror(TAG, '新建分组失败:', e)
        return { ok: false, error, code: code as never }
      }
    }
  )

  // 重命名分组
  ipcMain.handle(
    QUICK_PHRASE_IPC.RENAME_GROUP,
    async (_event, params: unknown): Promise<QuickPhraseResult<{ group: QuickPhraseLoadedGroup }>> => {
      try {
        if (!isObj(params)) throw new QuickPhraseError('参数无效', 'INVALID_PARAMS')
        const groupId = str(params.groupId)
        const name = str(params.name)
        if (!groupId) throw new QuickPhraseError('缺少分组 ID', 'INVALID_PARAMS')
        const group = await renameGroup(groupId, name)
        return { ok: true, group }
      } catch (e) {
        const { error, code } = errorCodeOf(e)
        merror(TAG, '重命名分组失败:', e)
        return { ok: false, error, code: code as never }
      }
    }
  )

  // 删除分组
  ipcMain.handle(QUICK_PHRASE_IPC.DELETE_GROUP, async (_event, params: unknown) => {
    try {
      const groupId = isObj(params) ? str(params.groupId) : ''
      if (!groupId) throw new QuickPhraseError('缺少分组 ID', 'INVALID_PARAMS')
      await deleteGroup(groupId)
      // 分组没了，绑在它身上的快捷键一起清掉，否则会留下永远触发不了的「幽灵绑定」
      if (pruneHotkeysByGroup(groupId)) refreshHotkeys()
      return { ok: true }
    } catch (e) {
      const { error, code } = errorCodeOf(e)
      merror(TAG, '删除分组失败:', e)
      return { ok: false, error, code: code as never }
    }
  })

  // 加载分组
  ipcMain.handle(
    QUICK_PHRASE_IPC.LOAD_GROUP,
    async (_event, params: unknown): Promise<QuickPhraseResult<QuickPhraseLoadedGroup>> => {
      try {
        const groupId = isObj(params) ? str(params.groupId) : ''
        if (!groupId) throw new QuickPhraseError('缺少分组 ID', 'INVALID_PARAMS')
        const group = await loadGroup(groupId)
        return { ok: true, ...group }
      } catch (e) {
        const { error, code } = errorCodeOf(e)
        merror(TAG, '加载分组失败:', e)
        return { ok: false, error, code: code as never }
      }
    }
  )

  // 保存分组变更
  ipcMain.handle(
    QUICK_PHRASE_IPC.SAVE_GROUP,
    async (
      _event,
      params: unknown
    ): Promise<QuickPhraseResult<{ group: QuickPhraseLoadedGroup; affectedItemIds: string[] }>> => {
      try {
        if (!isObj(params)) throw new QuickPhraseError('参数无效', 'INVALID_PARAMS')
        const groupId = str(params.groupId)
        if (!groupId) throw new QuickPhraseError('缺少分组 ID', 'INVALID_PARAMS')
        const mutation = parseMutation(params.mutation)
        const outcome = await saveGroup(groupId, mutation)
        if (mutation.type === 'delete' && pruneHotkeysByItems(groupId, mutation.itemIds)) {
          refreshHotkeys()
        }
        return { ok: true, group: outcome.group, affectedItemIds: outcome.affectedItemIds }
      } catch (e) {
        const { error, code } = errorCodeOf(e)
        merror(TAG, '保存分组失败:', e)
        return { ok: false, error, code: code as never }
      }
    }
  )

  // 移动条目到其他分组
  ipcMain.handle(
    QUICK_PHRASE_IPC.MOVE_ITEMS,
    async (
      _event,
      params: unknown
    ): Promise<QuickPhraseResult<{ source: QuickPhraseLoadedGroup; target: QuickPhraseLoadedGroup }>> => {
      try {
        if (!isObj(params)) throw new QuickPhraseError('参数无效', 'INVALID_PARAMS')
        const sourceGroupId = str(params.sourceGroupId)
        const targetGroupId = str(params.targetGroupId)
        const itemIds = Array.isArray(params.itemIds)
          ? params.itemIds.filter((i) => typeof i === 'string')
          : []
        if (!sourceGroupId || !targetGroupId || itemIds.length === 0) {
          throw new QuickPhraseError('参数不完整', 'INVALID_PARAMS')
        }
        const { source, target } = await moveItems(
          sourceGroupId,
          targetGroupId,
          itemIds as string[]
        )
        return { ok: true, source, target }
      } catch (e) {
        const { error, code } = errorCodeOf(e)
        merror(TAG, '移动短语失败:', e)
        return { ok: false, error, code: code as never }
      }
    }
  )

  // 统计上报（批量增量）
  ipcMain.handle(
    QUICK_PHRASE_IPC.REPORT_STATS,
    async (_event, params: unknown): Promise<QuickPhraseResult<{ accepted: number }>> => {
      try {
        const deltas = isObj(params) ? parseDeltas(params.deltas) : []
        const accepted = await reportStats(deltas)
        return { ok: true, accepted }
      } catch (e) {
        const { error, code } = errorCodeOf(e)
        merror(TAG, '统计上报失败:', e)
        return { ok: false, error, code: code as never }
      }
    }
  )

  // 全局搜索
  ipcMain.handle(
    QUICK_PHRASE_IPC.GLOBAL_SEARCH,
    async (
      _event,
      params: unknown
    ): Promise<
      QuickPhraseResult<{
        query: string
        total: number
        truncated: boolean
        results: QuickPhraseSearchResult[]
      }>
    > => {
      try {
        if (!isObj(params)) throw new QuickPhraseError('参数无效', 'INVALID_PARAMS')
        const query = str(params.query)
        const favoriteOnly = params.favoriteOnly === true
        const limit =
          typeof params.limit === 'number' && params.limit > 0 ? Math.floor(params.limit) : 300
        const outcome = await globalSearch(query, favoriteOnly, limit)
        return { ok: true, ...outcome }
      } catch (e) {
        const { error, code } = errorCodeOf(e)
        merror(TAG, '全局搜索失败:', e)
        return { ok: false, error, code: code as never }
      }
    }
  )

  // 导入预览（选文件 / 选文件夹 + 解析，返回不透明 token）
  ipcMain.handle(
    QUICK_PHRASE_IPC.PREVIEW_IMPORT,
    async (
      _event,
      params: unknown
    ): Promise<
      QuickPhraseResult<{ preview: QuickPhraseImportPreview | null; canceled: boolean }>
    > => {
      try {
        const p = (isObj(params) ? params : {}) as Partial<QuickPhrasePreviewImportParams>
        const mode: QuickPhraseImportMode = p.mode === 'directory' ? 'directory' : 'file'
        const defaultPath = str(p.defaultPath) || undefined

        // Windows 上 openFile 与 openDirectory 不能同时生效，先让渲染层选来源，再按来源弹对应对话框
        const picked = await dialog.showOpenDialog({
          title:
            mode === 'directory' ? '选择快捷短语数据文件夹' : '选择快捷短语备份文件',
          defaultPath,
          properties: mode === 'directory' ? ['openDirectory'] : ['openFile'],
          ...(mode === 'directory'
            ? {}
            : { filters: [{ name: 'JSON 备份', extensions: ['json'] }] })
        })
        if (picked.canceled || picked.filePaths.length === 0) {
          return { ok: true, preview: null, canceled: true }
        }

        const parsed = await parseImportSource(picked.filePaths[0], mode)
        // 记住上次导入目录（文件模式记所在目录，文件夹模式记所选目录）
        patchConfig({ lastImportDir: parsed.sourceDir })
        return {
          ok: true,
          preview: {
            token: parsed.token,
            sourceName: parsed.sourceName,
            sourceKind: parsed.sourceKind,
            fileCount: parsed.fileCount,
            statsItemCount: parsed.statsItemCount,
            groups: parsed.groups,
            warnings: parsed.warnings
          },
          canceled: false
        }
      } catch (e) {
        const { error, code } = errorCodeOf(e)
        merror(TAG, '导入预览失败:', e)
        return { ok: false, error, code: code as never }
      }
    }
  )

  // 执行导入
  ipcMain.handle(
    QUICK_PHRASE_IPC.IMPORT,
    async (_event, params: unknown): Promise<QuickPhraseResult<QuickPhraseImportResultData>> => {
      try {
        if (!isObj(params)) throw new QuickPhraseError('参数无效', 'INVALID_PARAMS')
        const token = str(params.token)
        const strategy = str(params.strategy) as QuickPhraseConflictStrategy
        if (!token) throw new QuickPhraseError('导入会话已失效', 'INVALID_PARAMS')
        if (strategy !== 'overwrite' && strategy !== 'skip' && strategy !== 'rename') {
          throw new QuickPhraseError('未知的冲突策略', 'INVALID_PARAMS')
        }
        const data = await applyImport(token, strategy)
        return { ok: true, ...data }
      } catch (e) {
        const { error, code } = errorCodeOf(e)
        merror(TAG, '导入失败:', e)
        return { ok: false, error, code: code as never }
      }
    }
  )

  // 导出
  ipcMain.handle(
    QUICK_PHRASE_IPC.EXPORT,
    async (_event, params: unknown): Promise<QuickPhraseResult<QuickPhraseExportResultData>> => {
      try {
        if (!isObj(params)) throw new QuickPhraseError('参数无效', 'INVALID_PARAMS')
        const scope = params.scope === 'library' ? 'library' : 'group'
        const format: QuickPhraseExportFormat = params.format === 'csv' ? 'csv' : 'json'
        const groupId = str(params.groupId) || undefined

        if (scope === 'group' && !groupId) {
          throw new QuickPhraseError('请先选择要导出的分组', 'INVALID_PARAMS')
        }

        let content: string
        let groupCount = 0
        let itemCount = 0
        let suggested: string

        if (format === 'csv') {
          const csv = await buildCsv(groupId as string)
          const pair = await loadGroup(groupId as string)
          content = csv
          groupCount = 1
          itemCount = pair.groupFile.items.length
          suggested = `${pair.groupFile.group.name}.csv`
        } else {
          const backup = await buildBackup(scope, groupId)
          content = JSON.stringify(backup, null, 2)
          groupCount = backup.groups.length
          itemCount = backup.items.length
          suggested =
            scope === 'library'
              ? `quick-phrase-backup-${stamp()}.json`
              : `${backup.groups[0]?.name ?? 'quick-phrase'}.json`
        }

        const cfg = readConfig()
        const picked = await dialog.showSaveDialog({
          title: '导出快捷短语',
          defaultPath: cfg.lastExportDir ? join(cfg.lastExportDir, suggested) : suggested,
          filters:
            format === 'csv'
              ? [{ name: 'CSV 表格', extensions: ['csv'] }]
              : [{ name: 'JSON 备份', extensions: ['json'] }]
        })
        if (picked.canceled || !picked.filePath) return { ok: true, canceled: true }

        await writeFile(picked.filePath, content, 'utf-8')
        patchConfig({ lastExportDir: dirname(picked.filePath) })
        mlog(TAG, `导出 ${groupCount} 个分组 ${itemCount} 条到 ${picked.filePath}`)
        return { ok: true, canceled: false, filePath: picked.filePath, groupCount, itemCount }
      } catch (e) {
        const { error, code } = errorCodeOf(e)
        merror(TAG, '导出失败:', e)
        return { ok: false, error, code: code as never }
      }
    }
  )

  // 打开数据目录
  ipcMain.handle(QUICK_PHRASE_IPC.OPEN_FOLDER, async (): Promise<QuickPhraseOperationResult> => {
    try {
      const dir = resolveDataDir()
      if (!dir) throw new QuickPhraseError('尚未选择数据目录', 'NOT_INITIALIZED')
      await mkdir(dir, { recursive: true })
      const err = await shell.openPath(dir)
      if (err) throw new QuickPhraseError(`打开失败：${err}`, 'IO_ERROR')
      return { ok: true }
    } catch (e) {
      const { error, code } = errorCodeOf(e)
      merror(TAG, '打开目录失败:', e)
      return { ok: false, error, code: code as never }
    }
  })

  // 清空短语库（只删校验通过的分组与 meta）
  ipcMain.handle(
    QUICK_PHRASE_IPC.CLEAR_LIBRARY,
    async (): Promise<QuickPhraseResult<{ deletedGroups: number }>> => {
      try {
        const deletedGroups = await clearLibrary()
        clearHotkeys()
        refreshHotkeys()
        return { ok: true, deletedGroups }
      } catch (e) {
        const { error } = errorCodeOf(e)
        merror(TAG, '清空短语库失败:', e)
        return { ok: false, error }
      }
    }
  )

  // 读取配置
  ipcMain.handle(QUICK_PHRASE_IPC.GET_CONFIG, (): QuickPhraseConfig => {
    try {
      const raw = getToolData<QuickPhraseConfig>(TOOL_ID)
      return raw && typeof raw === 'object' ? raw : {}
    } catch {
      return {}
    }
  })

  // 保存配置（只允许改界面偏好）
  ipcMain.handle(
    QUICK_PHRASE_IPC.SET_CONFIG,
    (_event, patch: QuickPhraseConfigPatch): QuickPhraseOperationResult => {
      try {
        patchConfig(patch ?? {})
        return { ok: true }
      } catch (e) {
        merror(TAG, '保存配置失败:', e)
        return { ok: false, error: '保存配置失败' }
      }
    }
  )

  // ——— 全局快捷键 ———

  // 绑定列表（含短语标题与注册状态）
  ipcMain.handle(
    QUICK_PHRASE_IPC.LIST_HOTKEYS,
    async (): Promise<QuickPhraseResult<QuickPhraseHotkeyListData>> => {
      try {
        return { ok: true, ...(await buildHotkeyViews()) }
      } catch (e) {
        const { error } = errorCodeOf(e)
        merror(TAG, '读取快捷键列表失败:', e)
        return { ok: false, error }
      }
    }
  )

  // 设置（新增或覆盖）一条绑定
  ipcMain.handle(
    QUICK_PHRASE_IPC.SET_HOTKEY,
    (
      _event,
      params: QuickPhraseSetHotkeyParams
    ): QuickPhraseResult<{ accelerator: string; failed: string[] }> => {
      try {
        if (!isObj(params)) throw new QuickPhraseError('参数无效', 'INVALID_PARAMS')
        const parsed = parseAccelerator(str(params.accelerator))
        if (!parsed.ok || !parsed.accelerator) {
          throw new QuickPhraseError(parsed.reason || '按键组合无效', 'INVALID_PARAMS')
        }
        const groupId = str(params.groupId)
        const itemId = str(params.itemId)
        if (!groupId || !itemId) throw new QuickPhraseError('缺少分组或短语 ID', 'INVALID_PARAMS')

        upsertHotkey(parsed.accelerator, groupId, itemId)
        const { failed } = refreshHotkeys()
        if (failed.includes(parsed.accelerator)) {
          return {
            ok: false,
            error: `${parsed.accelerator} 注册失败，可能被其它程序占用`,
            code: 'IO_ERROR'
          }
        }
        return { ok: true, accelerator: parsed.accelerator, failed }
      } catch (e) {
        const { error, code } = errorCodeOf(e)
        merror(TAG, '设置快捷键失败:', e)
        return { ok: false, error, code: code as never }
      }
    }
  )

  // 解绑
  ipcMain.handle(
    QUICK_PHRASE_IPC.REMOVE_HOTKEY,
    (_event, params: QuickPhraseRemoveHotkeyParams): QuickPhraseOperationResult => {
      try {
        const acc = isObj(params) ? str(params.accelerator) : ''
        if (!acc) throw new QuickPhraseError('缺少快捷键', 'INVALID_PARAMS')
        removeHotkey(acc)
        refreshHotkeys()
        return { ok: true }
      } catch (e) {
        const { error, code } = errorCodeOf(e)
        merror(TAG, '解绑快捷键失败:', e)
        return { ok: false, error, code: code as never }
      }
    }
  )

  // 启用 / 停用（停用只解绑，绑定留着）
  ipcMain.handle(
    QUICK_PHRASE_IPC.TOGGLE_HOTKEY,
    (_event, params: QuickPhraseToggleHotkeyParams): QuickPhraseOperationResult => {
      try {
        if (!isObj(params)) throw new QuickPhraseError('参数无效', 'INVALID_PARAMS')
        const acc = str(params.accelerator)
        if (!acc) throw new QuickPhraseError('缺少快捷键', 'INVALID_PARAMS')
        setHotkeyEnabled(acc, params.enabled === true)
        refreshHotkeys()
        return { ok: true }
      } catch (e) {
        const { error, code } = errorCodeOf(e)
        merror(TAG, '切换快捷键状态失败:', e)
        return { ok: false, error, code: code as never }
      }
    }
  )
}

// ————————————————————————————————————————
// 小工具
// ————————————————————————————————————————

function stamp(): string {
  const d = new Date()
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`
}
