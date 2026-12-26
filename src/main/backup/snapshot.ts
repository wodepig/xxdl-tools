import { copyFileSync, existsSync, mkdirSync, renameSync, statSync, unlinkSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/**
 * 数据库一致性快照。设置页的手动备份和迁移前自动备份共用这一份实现，
 * 区别只在于由谁决定目标路径。
 */

export type SnapshotResult = { ok: true; path: string; size: number } | { ok: false; error: string }

function sqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

function removeIfExists(file: string): void {
  try {
    if (existsSync(file)) unlinkSync(file)
  } catch {
    /* 清理失败留给后续步骤报错 */
  }
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0')
}

/** 本地时间戳，精确到毫秒，供文件名使用 */
export function backupTimestamp(date = new Date()): string {
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}${pad(date.getMilliseconds(), 3)}`
  )
}

/** 只读校验一个 SQLite 快照能否正常打开并通过 integrity_check。 */
export function verifySnapshotIntegrity(file: string): string | null {
  if (!existsSync(file)) return '备份文件不存在'
  let conn: DatabaseSync | null = null
  try {
    conn = new DatabaseSync(file, { readOnly: true })
    const check = conn.prepare('PRAGMA integrity_check').get() as
      Record<string, unknown> | undefined
    const value = check ? String(Object.values(check)[0] ?? '') : ''
    return value === 'ok' ? null : `备份库完整性校验失败：${value || '未知错误'}`
  } catch (error) {
    return `读取备份失败：${error instanceof Error ? error.message : String(error)}`
  } finally {
    try {
      conn?.close()
    } catch {
      /* 忽略关闭失败 */
    }
  }
}

/**
 * 用 VACUUM INTO 写出快照，先写同目录临时文件并验证，再改名为目标文件。
 * 不修改数据库内容；调用方负责在迁移开始前调用。
 */
export function createDatabaseSnapshot(db: DatabaseSync, target: string): SnapshotResult {
  const temp = `${target}.tmp-${process.pid}-${Date.now()}`
  removeIfExists(temp)
  try {
    mkdirSync(dirname(target), { recursive: true })
    db.exec(`VACUUM INTO ${sqlString(temp)}`)
    const invalid = verifySnapshotIntegrity(temp)
    if (invalid) {
      removeIfExists(temp)
      return { ok: false, error: invalid }
    }
    removeIfExists(target)
    renameSync(temp, target)
    return { ok: true, path: target, size: statSync(target).size }
  } catch (error) {
    removeIfExists(temp)
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * 迁移前的自动备份。目标固定写到当前数据目录的 backups/，不覆盖既有备份。
 */
export function createPreMigrationSnapshot(
  db: DatabaseSync,
  dataRoot: string,
  now = new Date()
): SnapshotResult {
  try {
    const dir = join(dataRoot, 'backups')
    mkdirSync(dir, { recursive: true })
    const base = `workbench.pre-migration-${backupTimestamp(now)}`
    let target = join(dir, `${base}.db`)
    let suffix = 1
    while (existsSync(target)) {
      target = join(dir, `${base}-${suffix}.db`)
      suffix++
    }
    return createDatabaseSnapshot(db, target)
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/** 恢复前保留原库；当前连接必须先关闭，确保主文件不包含未合并的 WAL。 */
export function copyPreRestoreSnapshot(currentFile: string, dataRoot: string): string {
  const dir = dataRoot
  const base = `workbench.pre-restore-${backupTimestamp()}`
  let target = join(dir, `${base}.db`)
  let suffix = 1
  while (existsSync(target)) {
    target = join(dir, `${base}-${suffix}.db`)
    suffix++
  }
  mkdirSync(dir, { recursive: true })
  copyFileSync(currentFile, target)
  return target
}
