import { getDb } from './connection'

/**
 * node:sqlite 没有 db.transaction() 助手，这里自己封装同步事务。
 * 同一连接上的嵌套调用复用外层事务（不会发第二条 BEGIN IMMEDIATE）。
 */
let depth = 0

export function isInTransaction(): boolean {
  return depth > 0
}

export function withTransaction<T>(fn: () => T): T {
  if (depth > 0) return fn()
  const db = getDb()
  db.exec('BEGIN IMMEDIATE')
  depth++
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (err) {
    try {
      db.exec('ROLLBACK')
    } catch {
      /* ROLLBACK 失败也要把原始错误抛出去 */
    }
    throw err
  } finally {
    depth--
  }
}
