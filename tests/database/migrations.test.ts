import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  loadSqlMigrations,
  sha256Hex,
  SqlMigrationFilesError,
  type SqlMigrationFile
} from '../../src/main/db/sqlMigrationFiles.ts'
import {
  executeSqlMigrations,
  planSqlMigrations,
  SqlMigrationExecutionError
} from '../../src/main/db/sqlMigrations.ts'
import { confirmAndExecuteSqlMigrations } from '../../src/main/db/migrationBatch.ts'
import {
  createDatabaseSnapshot,
  createPreMigrationSnapshot,
  verifySnapshotIntegrity
} from '../../src/main/backup/snapshot.ts'
import { validateRestorableSnapshot } from '../../src/main/backup/validateSnapshot.ts'

const PROJECT_ROOT = resolve(import.meta.dirname, '../..')
const SQL_DIR = join(PROJECT_ROOT, 'sql')
const INIT_FILE = join(SQL_DIR, '001init.sql')
const INIT_SHA256 = '545efc4f321ce344e235602d4b86cb4f0c3deb38d3f089eda7724dbc08b2ffa3'
const INIT_SIZE = 28623
const COMPLETION_FILE = join(SQL_DIR, '002add_prompt_completion.sql')
const COMPLETION_SHA256 = '581faf6b7740ac709e9da889117b8d85479b5269e303a3ce6e8457c8ca95104b'
const COMPLETION_SIZE = 190
const TEXT_TOOLS_FILE = join(SQL_DIR, '003add_text_tools.sql')
const TEXT_TOOLS_SHA256 = 'c839d1cbf75e7bc1f67356ad4739c84da312fb0cb770fa479ffcd7139fdcf20b'
const TEXT_TOOLS_SIZE = 1890
const CORNER_MENU_FILE = join(SQL_DIR, '004merge_settings_into_profile_menu.sql')
const CORNER_MENU_SHA256 = 'df9b7f8e2faa72b525a3dbfa62607380432a13897951ab0821a067094677beda'
const CORNER_MENU_SIZE = 573
const PROJECT_ICON_FILE = join(SQL_DIR, '005add_project_icon.sql')
const PROJECT_ICON_SHA256 = 'bfbda81eb077a9bf0eb3f8c46f65107e693edfa2a1788650eeeae3b09b191146'
const PROJECT_ICON_SIZE = 165

function tempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix))
}

function cleanupDir(t: test.TestContext, dir: string): void {
  t.after(() => rmSync(dir, { recursive: true, force: true }))
}

function openDb(t: test.TestContext, dir: string): DatabaseSync {
  const db = new DatabaseSync(join(dir, 'workbench.db'))
  db.exec('PRAGMA foreign_keys = ON')
  t.after(() => {
    try {
      db.close()
    } catch {
      /* 测试可能已主动关闭 */
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 20 })
  })
  return db
}

function makeManifest(dir: string, extra: Record<string, string> = {}): SqlMigrationFile[] {
  copyFileSync(INIT_FILE, join(dir, '001init.sql'))
  for (const [name, sql] of Object.entries(extra)) {
    writeFileSync(join(dir, name), sql, 'utf8')
  }
  return loadSqlMigrations(dir)
}

function userObjects(db: DatabaseSync): { type: string; name: string }[] {
  return db
    .prepare(
      "SELECT type, name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name"
    )
    .all() as unknown as { type: string; name: string }[]
}

