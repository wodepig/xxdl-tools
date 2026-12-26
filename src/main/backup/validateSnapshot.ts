import { DatabaseSync } from 'node:sqlite'
import { verifySnapshotIntegrity } from './snapshot.ts'
import { planSqlMigrations } from '../db/sqlMigrations.ts'
import type { SqlMigrationFile } from '../db/sqlMigrationFiles'

/**
 * 在恢复覆盖当前库之前，只读检查候选快照。
 *
 * 合法备份必须已经建立迁移历史；较旧但记录、哈希都可信的快照可以恢复，
 * 恢复后由正常门禁继续确认并执行缺失的 SQL。空库、无历史的旧格式备份
 * 以及来自更新应用/被改写的记录都不允许直接恢复。
 */
export function validateRestorableSnapshot(file: string, files: SqlMigrationFile[]): string | null {
  const invalidIntegrity = verifySnapshotIntegrity(file)
  if (invalidIntegrity) return invalidIntegrity

  let conn: DatabaseSync | null = null
  try {
    conn = new DatabaseSync(file, { readOnly: true })
    const plan = planSqlMigrations(conn, files)
    if (plan.status === 'manual-repair') {
      return `备份库没有 SQL 迁移执行记录，需要先按文档人工核对并补记：${plan.message}`
    }
    if (plan.status === 'blocked') return `备份库无法由当前应用升级：${plan.message}`
    if (plan.status === 'pending' && plan.applied.length === 0) {
      return '这不是已初始化的本工作台数据库备份'
    }
    return null
  } catch (error) {
    return `读取备份迁移信息失败：${error instanceof Error ? error.message : String(error)}`
  } finally {
    try {
      conn?.close()
    } catch {
      /* 忽略 */
    }
  }
}
