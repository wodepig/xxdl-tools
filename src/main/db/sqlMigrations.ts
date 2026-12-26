import type { DatabaseSync } from 'node:sqlite'
import type { SqlMigrationFile } from './sqlMigrationFiles'

/**
 * SQL 迁移的检查与执行（纯 Node + node:sqlite，不依赖 Electron）。
 *
 * 执行记录是唯一版本依据。这里不会建迁移历史表：它由 001init.sql 自己建立，
 * 因此“有业务表但没有历史”的老库不会在检查阶段被悄悄改写成已迁移状态。
 */

export const MIGRATION_HISTORY_TABLE = 'schema_migrations'

export interface AppliedSqlMigration {
  filename: string
  version: number
  sha256: string
  executedAt: number
  durationMs: number
  sizeBytes: number
}

export type SqlMigrationPlan =
  | {
      status: 'pending'
      pending: SqlMigrationFile[]
      applied: AppliedSqlMigration[]
    }
  | {
      status: 'current'
      pending: []
      applied: AppliedSqlMigration[]
    }
  | {
      status: 'manual-repair' | 'blocked'
      code: string
      message: string
      pending: []
      applied: AppliedSqlMigration[]
    }

export class SqlMigrationExecutionError extends Error {
  readonly filename: string

  constructor(filename: string, cause: unknown) {
    super(
      `执行 SQL 迁移 ${filename} 失败，本轮更改已回滚：${cause instanceof Error ? cause.message : String(cause)}`,
      { cause }
    )
    this.name = 'SqlMigrationExecutionError'
    this.filename = filename
  }
}

const HISTORY_COLUMNS = ['filename', 'sha256', 'executed_at', 'duration_ms', 'size_bytes'] as const

function blocked(
  code: string,
  message: string,
  applied: AppliedSqlMigration[] = []
): SqlMigrationPlan {
  return { status: 'blocked', code, message, pending: [], applied }
}

function manualRepair(
  code: string,
  message: string,
  applied: AppliedSqlMigration[] = []
): SqlMigrationPlan {
  return { status: 'manual-repair', code, message, pending: [], applied }
}