test('001init.sql 基线不可修改，当前清单按序号包含提示词与文本工具变更', () => {
  const bytes = readFileSync(INIT_FILE)
  assert.equal(sha256Hex(bytes), INIT_SHA256)
  assert.equal(bytes.byteLength, INIT_SIZE)
  assert.equal(bytes.includes(Buffer.from('\r\n')), false)

  const files = loadSqlMigrations(SQL_DIR)
  assert.deepEqual(
    files.map((file) => [file.filename, file.version]),
    [
      ['001init.sql', 1],
      ['002add_prompt_completion.sql', 2],
      ['003add_text_tools.sql', 3],
      ['004merge_settings_into_profile_menu.sql', 4],
      ['005add_project_icon.sql', 5]
    ]
  )
  assert.equal(files[0].sha256, INIT_SHA256)
  assert.equal(files[1].sha256, COMPLETION_SHA256)
  assert.equal(files[1].sizeBytes, COMPLETION_SIZE)
  assert.equal(files[2].sha256, TEXT_TOOLS_SHA256)
  assert.equal(files[2].sizeBytes, TEXT_TOOLS_SIZE)
  assert.equal(files[3].sha256, CORNER_MENU_SHA256)
  assert.equal(files[3].sizeBytes, CORNER_MENU_SIZE)
  assert.equal(files[4].sha256, PROJECT_ICON_SHA256)
  assert.equal(files[4].sizeBytes, PROJECT_ICON_SIZE)
  const sql = files[0].sql
  for (const table of [
    'schema_migrations',
    'workbench_config',
    'menu_items',
    'menu_categories',
    'project',
    'project_task',
    'project_prompt',
    'todo_item',
    'tool_registry',
    'tool_state',
    'tool_quick_phrase_items'
  ]) {
    assert.match(sql, new RegExp(`CREATE TABLE ${table} \\(`))
  }
  assert.match(sql, /route_query TEXT/)
  assert.match(sql, /tags_json TEXT NOT NULL DEFAULT '\[\]'/)
  assert.match(sql, /INSERT INTO menu_items/)
  assert.match(sql, /INSERT INTO tool_registry/)
  assert.match(files[1].sql, /ALTER TABLE project_prompt/)
  assert.match(files[1].sql, /is_completed INTEGER NOT NULL DEFAULT 0/)
  assert.match(files[2].sql, /'url-formatter'/)
  assert.match(files[2].sql, /'encoding-converter'/)
  assert.match(files[2].sql, /'jwt-key'/)
  assert.match(files[3].sql, /UPDATE menu_items/)
  assert.match(files[3].sql, /DELETE FROM menu_items/)
  assert.match(files[4].sql, /ALTER TABLE project ADD COLUMN icon TEXT/)
})

