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
  openConnectionAt(getDataRootDir())
}

/**
 * 打开指定数据根目录下的 workbench.db。
 * 供切换数据目录时先验证候选库，成功提交目录指针之前不改变全局数据根。
 */
export function openConnectionAt(dataDir: string): void {
  if (db) throw new Error('[db] 已有数据库连接，切换连接前必须先关闭')
  const file = join(dataDir, DB_FILE_NAME)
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
 * 调用方已通过 paths.ts 的 commitDataRoot() 更新数据根目录缓存。
 */
export function reopenConnection(): void {
  closeConnection()
  openConnection()
}
