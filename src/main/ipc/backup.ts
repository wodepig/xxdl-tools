import { BrowserWindow, app, dialog, ipcMain } from 'electron'
import { copyFileSync, existsSync, mkdirSync, statSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'
import { getDb, dbFilePath, openConnection } from '../db/connection'
import { closeDatabase } from '../db/bootstrap'
import { getDataRootDir } from '../utils/paths'
import { refreshHotkeys } from '../utils/quick-phrase-hotkeys'
import { mlog } from '../utils/logger'
import { backupTimestamp, copyPreRestoreSnapshot, createDatabaseSnapshot } from '../backup/snapshot'
import { loadBundledSqlMigrations, prepareOpenedDatabase } from '../db/databaseGate'
import { MIGRATION_HISTORY_TABLE } from '../db/sqlMigrations'
import { validateRestorableSnapshot } from '../backup/validateSnapshot'

/**
 * 数据备份 / 恢复 / JSON 导出。
 *
 * - 备份：与迁移前自动备份共用 snapshot.ts 的 VACUUM INTO 一致性快照；
 * - 恢复：先检查原备份的完整性和 SQL 迁移历史，恢复后仍需经过同一确认、
 *   备份、执行门禁；取消或失败时回滚到恢复前的库；
 * - 导出：工作台域表（项目 / 任务 / 提示词 / 资料 / 线索 / 待办 / 字典）
 *   以及 SQL 迁移历史。
 */

const EXPORT_TABLES = [
  'project',
  'project_task',
  'project_module',
  'project_prompt',
  'project_asset',
  'project_lead',
  'project_dict',
  'todo_item',
  'schema_meta',
  MIGRATION_HISTORY_TABLE
] as const

type BackupResult = { ok: boolean; path?: string; size?: number; error?: string }
type OperationResult = { ok: boolean; error?: string }

function defaultBackupPath(): string {
  const dir = join(getDataRootDir(), 'backups')
  mkdirSync(dir, { recursive: true })
  return join(dir, `workbench-backup-${backupTimestamp()}.db`)
}

function removeIfExists(file: string): void {
  try {
    if (existsSync(file)) unlinkSync(file)
  } catch {
    /* 删除失败交给后续 copy/rename 报错 */
  }
}

/**
 * 只读校验候选备份：
 * - 完整性；
 * - 必须已包含迁移历史，不能拿空库或旧的无历史备份覆盖当前库；
 * - 历史中的文件名和哈希必须都能被当前应用识别。较旧但合法的备份允许
 *   恢复，随后由 prepareOpenedDatabase 再次确认并执行缺少的 SQL。
 */
function validateBackup(file: string): string | null {
  try {
    return validateRestorableSnapshot(file, loadBundledSqlMigrations())
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

async function createBackup(): Promise<BackupResult> {
  const picked = await dialog.showSaveDialog({
    title: '备份工作台数据库',
    defaultPath: defaultBackupPath(),
    filters: [{ name: 'SQLite 数据库', extensions: ['db'] }]
  })
  if (picked.canceled || !picked.filePath) return { ok: false, error: '已取消' }
  const target = picked.filePath
  if (target === dbFilePath()) {
    return { ok: false, error: '不能把备份写到当前正在使用的 workbench.db' }
  }
  const result = createDatabaseSnapshot(getDb(), target)
  if (!result.ok) return { ok: false, error: result.error }
  mlog('backup', `数据库已备份到 ${result.path}（${result.size} 字节）`)
  return result
}

function reloadWindow(): void {
  setTimeout(() => {
    const win = BrowserWindow.getAllWindows()[0]
    if (win && !win.isDestroyed()) win.webContents.reload()
  }, 200)
}

/**
 * 用恢复前快照把原库放回并重新打开。任一清理步骤失败只记日志，仍尽量恢复连接。
 */
function restoreOriginalDatabase(current: string, preRestore: string): void {
  try {
    closeDatabase()
  } catch (error) {
    mlog('backup', `回滚前关闭连接失败：${error instanceof Error ? error.message : String(error)}`)
  }
  try {
    if (existsSync(preRestore)) {
      removeIfExists(`${current}-wal`)
      removeIfExists(`${current}-shm`)
      copyFileSync(preRestore, current)
    }
  } finally {
    openConnection()
    refreshHotkeys()
  }
}

async function restoreBackup(parent?: BrowserWindow): Promise<OperationResult> {
  const picked = await dialog.showOpenDialog({
    title: '选择工作台数据库备份',
    properties: ['openFile'],
    filters: [{ name: 'SQLite 数据库', extensions: ['db'] }]
  })
  if (picked.canceled || !picked.filePaths.length) return { ok: false, error: '已取消' }
  const source = picked.filePaths[0]
  if (source === dbFilePath()) return { ok: false, error: '不能从当前正在使用的 workbench.db 恢复' }
  const invalid = validateBackup(source)
  if (invalid) return { ok: false, error: invalid }

  const confirm = await dialog.showMessageBox({
    type: 'warning',
    buttons: ['取消', '确认恢复'],
    defaultId: 0,
    cancelId: 0,
    title: '恢复数据库',
    message: '恢复会用备份覆盖当前全部工作台数据。',
    detail:
      '恢复前会自动把当前数据库留一份 pre-restore 备份。若备份需要数据库升级，还要再次确认、备份并执行 SQL；取消升级或执行失败会还原恢复前的数据。'
  })
  if (confirm.response !== 1) return { ok: false, error: '已取消' }

  const current = dbFilePath()
  const dataRoot = getDataRootDir()
  let preRestore = ''
  try {
    // 关库会 checkpoint；随后复制主库文件，保证 pre-restore 是完整的。
    closeDatabase()
    preRestore = copyPreRestoreSnapshot(current, dataRoot)
    removeIfExists(`${current}-wal`)
    removeIfExists(`${current}-shm`)
    copyFileSync(source, current)
    openConnection()

    const prepared = await prepareOpenedDatabase({
      databasePath: current,
      backupRoot: dataRoot,
      parent
    })
    if (!prepared.ok) {
      restoreOriginalDatabase(current, preRestore)
      return { ok: false, error: prepared.message }
    }

    refreshHotkeys()
    reloadWindow()
    mlog('backup', `已从 ${source} 恢复，恢复前备份：${preRestore}`)
    return { ok: true }
  } catch (error) {
    try {
      if (preRestore) restoreOriginalDatabase(current, preRestore)
    } catch (rollbackError) {
      mlog(
        'backup',
        `恢复失败且回滚失败：${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`
      )
    }
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

async function exportJson(): Promise<BackupResult> {
  const dir = join(getDataRootDir(), 'backups')
  mkdirSync(dir, { recursive: true })
  const picked = await dialog.showSaveDialog({
    title: '导出工作台 JSON',
    defaultPath: join(dir, `workbench-export-${backupTimestamp()}.json`),
    filters: [{ name: 'JSON', extensions: ['json'] }]
  })
  if (picked.canceled || !picked.filePath) return { ok: false, error: '已取消' }
  try {
    const db = getDb()
    const latest = db
      .prepare(`SELECT filename FROM ${MIGRATION_HISTORY_TABLE} ORDER BY filename DESC LIMIT 1`)
      .get() as { filename?: string } | undefined
    const appliedVersion = latest?.filename ? Number.parseInt(latest.filename.slice(0, 3), 10) : 0
    const data: Record<string, unknown> = {
      exportedAt: new Date().toISOString(),
      appVersion: app.getVersion(),
      schemaVersion: appliedVersion
    }
    for (const table of EXPORT_TABLES) {
      data[table] = db.prepare(`SELECT * FROM ${table}`).all()
    }
    writeFileSync(picked.filePath, JSON.stringify(data, null, 2), 'utf-8')
    const size = statSync(picked.filePath).size
    mlog('backup', `JSON 已导出到 ${picked.filePath}（${size} 字节）`)
    return { ok: true, path: picked.filePath, size }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

export function registerBackupHandlers(): void {
  ipcMain.handle('backup:create', () => createBackup())
  ipcMain.handle('backup:restore', (event) => {
    const parent = BrowserWindow.fromWebContents(event.sender) ?? undefined
    return restoreBackup(parent)
  })
  ipcMain.handle('backup:export-json', () => exportJson())
  mlog('backup', '备份 / 恢复 / 导出 IPC 已注册')
}
