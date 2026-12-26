import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, type Dirent } from 'node:fs'
import { join } from 'node:path'
import { TextDecoder } from 'node:util'

/**
 * 随应用发布的 SQL 迁移文件清单。
 *
 * 只读取传入的目录，不接触数据库。哈希针对磁盘上的原始字节；SQL 按 UTF-8
 * 解码后交给执行器，不再改写文件内容。
 */

export const SQL_MIGRATION_FILE_PATTERN = /^(\d{3})_?([a-z][a-z0-9_-]*)\.sql$/

export interface SqlMigrationFile {
  filename: string
  version: number
  sha256: string
  sizeBytes: number
  sql: string
}

export class SqlMigrationFilesError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SqlMigrationFilesError'
  }
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/**
 * 读取并校验目录中的全部 .sql 文件。
 *
 * - 文件名必须是 NNNname.sql 或 NNN_name.sql，使用三位数字前缀。
 * - 序号必须从一开始连续且唯一；所有文件按序号执行。
 * - 空文件、非普通文件、非法 UTF-8 直接拒绝。
 */
export function loadSqlMigrations(sqlDir: string): SqlMigrationFile[] {
  let entries: Dirent[]
  try {
    entries = readdirSync(sqlDir, { withFileTypes: true })
  } catch (error) {
    throw new SqlMigrationFilesError(
      `无法读取 SQL 迁移目录 ${sqlDir}：${error instanceof Error ? error.message : String(error)}`
    )
  }

  const sqlEntries = entries.filter((entry) => entry.name.toLowerCase().endsWith('.sql'))
  if (sqlEntries.length === 0) {
    throw new SqlMigrationFilesError(`SQL 迁移目录 ${sqlDir} 中没有 .sql 文件`)
  }

  const decoder = new TextDecoder('utf-8', { fatal: true })
  const files: SqlMigrationFile[] = []
  const seenVersions = new Set<number>()

  for (const entry of sqlEntries) {
    const match = SQL_MIGRATION_FILE_PATTERN.exec(entry.name)
    if (!match) {
      throw new SqlMigrationFilesError(`非法 SQL 迁移文件名：${entry.name}`)
    }
    if (!entry.isFile()) {
      throw new SqlMigrationFilesError(`SQL 迁移必须是普通文件：${entry.name}`)
    }

    const version = Number.parseInt(match[1], 10)
    if (seenVersions.has(version)) {
      throw new SqlMigrationFilesError(`SQL 迁移序号重复：${match[1]}`)
    }
    seenVersions.add(version)

    const filePath = join(sqlDir, entry.name)
    const bytes = readFileSync(filePath)
    let sql: string
    try {
      sql = decoder.decode(bytes)
    } catch {
      throw new SqlMigrationFilesError(`SQL 迁移不是有效的 UTF-8：${entry.name}`)
    }
    // BOM 不属于 SQL 语法，但不改写哈希对应的原始字节。
    if (sql.charCodeAt(0) === 0xfeff) sql = sql.slice(1)
    if (sql.trim().length === 0) {
      throw new SqlMigrationFilesError(`SQL 迁移文件为空：${entry.name}`)
    }

    files.push({
      filename: entry.name,
      version,
      sha256: sha256Hex(bytes),
      sizeBytes: bytes.byteLength,
      sql
    })
  }

  files.sort((a, b) => a.version - b.version)
  for (let i = 0; i < files.length; i++) {
    if (files[i].version !== i + 1) {
      throw new SqlMigrationFilesError(
        `SQL 迁移序号必须从 001 开始连续：缺少 ${String(i + 1).padStart(3, '0')}`
      )
    }
  }
  return files
}