function tableExists(db: DatabaseSync, name: string): boolean {
  return !!db
    .prepare("SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(name)
}

function readHistory(db: DatabaseSync): AppliedSqlMigration[] {
  const cols = db.prepare(`PRAGMA table_info(${MIGRATION_HISTORY_TABLE})`).all() as unknown as {
    name: string
  }[]
  const names = new Set(cols.map((col) => col.name))
  const missing = HISTORY_COLUMNS.filter((name) => !names.has(name))
  if (missing.length > 0) {
    throw new Error(`${MIGRATION_HISTORY_TABLE} 缺少列：${missing.join('、')}`)
  }

  const rows = db
    .prepare(
      `SELECT filename, sha256, executed_at AS executedAt, duration_ms AS durationMs,
              size_bytes AS sizeBytes
       FROM ${MIGRATION_HISTORY_TABLE} ORDER BY filename`
    )
    .all() as unknown as {
    filename: unknown
    sha256: unknown
    executedAt: unknown
    durationMs: unknown
    sizeBytes: unknown
  }[]

  return rows.map((row) => {
    if (
      typeof row.filename !== 'string' ||
      typeof row.sha256 !== 'string' ||
      typeof row.executedAt !== 'number' ||
      typeof row.durationMs !== 'number' ||
      typeof row.sizeBytes !== 'number'
    ) {
      throw new Error(`${MIGRATION_HISTORY_TABLE} 存在字段类型无效的执行记录`)
    }
    const match = /^(\d{3})/.exec(row.filename)
    if (!match) throw new Error(`${MIGRATION_HISTORY_TABLE} 存在非法文件名记录：${row.filename}`)
    return {
      filename: row.filename,
      version: Number.parseInt(match[1], 10),
      sha256: row.sha256,
      executedAt: row.executedAt,
      durationMs: row.durationMs,
      sizeBytes: row.sizeBytes
    }
  })
}

/**
 * 只读检查数据库当前状态，返回待执行批次或阻塞原因。不修改数据库。
 */
export function planSqlMigrations(db: DatabaseSync, files: SqlMigrationFile[]): SqlMigrationPlan {
  if (files.length === 0) {
    return blocked('EMPTY_MANIFEST', '应用内没有可用的 SQL 迁移文件')
  }

  let hasHistoryTable: boolean
  let objects: { type: string; name: string }[]
  try {
    hasHistoryTable = tableExists(db, MIGRATION_HISTORY_TABLE)
    objects = db
      .prepare(
        "SELECT type, name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name"
      )
      .all() as unknown as { type: string; name: string }[]
  } catch (error) {
    return blocked(
      'INSPECT_FAILED',
      `读取数据库结构失败：${error instanceof Error ? error.message : String(error)}`
    )
  }

  if (!hasHistoryTable) {
    if (objects.length === 0) {
      return {
        status: 'pending',
        pending: files,
        applied: []
      }
    }
    return manualRepair(
      'HISTORY_MISSING',
      '数据库中已有表或其他结构，但没有 SQL 迁移执行记录。请先按文档核对并手动补记 001init.sql，应用不会自动补记。'
    )
  }

  let applied: AppliedSqlMigration[]
  try {
    applied = readHistory(db)
  } catch (error) {
    return blocked(
      'HISTORY_INVALID',
      `SQL 迁移执行记录无效：${error instanceof Error ? error.message : String(error)}`
    )
  }

  if (applied.length === 0) {
    return manualRepair(
      'HISTORY_EMPTY',
      '数据库中已有结构，但 SQL 迁移执行记录为空。请先按文档核对并手动补记 001init.sql，应用不会自动补记。'
    )
  }

  // 记录必须对应随当前应用发布的连续文件前缀，哈希和顺序都不能漂移。
  for (let i = 0; i < applied.length; i++) {
    const record = applied[i]
    const file = files[i]
    if (!file || record.filename !== file.filename) {
      const known = files.some((candidate) => candidate.filename === record.filename)
      return blocked(
        known ? 'HISTORY_ORDER_INVALID' : 'APPLIED_FILE_MISSING',
        known
          ? `SQL 迁移记录不是连续的执行前缀：记录为 ${record.filename}，当前应为 ${file?.filename ?? '（无）'}`
          : `数据库已执行 ${record.filename}，但当前应用没有这个 SQL 文件`,
        applied
      )
    }
    if (record.sha256 !== file.sha256) {
      return blocked(
        'APPLIED_FILE_CHANGED',
        `已执行的 SQL 文件 ${record.filename} 与执行时哈希不一致；已发布的迁移文件不可修改`,
        applied
      )
    }
  }

  const pending = files.slice(applied.length)
  if (pending.length === 0) {
    return { status: 'current', pending: [], applied }
  }
  return { status: 'pending', pending, applied }
}

/**
 * 将给定待执行批次与执行记录放在同一个 SQLite 事务里。
 * 任一文件或记录写入失败，整批回滚；返回值只在 COMMIT 成功后返回。
 */
export function executeSqlMigrations(
  db: DatabaseSync,
  pending: SqlMigrationFile[]
): AppliedSqlMigration[] {
  if (pending.length === 0) return []

  const insertSql = `INSERT INTO ${MIGRATION_HISTORY_TABLE}
       (filename, sha256, executed_at, duration_ms, size_bytes)
     VALUES (?, ?, ?, ?, ?)`
  const result: AppliedSqlMigration[] = []

  db.exec('BEGIN IMMEDIATE')
  try {
    for (const file of pending) {
      const startedAt = performance.now()
      try {
        db.exec(file.sql)
      } catch (error) {
        throw new SqlMigrationExecutionError(file.filename, error)
      }
      const durationMs = Math.max(0, Math.round(performance.now() - startedAt))
      const executedAt = Date.now()
      // 不能在执行 001 之前 prepare：历史表由 001init.sql 自己建立。
      db.prepare(insertSql).run(file.filename, file.sha256, executedAt, durationMs, file.sizeBytes)
      result.push({
        filename: file.filename,
        version: file.version,
        sha256: file.sha256,
        executedAt,
        durationMs,
        sizeBytes: file.sizeBytes
      })
    }
    db.exec('COMMIT')
    return result
  } catch (error) {
    try {
      db.exec('ROLLBACK')
    } catch {
      /* 保留原始失败原因；下次打开时 SQLite 仍会回滚未提交事务 */
    }
    throw error
  }
}
