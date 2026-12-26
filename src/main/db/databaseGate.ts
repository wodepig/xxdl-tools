import { app, dialog } from 'electron'
import type { BrowserWindow, MessageBoxOptions } from 'electron'
import { join } from 'node:path'
import { getDb } from './connection'
import type { AppliedSqlMigration, SqlMigrationPlan } from './sqlMigrations'
import { confirmAndExecuteSqlMigrations } from './migrationBatch'
import {
  loadSqlMigrations,
  SqlMigrationFilesError,
  type SqlMigrationFile
} from './sqlMigrationFiles'
import { createPreMigrationSnapshot } from '../backup/snapshot'
import { mlog, merror, mwarn } from '../utils/logger'

/**
 * 数据库使用前的确认、备份、执行门禁。必须在业务 IPC 和主窗口创建之前完成。
 * 这里只编排 Electron 交互；检查与事务执行在 sqlMigrations.ts 中保持纯 Node。
 */

export type DatabasePreparationResult =
  | {
      ok: true
      migrated: AppliedSqlMigration[]
      backupPath?: string
    }
  | {
      ok: false
      reason:
        | 'canceled'
        | 'manifest-error'
        | 'manual-repair'
        | 'blocked'
        | 'backup-failed'
        | 'execution-failed'
      message: string
      backupPath?: string
    }

export interface PreparedDatabaseTarget {
  databasePath: string
  /** 备份写入的数据根目录，迁移前快照固定放在其 backups/ 下 */
  backupRoot: string
  parent?: BrowserWindow
}

export function resolveSqlDirectory(): string {
  return app.isPackaged ? join(process.resourcesPath, 'sql') : join(app.getAppPath(), 'sql')
}

export function loadBundledSqlMigrations(): SqlMigrationFile[] {
  return loadSqlMigrations(resolveSqlDirectory())
}

async function showMessage(
  parent: BrowserWindow | undefined,
  options: MessageBoxOptions
): Promise<Electron.MessageBoxReturnValue> {
  if (parent && !parent.isDestroyed()) return dialog.showMessageBox(parent, options)
  return dialog.showMessageBox(options)
}

function pendingLines(files: SqlMigrationFile[]): string {
  return files
    .map((file) => `${file.filename}  ·  ${file.sizeBytes} 字节  ·  ${file.sha256}`)
    .join('\n')
}

function logPlanResult(plan: Exclude<SqlMigrationPlan, { status: 'pending' | 'current' }>): void {
  mwarn('db-migration', `${plan.status} [${plan.code}] ${plan.message}`)
}

async function explainNonRunnablePlan(
  plan: Exclude<SqlMigrationPlan, { status: 'pending' | 'current' }>,
  target: PreparedDatabaseTarget,
  baseline?: SqlMigrationFile
): Promise<DatabasePreparationResult> {
  logPlanResult(plan)
  if (plan.status === 'manual-repair') {
    const checksum = baseline
      ? `\n预期基线：${baseline.filename}\nSHA-256：${baseline.sha256}\n文件大小：${baseline.sizeBytes} 字节`
      : ''
    await showMessage(target.parent, {
      type: 'error',
      title: '需要手动修复数据库迁移记录',
      message: plan.message,
      detail:
        `数据库：${target.databasePath}${checksum}\n\n` +
        '应用没有创建记录、执行 SQL 或自动补记。请先退出应用并备份数据库，再按 docs/database-migrations.md 的“人工补记”步骤核对实际结构，手工建立 schema_migrations 并补入 001init.sql 的执行记录，然后重新启动。',
      buttons: ['退出应用'],
      defaultId: 0,
      noLink: true
    })
    return { ok: false, reason: 'manual-repair', message: plan.message }
  }

  await showMessage(target.parent, {
    type: 'error',
    title: '数据库迁移已停止',
    message: plan.message,
    detail: `数据库：${target.databasePath}\n\n未执行任何待处理 SQL，也未修改执行记录。请核对应用版本和 sql 目录，不要手工删除记录或改写已发布的 SQL 文件。`,
    buttons: ['退出应用'],
    defaultId: 0,
    noLink: true
  })
  return { ok: false, reason: 'blocked', message: plan.message }
}