test('空库依次执行当前全部 SQL，逐文件记录哈希、时间、耗时并通过后续检查', (t) => {
  const root = tempDir('xxdl-fresh-')
  const db = openDb(t, root)
  const files = loadSqlMigrations(SQL_DIR)

  const before = planSqlMigrations(db, files)
  assert.equal(before.status, 'pending')
  assert.equal(before.pending.length, 5)
  assert.equal(userObjects(db).length, 0)

  const records = executeSqlMigrations(db, before.pending)
  assert.equal(records.length, 5)
  assert.equal(records[0].filename, '001init.sql')
  assert.equal(records[0].sha256, INIT_SHA256)
  assert.equal(records[0].sizeBytes, INIT_SIZE)
  assert.ok(Number.isFinite(records[0].executedAt) && records[0].executedAt > 0)
  assert.ok(Number.isInteger(records[0].durationMs) && records[0].durationMs >= 0)
  assert.equal(records[1].filename, '002add_prompt_completion.sql')
  assert.equal(records[1].sha256, COMPLETION_SHA256)
  assert.equal(records[1].sizeBytes, COMPLETION_SIZE)
  assert.equal(records[2].filename, '003add_text_tools.sql')
  assert.equal(records[2].sha256, TEXT_TOOLS_SHA256)
  assert.equal(records[2].sizeBytes, TEXT_TOOLS_SIZE)
  assert.equal(records[3].filename, '004merge_settings_into_profile_menu.sql')
  assert.equal(records[3].sha256, CORNER_MENU_SHA256)
  assert.equal(records[3].sizeBytes, CORNER_MENU_SIZE)
  assert.equal(records[4].filename, '005add_project_icon.sql')
  assert.equal(records[4].sha256, PROJECT_ICON_SHA256)
  assert.equal(records[4].sizeBytes, PROJECT_ICON_SIZE)

  const after = planSqlMigrations(db, files)
  assert.equal(after.status, 'current')
  assert.equal(after.pending.length, 0)
  assert.equal(after.applied.length, 5)
  assert.equal(after.applied[0].sha256, INIT_SHA256)
  assert.equal(after.applied[1].sha256, COMPLETION_SHA256)
  assert.equal(after.applied[2].sha256, TEXT_TOOLS_SHA256)
  assert.equal(after.applied[3].sha256, CORNER_MENU_SHA256)
  assert.equal(after.applied[4].sha256, PROJECT_ICON_SHA256)

  const counts = db
    .prepare(
      `SELECT
         (SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%') AS tables,
         (SELECT count(*) FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%') AS indexes,
         (SELECT count(*) FROM menu_items) AS menus,
         (SELECT count(*) FROM menu_categories) AS categories,
         (SELECT count(*) FROM project_dict) AS dict,
         (SELECT count(*) FROM tool_registry) AS tools,
         (SELECT count(*) FROM tool_state) AS states,
         (SELECT count(*) FROM workbench_config) AS config`
    )
    .get() as Record<string, number>
  assert.deepEqual(
    { ...counts },
    {
      tables: 25,
      indexes: 21,
      menus: 9,
      categories: 6,
      dict: 31,
      tools: 16,
      states: 16,
      config: 4
    }
  )
  assert.equal((db.prepare('SELECT count(*) AS n FROM project').get() as { n: number }).n, 0)
  assert.equal((db.prepare('SELECT count(*) AS n FROM tool_config').get() as { n: number }).n, 0)
  assert.equal(db.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok')
  assert.equal(
    (
      db
        .prepare('SELECT json_extract(value_json, ?) AS v FROM workbench_config WHERE key = ?')
        .get('$.showToolCategories', 'app_settings') as { v: number }
    ).v,
    1
  )

  // 固定校验当前实际库的 45 个表/索引定义；不能只凭表数量通过。
  const schemaRows = db
    .prepare(
      `SELECT type || ':' || name AS key, sql FROM sqlite_master
       WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name != 'schema_migrations'
       ORDER BY key`
    )
    .all() as unknown as { key: string; sql: string }[]
  const fingerprint = createHash('sha256')
  for (const row of schemaRows) {
    fingerprint.update(row.key)
    fingerprint.update('\0')
    fingerprint.update(row.sql)
    fingerprint.update('\0')
  }
  assert.equal(schemaRows.length, 45)
  assert.equal(
    fingerprint.digest('hex'),
    '09a08b9844991116289a19e6b0bf032e369d6d56c10d0cd6e937d0d12f052197'
  )
})

test('002 只为已有提示词补充默认未完成的 is_completed，并约束只能为 0 或 1', (t) => {
  const root = tempDir('xxdl-prompt-completion-')
  const db = openDb(t, root)
  const files = loadSqlMigrations(SQL_DIR)

  // 模拟已经执行过 001 且保存了用户提示词的数据库。
  const base = executeSqlMigrations(db, [files[0]])
  assert.deepEqual(
    base.map((record) => record.filename),
    ['001init.sql']
  )
  const insertBefore = db.prepare(
    `INSERT INTO project_prompt
       (id, task_id, project_id, title, content, type, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  insertBefore.run('prm-old', 'task-1', null, '旧提示词', '原有正文', 'other', 0, 100, 200)

  const pending = planSqlMigrations(db, files)
  assert.equal(pending.status, 'pending')
  assert.deepEqual(
    pending.pending.map((file) => file.filename),
    [
      '002add_prompt_completion.sql',
      '003add_text_tools.sql',
      '004merge_settings_into_profile_menu.sql',
      '005add_project_icon.sql'
    ]
  )
  const applied = executeSqlMigrations(db, pending.pending)
  assert.equal(applied.length, 4)
  assert.equal(applied[0].filename, '002add_prompt_completion.sql')
  assert.equal(applied[0].sha256, COMPLETION_SHA256)

  const oldRow = db
    .prepare(
      `SELECT title, content, created_at AS createdAt, updated_at AS updatedAt,
              is_completed AS isCompleted
       FROM project_prompt WHERE id = ?`
    )
    .get('prm-old') as Record<string, unknown>
  assert.deepEqual(
    { ...oldRow },
    { title: '旧提示词', content: '原有正文', createdAt: 100, updatedAt: 200, isCompleted: 0 }
  )

  // 新建语句不提供完成列时由默认值写入未完成。
  insertBefore.run('prm-new', 'task-1', null, '新提示词', '新建正文', 'other', 1, 300, 300)
  assert.equal(
    (
      db
        .prepare('SELECT is_completed AS isCompleted FROM project_prompt WHERE id = ?')
        .get('prm-new') as { isCompleted: number }
    ).isCompleted,
    0
  )

  db.prepare('UPDATE project_prompt SET is_completed = 1 WHERE id = ?').run('prm-old')
  db.prepare('UPDATE project_prompt SET is_completed = 0 WHERE id = ?').run('prm-old')
  assert.throws(
    () => db.prepare('UPDATE project_prompt SET is_completed = 2 WHERE id = ?').run('prm-old'),
    /CHECK constraint failed/
  )
  assert.throws(
    () => db.prepare('UPDATE project_prompt SET is_completed = NULL WHERE id = ?').run('prm-old'),
    /NOT NULL constraint failed/
  )
  assert.equal(planSqlMigrations(db, files).status, 'current')
})

test('已有表却没有记录，或只有空历史表时进入人工修复，不自动改库', (t) => {
  const root = tempDir('xxdl-manual-')
  const db = openDb(t, root)
  db.exec('CREATE TABLE legacy_user_data (id INTEGER PRIMARY KEY, value TEXT)')
  db.exec("INSERT INTO legacy_user_data (value) VALUES ('不能丢')")
  const files = loadSqlMigrations(SQL_DIR)

  const plan = planSqlMigrations(db, files)
  assert.equal(plan.status, 'manual-repair')
  assert.equal(plan.code, 'HISTORY_MISSING')
  assert.deepEqual(plan.pending, [])
  assert.deepEqual(
    userObjects(db).map((object) => object.name),
    ['legacy_user_data']
  )
  assert.equal(
    (db.prepare('SELECT value FROM legacy_user_data').get() as { value: string }).value,
    '不能丢'
  )

  db.exec(`CREATE TABLE schema_migrations (
    filename TEXT PRIMARY KEY,
    sha256 TEXT NOT NULL,
    executed_at INTEGER NOT NULL,
    duration_ms INTEGER NOT NULL,
    size_bytes INTEGER NOT NULL
  )`)
  const empty = planSqlMigrations(db, files)
  assert.equal(empty.status, 'manual-repair')
  assert.equal(empty.code, 'HISTORY_EMPTY')
  assert.equal(
    (db.prepare('SELECT count(*) AS n FROM schema_migrations').get() as { n: number }).n,
    0
  )
})

test('已执行文件被修改、记录缺失、未知未来文件和非法历史都会阻止执行', (t) => {
  const root = tempDir('xxdl-integrity-')
  const db = openDb(t, root)
  const files = loadSqlMigrations(SQL_DIR)
  executeSqlMigrations(db, files)

  const changedFiles = [{ ...files[0], sha256: 'f'.repeat(64) }, files[1]]
  const changed = planSqlMigrations(db, changedFiles)
  assert.equal(changed.status, 'blocked')
  assert.equal(changed.code, 'APPLIED_FILE_CHANGED')
  assert.deepEqual(changed.pending, [])

  db.prepare("DELETE FROM schema_migrations WHERE filename != '001init.sql'").run()
  db.prepare("UPDATE schema_migrations SET filename = '002unknown.sql'").run()
  const missing = planSqlMigrations(db, files)
  assert.equal(missing.status, 'blocked')
  assert.equal(missing.code, 'APPLIED_FILE_MISSING')

  db.exec('DELETE FROM schema_migrations')
  db.prepare(`INSERT INTO schema_migrations VALUES (?, ?, ?, ?, ?)`).run(
    '001init.sql',
    INIT_SHA256,
    Date.now(),
    0,
    INIT_SIZE
  )
  db.prepare(`INSERT INTO schema_migrations VALUES (?, ?, ?, ?, ?)`).run(
    '003future.sql',
    'a'.repeat(64),
    Date.now(),
    0,
    1
  )
  const gap = planSqlMigrations(db, files)
  assert.equal(gap.status, 'blocked')
  assert.equal(gap.code, 'APPLIED_FILE_MISSING')
})

test('多个待执行文件按前缀顺序执行并各自记录；后续启动不再有待执行文件', (t) => {
  const sqlDir = tempDir('xxdl-sql-files-')
  cleanupDir(t, sqlDir)
  const files = makeManifest(sqlDir, {
    '002add_note.sql': "ALTER TABLE project_dict ADD COLUMN note TEXT NOT NULL DEFAULT '';",
    '003_seed_note.sql': "UPDATE project_dict SET note = 'migrated' WHERE type = 'lead_source';"
  })
  assert.deepEqual(
    files.map((file) => file.version),
    [1, 2, 3]
  )

  const root = tempDir('xxdl-multiple-')
  const db = openDb(t, root)
  const first = planSqlMigrations(db, files)
  assert.equal(first.status, 'pending')
  assert.deepEqual(
    first.pending.map((file) => file.filename),
    ['001init.sql', '002add_note.sql', '003_seed_note.sql']
  )

  const records = executeSqlMigrations(db, first.pending)
  assert.deepEqual(
    records.map((record) => record.filename),
    ['001init.sql', '002add_note.sql', '003_seed_note.sql']
  )
  assert.deepEqual(
    (
      db.prepare('SELECT filename FROM schema_migrations ORDER BY filename').all() as unknown as {
        filename: string
      }[]
    ).map((row) => row.filename),
    records.map((record) => record.filename)
  )
  assert.equal(
    (
      db.prepare("SELECT count(*) AS n FROM project_dict WHERE note = 'migrated'").get() as {
        n: number
      }
    ).n,
    5
  )
  assert.equal(planSqlMigrations(db, files).status, 'current')
})

test('任一 SQL 失败会回滚整批 DDL、数据与所有执行记录', (t) => {
  const sqlDir = tempDir('xxdl-sql-rollback-')
  cleanupDir(t, sqlDir)
  const files = makeManifest(sqlDir, {
    '002creates.sql':
      'CREATE TABLE rollback_probe (id INTEGER PRIMARY KEY); INSERT INTO rollback_probe VALUES (1);',
    '003fails.sql': 'INSERT INTO rollback_probe VALUES (2); INSERT INTO missing_table VALUES (3);'
  })
  const root = tempDir('xxdl-rollback-')
  const db = openDb(t, root)
  const plan = planSqlMigrations(db, files)
  assert.equal(plan.status, 'pending')

  assert.throws(
    () => executeSqlMigrations(db, plan.pending),
    (error: unknown) =>
      error instanceof SqlMigrationExecutionError && error.filename === '003fails.sql'
  )
  assert.deepEqual(userObjects(db), [])
  const retry = planSqlMigrations(db, files)
  assert.equal(retry.status, 'pending')
  assert.equal(retry.pending.length, 3)
})

test('迁移前快照包含执行前数据、已验证且连续备份不覆盖旧文件', (t) => {
  const root = tempDir('xxdl-backup-')
  const db = openDb(t, root)
  const files = loadSqlMigrations(SQL_DIR)

  const first = createPreMigrationSnapshot(db, root, new Date(2026, 0, 2, 3, 4, 5, 6))
  assert.equal(first.ok, true)
  if (!first.ok) assert.fail(first.error)
  assert.equal(verifySnapshotIntegrity(first.path), null)
  assert.match(first.path, /workbench\.pre-migration-20260102-030405006\.db$/)
  const backup = new DatabaseSync(first.path, { readOnly: true })
  assert.equal(userObjects(backup).length, 0)
  backup.close()

  executeSqlMigrations(db, files)
  const second = createPreMigrationSnapshot(db, root, new Date(2026, 0, 2, 3, 4, 5, 6))
  assert.equal(second.ok, true)
  if (!second.ok) assert.fail(second.error)
  assert.notEqual(second.path, first.path)
  assert.match(second.path, /workbench\.pre-migration-20260102-030405006-1\.db$/)
  const snapshot = new DatabaseSync(second.path, { readOnly: true })
  assert.equal(
    (snapshot.prepare('SELECT count(*) AS n FROM menu_items').get() as { n: number }).n,
    9
  )
  assert.equal(snapshot.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok')
  snapshot.close()

  const invalidRoot = join(root, 'not-a-directory')
  writeFileSync(invalidRoot, 'occupied')
  const failed = createPreMigrationSnapshot(db, invalidRoot)
  assert.equal(failed.ok, false)
})

test('SQL 文件清单拒绝空文件、重复序号、断号和非法命名', (t) => {
  const emptyDir = tempDir('xxdl-empty-sql-')
  cleanupDir(t, emptyDir)
  assert.throws(() => loadSqlMigrations(emptyDir), SqlMigrationFilesError)

  const duplicateDir = tempDir('xxdl-duplicate-sql-')
  cleanupDir(t, duplicateDir)
  const init = readFileSync(INIT_FILE)
  writeFileSync(join(duplicateDir, '001init.sql'), init)
  writeFileSync(join(duplicateDir, '001other.sql'), 'SELECT 1;')
  assert.throws(
    () => loadSqlMigrations(duplicateDir),
    (error: unknown) => error instanceof SqlMigrationFilesError && /重复/.test(error.message)
  )

  const gapDir = tempDir('xxdl-gap-sql-')
  cleanupDir(t, gapDir)
  writeFileSync(join(gapDir, '001init.sql'), init)
  writeFileSync(join(gapDir, '003gap.sql'), 'SELECT 1;')
  assert.throws(
    () => loadSqlMigrations(gapDir),
    (error: unknown) => error instanceof SqlMigrationFilesError && /连续/.test(error.message)
  )

  const badNameDir = tempDir('xxdl-name-sql-')
  cleanupDir(t, badNameDir)
  writeFileSync(join(badNameDir, '001init.sql'), init)
  writeFileSync(join(badNameDir, 'change.sql'), 'SELECT 1;')
  assert.throws(
    () => loadSqlMigrations(badNameDir),
    (error: unknown) => error instanceof SqlMigrationFilesError && /文件名/.test(error.message)
  )

  const emptyFileDir = tempDir('xxdl-empty-file-sql-')
  cleanupDir(t, emptyFileDir)
  writeFileSync(join(emptyFileDir, '001init.sql'), init)
  writeFileSync(join(emptyFileDir, '002empty.sql'), '  \n\t')
  assert.throws(
    () => loadSqlMigrations(emptyFileDir),
    (error: unknown) => error instanceof SqlMigrationFilesError && /为空/.test(error.message)
  )
})

test('确认门禁：无待执行 SQL 不确认不备份；取消或备份失败绝不执行', async (t) => {
  const files = loadSqlMigrations(SQL_DIR)

  const currentRoot = tempDir('xxdl-gate-current-')
  const currentDb = openDb(t, currentRoot)
  executeSqlMigrations(currentDb, files)
  let currentConfirmed = 0
  let currentBackedUp = 0
  const current = await confirmAndExecuteSqlMigrations(currentDb, files, {
    confirm: async () => {
      currentConfirmed++
      return true
    },
    backup: () => {
      currentBackedUp++
      return { ok: true, path: 'unused', size: 1 }
    }
  })
  assert.equal(current.status, 'current')
  assert.equal(currentConfirmed, 0)
  assert.equal(currentBackedUp, 0)

  const cancelRoot = tempDir('xxdl-gate-cancel-')
  const cancelDb = openDb(t, cancelRoot)
  let cancelBackedUp = 0
  const canceled = await confirmAndExecuteSqlMigrations(cancelDb, files, {
    confirm: async (plan) => {
      assert.deepEqual(
        plan.pending.map((file) => file.filename),
        [
          '001init.sql',
          '002add_prompt_completion.sql',
          '003add_text_tools.sql',
          '004merge_settings_into_profile_menu.sql',
          '005add_project_icon.sql'
        ]
      )
      return false
    },
    backup: () => {
      cancelBackedUp++
      return { ok: true, path: 'unused', size: 1 }
    }
  })
  assert.equal(canceled.status, 'canceled')
  assert.equal(cancelBackedUp, 0)
  assert.deepEqual(userObjects(cancelDb), [])

  const failRoot = tempDir('xxdl-gate-backup-')
  const failDb = openDb(t, failRoot)
  let backupCalls = 0
  const failed = await confirmAndExecuteSqlMigrations(failDb, files, {
    confirm: async () => true,
    backup: () => {
      backupCalls++
      return { ok: false, error: '模拟磁盘写满' }
    }
  })
  assert.deepEqual(failed, { status: 'backup-failed', error: '模拟磁盘写满' })
  assert.equal(backupCalls, 1)
  assert.deepEqual(userObjects(failDb), [])
  assert.equal(planSqlMigrations(failDb, files).status, 'pending')
})

test('确认门禁：备份发生在任何 DDL 之前，SQL 失败时返回备份路径和回滚结果', async (t) => {
  const successRoot = tempDir('xxdl-gate-success-')
  const successDb = openDb(t, successRoot)
  const successFiles = loadSqlMigrations(SQL_DIR)
  const events: string[] = []
  const success = await confirmAndExecuteSqlMigrations(successDb, successFiles, {
    confirm: async () => {
      events.push('confirm')
      assert.equal(userObjects(successDb).length, 0)
      return true
    },
    backup: () => {
      events.push('backup')
      assert.equal(
        successDb
          .prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = 'schema_migrations'")
          .get()?.n,
        0
      )
      return { ok: true, path: 'memory.success.db', size: 123 }
    }
  })
  assert.equal(success.status, 'executed')
  assert.deepEqual(events, ['confirm', 'backup'])
  assert.equal(success.status === 'executed' && success.migrated.length, 5)
  assert.equal(planSqlMigrations(successDb, successFiles).status, 'current')

  const sqlDir = tempDir('xxdl-gate-fail-sql-')
  cleanupDir(t, sqlDir)
  const failingFiles = makeManifest(sqlDir, {
    '002fails.sql': 'CREATE TABLE should_rollback (id INTEGER); INSERT INTO nope VALUES (1);'
  })
  const failRoot = tempDir('xxdl-gate-fail-execute-')
  const failDb = openDb(t, failRoot)
  const failed = await confirmAndExecuteSqlMigrations(failDb, failingFiles, {
    confirm: async () => true,
    backup: () => ({ ok: true, path: 'memory.failed.db', size: 456 })
  })
  assert.equal(failed.status, 'execution-failed')
  if (failed.status === 'execution-failed') {
    assert.equal(failed.backupPath, 'memory.failed.db')
    assert.match(failed.error, /002fails\.sql/)
  }
  assert.deepEqual(userObjects(failDb), [])
  assert.equal(planSqlMigrations(failDb, failingFiles).status, 'pending')
})

test('恢复前只读校验：当前和较旧合法快照可恢复，空库、无历史与篡改记录被拒绝', (t) => {
  const files = loadSqlMigrations(SQL_DIR)

  const currentRoot = tempDir('xxdl-restore-current-')
  const currentDb = openDb(t, currentRoot)
  executeSqlMigrations(currentDb, files)
  const currentBackup = join(currentRoot, 'current-backup.db')
  const currentSnapshot = createDatabaseSnapshot(currentDb, currentBackup)
  assert.equal(currentSnapshot.ok, true)
  assert.equal(validateRestorableSnapshot(currentBackup, files), null)

  const sqlDir = tempDir('xxdl-restore-newer-app-')
  cleanupDir(t, sqlDir)
  copyFileSync(INIT_FILE, join(sqlDir, '001init.sql'))
  copyFileSync(COMPLETION_FILE, join(sqlDir, '002add_prompt_completion.sql'))
  copyFileSync(TEXT_TOOLS_FILE, join(sqlDir, '003add_text_tools.sql'))
  copyFileSync(CORNER_MENU_FILE, join(sqlDir, '004merge_settings_into_profile_menu.sql'))
  copyFileSync(PROJECT_ICON_FILE, join(sqlDir, '005add_project_icon.sql'))
  writeFileSync(join(sqlDir, '006next.sql'), 'SELECT 1;', 'utf8')
  const newerFiles = loadSqlMigrations(sqlDir)
  assert.equal(validateRestorableSnapshot(currentBackup, newerFiles), null)

  const tampered = join(currentRoot, 'tampered-backup.db')
  copyFileSync(currentBackup, tampered)
  const tamperedDb = new DatabaseSync(tampered)
  tamperedDb.prepare('UPDATE schema_migrations SET sha256 = ?').run('0'.repeat(64))
  tamperedDb.close()
  assert.match(validateRestorableSnapshot(tampered, files) ?? '', /无法由当前应用升级/)

  const freshRoot = tempDir('xxdl-restore-fresh-')
  const freshDb = openDb(t, freshRoot)
  const freshBackup = join(freshRoot, 'fresh-backup.db')
  assert.equal(createDatabaseSnapshot(freshDb, freshBackup).ok, true)
  assert.match(validateRestorableSnapshot(freshBackup, files) ?? '', /不是已初始化的/)

  const legacyRoot = tempDir('xxdl-restore-legacy-')
  const legacyDb = openDb(t, legacyRoot)
  legacyDb.exec('CREATE TABLE legacy_only (id INTEGER PRIMARY KEY)')
  const legacyBackup = join(legacyRoot, 'legacy-backup.db')
  assert.equal(createDatabaseSnapshot(legacyDb, legacyBackup).ok, true)
  assert.match(validateRestorableSnapshot(legacyBackup, files) ?? '', /人工核对并补记/)
})

test('005 为已有项目补充可空 icon 列，旧项目保持 NULL 且可写本地图标名', (t) => {
  const root = tempDir('xxdl-project-icon-')
  const db = openDb(t, root)
  const files = loadSqlMigrations(SQL_DIR)
  executeSqlMigrations(db, files.slice(0, 4))
  const now = Date.now()
  db.prepare(
    `INSERT INTO project
      (id, name, kind, category, color, status, description, created_at, updated_at)
     VALUES ('prj-old-icon', '旧项目', 'default', '', NULL, 'active', '', ?, ?)`
  ).run(now, now)

  executeSqlMigrations(db, [files[4]])
  const oldRow = db.prepare("SELECT icon, color FROM project WHERE id = 'prj-old-icon'").get() as {
    icon: string | null
    color: string | null
  }
  assert.deepEqual({ ...oldRow }, { icon: null, color: null })
  const iconColumn = (
    db.prepare('PRAGMA table_info(project)').all() as unknown as { name: string; type: string }[]
  ).find((column) => column.name === 'icon')
  assert.equal(iconColumn?.type, 'TEXT')

  db.prepare("UPDATE project SET icon = 'i-lucide-rocket' WHERE id = 'prj-old-icon'").run()
  assert.equal(
    (db.prepare("SELECT icon FROM project WHERE id = 'prj-old-icon'").get() as { icon: string })
      .icon,
    'i-lucide-rocket'
  )
  db.prepare("UPDATE project SET icon = NULL WHERE id = 'prj-old-icon'").run()
  assert.equal(
    (db.prepare("SELECT icon FROM project WHERE id = 'prj-old-icon'").get() as { icon: null }).icon,
    null
  )
})

test('004 合并设置菜单：删除内置设置树，提升自建子菜单并保留其他菜单', (t) => {
  const root = tempDir('xxdl-corner-menu-')
  const db = openDb(t, root)
  const files = loadSqlMigrations(SQL_DIR)
  executeSqlMigrations(db, files.slice(0, 3))
  const now = Date.now()
  db.prepare(
    `INSERT INTO menu_items
      (id, label, icon, route_name, parent_id, group_name, sort_order, visible, disabled, builtin, customized, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, 0, 0, ?, ?)`
  ).run(
    'custom-settings-child',
    '我的入口',
    'i-heroicons-star',
    'settings',
    'settings-app',
    'system',
    99,
    now,
    now
  )
  db.prepare(
    `INSERT INTO menu_items
      (id, label, icon, route_name, parent_id, group_name, sort_order, visible, disabled, builtin, customized, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, 0, 0, ?, ?)`
  ).run(
    'custom-root',
    '保留入口',
    'i-heroicons-link',
    'settings-layout',
    null,
    'main',
    98,
    now,
    now
  )

  executeSqlMigrations(db, [files[3]])
  const ids = (db.prepare('SELECT id FROM menu_items ORDER BY id').all() as { id: string }[]).map(
    (row) => row.id
  )
  for (const removed of [
    'settings',
    'settings-app',
    'settings-menu-items',
    'settings-categories',
    'settings-layout'
  ]) {
    assert.equal(ids.includes(removed), false)
  }
  assert.equal(ids.includes('custom-root'), true)
  assert.equal(ids.includes('custom-settings-child'), true)
  assert.deepEqual(
    {
      ...(db
        .prepare(
          "SELECT parent_id AS parentId, route_name AS routeName, builtin FROM menu_items WHERE id = 'custom-settings-child'"
        )
        .get() as object)
    },
    { parentId: null, routeName: 'settings', builtin: 0 }
  )
  assert.equal(db.prepare('SELECT count(*) AS n FROM menu_items').get()?.n, 11)
})
