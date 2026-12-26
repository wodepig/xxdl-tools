import type { DatabaseSync } from 'node:sqlite'
import type { SnapshotResult } from '../backup/snapshot'
import type { SqlMigrationFile } from './sqlMigrationFiles'
import {
  executeSqlMigrations,
  planSqlMigrations,
  type AppliedSqlMigration,
  type SqlMigrationPlan
} from './sqlMigrations.ts'

/**
 * “确认 → 备份 → 再检查 → 执行”的纯 Node 编排。
 *
 * Electron 层只提供两个交互钩子，因此取消、备份失败、失败回滚和
 * 无待执行文件时不触发备份都可以在不弹系统对话框的情况下测试。
 */

export type NonRunnableSqlMigrationPlan = Extract<
  SqlMigrationPlan,
  { status: 'manual-repair' | 'blocked' }
>

export interface SqlMigrationBatchHooks {
  confirm: (plan: Extract<SqlMigrationPlan, { status: 'pending' }>) => Promise<boolean>
  backup: () => SnapshotResult
}

export type SqlMigrationBatchResult =
  | { status: 'current'; migrated: AppliedSqlMigration[]; backupPath?: string }
  | { status: 'canceled' }
  | { status: 'blocked'; plan: NonRunnableSqlMigrationPlan }
  | { status: 'backup-failed'; error: string }
  | { status: 'execution-failed'; error: string; backupPath: string }
  | {
      status: 'executed'
      migrated: AppliedSqlMigration[]
      backupPath: string
      backupSize: number
    }

export async function confirmAndExecuteSqlMigrations(
  db: DatabaseSync,
  files: SqlMigrationFile[],
  hooks: SqlMigrationBatchHooks
): Promise<SqlMigrationBatchResult> {
  const initial = planSqlMigrations(db, files)
  if (initial.status === 'current') return { status: 'current', migrated: [] }
  if (initial.status !== 'pending') return { status: 'blocked', plan: initial }

  if (!(await hooks.confirm(initial))) return { status: 'canceled' }

  const backup = hooks.backup()
  if (!backup.ok) return { status: 'backup-failed', error: backup.error }

  // 确认、备份期间可能有其他连接完成记录；执行前必须重新判定，不能盲目执行旧快照。
  const ready = planSqlMigrations(db, files)
  if (ready.status === 'current') {
    return { status: 'current', migrated: [], backupPath: backup.path }
  }
  if (ready.status !== 'pending') return { status: 'blocked', plan: ready }

  try {
    const migrated = executeSqlMigrations(db, ready.pending)
    return {
      status: 'executed',
      migrated,
      backupPath: backup.path,
      backupSize: backup.size
    }
  } catch (error) {
    return {
      status: 'execution-failed',
      error: error instanceof Error ? error.message : String(error),
      backupPath: backup.path
    }
  }
}