/**
 * 检查并准备已经打开的数据库连接。
 *
 * 空库或有合法待执行批次时才可能进入“确认 → 备份 → 执行”；无待执行文件时
 * 直接成功，不弹确认框，也不做备份。
 */
export async function prepareOpenedDatabase(
  target: PreparedDatabaseTarget
): Promise<DatabasePreparationResult> {
  const db = getDb()
  let files: SqlMigrationFile[]
  try {
    files = loadBundledSqlMigrations()
  } catch (error) {
    const message =
      error instanceof SqlMigrationFilesError
        ? error.message
        : `读取 SQL 迁移失败：${error instanceof Error ? error.message : String(error)}`
    merror('db-migration', message)
    await showMessage(target.parent, {
      type: 'error',
      title: 'SQL 迁移文件无效',
      message,
      detail: `SQL 目录：${resolveSqlDirectory()}\n\n未执行任何 SQL。`,
      buttons: ['退出应用'],
      defaultId: 0,
      noLink: true
    })
    return { ok: false, reason: 'manifest-error', message }
  }

  const outcome = await confirmAndExecuteSqlMigrations(db, files, {
    confirm: async (plan) => {
      const confirmation = await showMessage(target.parent, {
        type: 'warning',
        title: '确认执行数据库变更',
        message: `发现 ${plan.pending.length} 个待执行的 SQL 文件`,
        detail:
          `数据库：${target.databasePath}\n\n${pendingLines(plan.pending)}\n\n` +
          '确认后先自动备份到当前数据目录的 backups/ 下，再在一个事务内依次执行；任一文件失败会整批回滚。',
        buttons: ['取消并退出', '备份并执行'],
        defaultId: 0,
        cancelId: 0,
        noLink: true
      })
      return confirmation.response === 1
    },
    backup: () => createPreMigrationSnapshot(db, target.backupRoot)
  })

  switch (outcome.status) {
    case 'canceled':
      mlog('db-migration', '用户取消执行 SQL 迁移')
      return { ok: false, reason: 'canceled', message: '已取消执行 SQL 迁移' }
    case 'blocked':
      return explainNonRunnablePlan(outcome.plan, target, files[0])
    case 'backup-failed': {
      const message = `迁移前备份失败，未执行任何 SQL：${outcome.error}`
      merror('db-migration', message)
      await showMessage(target.parent, {
        type: 'error',
        title: '数据库备份失败',
        message: '没有备份成功，因此不会执行数据库变更。',
        detail: `${message}\n\n数据库：${target.databasePath}`,
        buttons: ['退出应用'],
        defaultId: 0,
        noLink: true
      })
      return { ok: false, reason: 'backup-failed', message }
    }
    case 'execution-failed': {
      merror('db-migration', `${outcome.error}；备份位于 ${outcome.backupPath}`)
      await showMessage(target.parent, {
        type: 'error',
        title: '数据库变更失败并已回滚',
        message: '本轮 SQL 没有写入任何变更或执行记录。',
        detail: `${outcome.error}\n\n迁移前备份：${outcome.backupPath}\n数据库：${target.databasePath}`,
        buttons: ['退出应用'],
        defaultId: 0,
        noLink: true
      })
      return {
        ok: false,
        reason: 'execution-failed',
        message: outcome.error,
        backupPath: outcome.backupPath
      }
    }
    case 'current':
      mlog(
        'db-migration',
        outcome.backupPath
          ? `确认期间待执行 SQL 已由其他连接完成，不再执行；备份 ${outcome.backupPath}`
          : '数据库结构已是最新，无待执行 SQL，不确认也不备份'
      )
      return { ok: true, migrated: [], backupPath: outcome.backupPath }
    case 'executed':
      mlog('db-migration', `迁移前备份完成：${outcome.backupPath}（${outcome.backupSize} 字节）`)
      for (const record of outcome.migrated) {
        mlog(
          'db-migration',
          `${record.filename} 执行成功 · ${record.durationMs}ms · SHA-256 ${record.sha256} · 备份 ${outcome.backupPath}`
        )
      }
      return {
        ok: true,
        migrated: outcome.migrated,
        backupPath: outcome.backupPath
      }
  }
}
