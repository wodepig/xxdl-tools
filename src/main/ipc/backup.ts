import { BrowserWindow, app, dialog, ipcMain } from 'electron'
import { existsSync, mkdirSync, copyFileSync, statSync, unlinkSync, writeFileSync } from 'fs'
import { join, dirname } from 'path'
import { DatabaseSync } from 'node:sqlite'
import { getDb, dbFilePath } from '../db/connection'
import { closeDatabase, initDatabase } from '../db/bootstrap'
import { getDataRootDir } from '../utils/paths'
import { refreshHotkeys } from '../utils/quick-phrase-hotkeys'
import { SCHEMA_VERSION } from '../db/migrations'
import { mlog } from '../utils/logger'

/**
 * 数据备份 / 恢复 / JSON 导出（2026-12-09）。
 *
 * - 备份：VACUUM INTO 生成一致性快照，先写临时文件再改名，避免半截文件；
 * - 恢复：只读校验 SQLite 头 / integrity_check / 版本，恢复前自动留一份
 *   pre-restore 备份，失败回滚；
 * - 导出：工作台域表（项目 / 任务 / 提示词 / 资料 / 线索 / 待办 / 字典），
 *   不含 tool_*（工具数据另有清空入口）。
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
  'schema_meta'
] as const

type BackupResult = { ok: boolean; path?: string; size?: number; error?: string }
type OperationResult = { ok: boolean; error?: string }

function stamp(): string {
  const d = new Date()
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

function sqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

function defaultBackupPath(): string {
  const dir = join(getDataRootDir(), 'backups')
  mkdirSync(dir, { recursive: true })
  return join(dir, `workbench-backup-${stamp()}.db`)
}

function removeIfExists(file: string): void {
  try {
    if (existsSync(file)) unlinkSync(file)
  } catch {
    /* 删除失败交给后续 copy/rename 报错 */
  }
}

/** 只读校验一个候选备份文件 */
function validateBackup(file: string): string | null {
  if (!existsSync(file)) return '备份文件不存在'
  let conn: DatabaseSync | null = null
  try {
    conn = new DatabaseSync(file, { readOnly: true })
    const versionRow = conn.prepare('PRAGMA user_version').get() as
      | { user_version: number }
      | undefined
    const version = Number(versionRow?.user_version ?? 0)
    if (version > SCHEMA_VERSION) {
      return `备份库版本(${version})高于当前程序支持的版本(${SCHEMA_VERSION})，请升级应用后再恢复`
    }
    const check = conn.prepare('PRAGMA integrity_check').get() as
      | Record<string, unknown>
      | undefined
    const value = check ? String(Object.values(check)[0] ?? '') : ''
    if (value !== 'ok') return `备份库完整性校验失败：${value || '未知错误'}`
    const tables = conn
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as unknown as { name: string }[]
    if (!tables.some((t) => t.name === 'workbench_config' || t.name === 'project')) {
      return '这不是本工作台的数据库备份'
    }
    return null
  } catch (e) {
    return `读取备份失败：${e instanceof Error ? e.message : String(e)}`
  } finally {
    try {
      conn?.close()
    } catch {
      /* 忽略 */
    }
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
  const temp = `${target}.tmp-${Date.now()}`
  removeIfExists(temp)
  try {
    mkdirSync(dirname(target), { recursive: true })
    const db = getDb()
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    db.exec(`VACUUM INTO ${sqlString(temp)}`)
    if (!existsSync(temp)) return { ok: false, error: '备份文件未生成' }
    removeIfExists(target)
    copyFileSync(temp, target)
    removeIfExists(temp)
    const size = statSync(target).size
    mlog('backup', `数据库已备份到 ${target}（${size} 字节）`)
    return { ok: true, path: target, size }
  } catch (e) {
    removeIfExists(temp)
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

async function restoreBackup(): Promise<OperationResult> {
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
    detail: '恢复前会自动把当前数据库备份为 workbench.pre-restore-<时间>.db。恢复完成后窗口会自动重新加载。'
  })
  if (confirm.response !== 1) return { ok: false, error: '已取消' }

  const current = dbFilePath()
  const preRestore = join(getDataRootDir(), `workbench.pre-restore-${stamp()}.db`)
  try {
    // 关库会 checkpoint；随后复制主库文件，保证 pre-restore 是完整的
    closeDatabase()
    copyFileSync(current, preRestore)
    removeIfExists(`${current}-wal`)
    removeIfExists(`${current}-shm`)
    copyFileSync(source, current)
    initDatabase()
    refreshHotkeys()
    setTimeout(() => {
      const win = BrowserWindow.getAllWindows()[0]
      if (win && !win.isDestroyed()) win.webContents.reload()
    }, 200)
    mlog('backup', `已从 ${source} 恢复，恢复前备份：${preRestore}`)
    return { ok: true }
  } catch (e) {
    // 回滚：把恢复前备份复制回去并重新打开数据库；连 pre-restore 都没写成时也要把库打开
    try {
      if (existsSync(preRestore)) {
        removeIfExists(current)
        copyFileSync(preRestore, current)
      }
      initDatabase()
      refreshHotkeys()
    } catch (rollbackError) {
      mlog('backup', `恢复失败且回滚失败：${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`)
    }
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

async function exportJson(): Promise<BackupResult> {
  const dir = join(getDataRootDir(), 'backups')
  mkdirSync(dir, { recursive: true })
  const picked = await dialog.showSaveDialog({
    title: '导出工作台 JSON',
    defaultPath: join(dir, `workbench-export-${stamp()}.json`),
    filters: [{ name: 'JSON', extensions: ['json'] }]
  })
  if (picked.canceled || !picked.filePath) return { ok: false, error: '已取消' }
  try {
    const db = getDb()
    const data: Record<string, unknown> = {
      exportedAt: new Date().toISOString(),
      appVersion: app.getVersion(),
      schemaVersion: SCHEMA_VERSION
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
  ipcMain.handle('backup:restore', () => restoreBackup())
  ipcMain.handle('backup:export-json', () => exportJson())
  mlog('backup', '备份 / 恢复 / 导出 IPC 已注册')
}
