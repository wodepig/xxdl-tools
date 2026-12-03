import { DatabaseSync } from 'node:sqlite'
import { join } from 'path'
import { getDataRootDir } from '../utils/paths'
import { mlog } from '../utils/logger'

/**
 * SQLite 连接层（只管连接，不含建表/迁移编排，避免与 schema/migrations 循环依赖）。
 *
 * 使用 Electron 39 内置的 Node 22 `node:sqlite`（DatabaseSync，同步 API），
 * 零原生模块、零 electron-rebuild。数据库是用户自选数据根目录下的真实文件，
 * 不是 :memory:。
 */

export const DB_FILE_NAME = 'workbench.db'

let db: DatabaseSync | null = null

/** 当前数据库文件的绝对路径 */
export function dbFilePath(): string {
  return join(getDataRootDir(), DB_FILE_NAME)
}

/** 取连接；未初始化时直接抛错，避免静默写到别处 */
export function getDb(): DatabaseSync {
  if (!db) throw new Error('[db] 数据库尚未初始化')
  return db
}

/** 打开（或复用）连接并做基础 PRAGMA 设置 */
export function openConnection(): void {
  if (db) return
  const file = dbFilePath()
  const conn = new DatabaseSync(file)
  conn.exec('PRAGMA journal_mode = WAL')
  conn.exec('PRAGMA foreign_keys = ON')
  conn.exec('PRAGMA synchronous = NORMAL')
  conn.exec('PRAGMA busy_timeout = 5000')
  db = conn
  mlog('db', `SQLite 连接已打开 · ${file}`)
}

/** 关闭连接（退出前 / 切换数据目录前调用） */
export function closeConnection(): void {
  if (!db) return
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  } catch {
    /* checkpoint 失败不阻塞退出 */
  }
  db.close()
  db = null
}

/**
 * 切换数据目录后重新打开连接。
 * paths.ts 的 chooseDataRoot() 已更新 dataRoot 缓存，dbFilePath() 会自动指向新目录。
 */
export function reopenConnection(): void {
  closeConnection()
  openConnection()
}
