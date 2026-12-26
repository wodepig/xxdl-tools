import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { resolve } from 'node:path'
import { loadSqlMigrations } from '../src/main/db/sqlMigrationFiles.ts'
import { executeSqlMigrations } from '../src/main/db/sqlMigrations.ts'
import {
  getRecentSearchToolIds,
  normalizeRecentToolIds,
  queryContentSearch,
  queryPromptSearch,
  RECENT_SEARCH_TOOLS_KEY,
  RECENT_SEARCH_TOOL_STORE_LIMIT,
  recordRecentSearchTool
} from '../src/main/db/repositories/search.ts'

const SQL_DIR = resolve(import.meta.dirname, '../sql')

function seededDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  executeSqlMigrations(db, loadSqlMigrations(SQL_DIR))
  const t = Date.now()
  db.prepare(
    `INSERT INTO project (id, name, kind, category, status, description, created_at, updated_at)
     VALUES ('p-hit', '星舰计划', 'default', '', 'active', '项目说明', ?, ?)`
  ).run(t, t)
  db.prepare("UPDATE project SET icon = 'i-lucide-rocket' WHERE id = 'p-hit'").run()
  db.prepare(
    `INSERT INTO project_task
      (id, project_id, title, description, status, priority, progress, created_at, updated_at)
     VALUES ('t-hit', 'p-hit', '星舰任务', '普通描述', 'in_progress', 2, 0, ?, ?)`
  ).run(t + 1, t + 1)
  const insertPrompt = db.prepare(
    `INSERT INTO project_prompt
      (id, task_id, project_id, title, content, type, sort_order, created_at, updated_at, is_completed)
     VALUES (?, 't-hit', 'p-hit', ?, ?, 'other', 0, ?, ?, 0)`
  )
  insertPrompt.run('pr-title', '星舰提示词标题', '普通正文', t + 2, t + 2)
  insertPrompt.run('pr-content', '普通标题', '这里只有提示词才有的暗号', t + 3, t + 3)
  return db
}

test('默认内容查询不含提示词，提示词独立查询只返回有效提示词', () => {
  const db = seededDb()
  try {
    const general = queryContentSearch(db, '星舰')
    assert.deepEqual(
      general.groups.map((group) => group.type),
      ['project', 'task']
    )
    assert.equal(
      general.groups.some((group) => group.type === 'prompt'),
      false
    )
    assert.equal(general.groups[0]?.hits[0]?.icon, 'i-lucide-rocket')

    const prompt = queryPromptSearch(db, '星舰')
    assert.deepEqual(
      prompt.groups.map((group) => group.type),
      ['prompt']
    )
    assert.equal(prompt.groups[0]?.hits[0]?.routeName, 'tasks')
    assert.equal(prompt.groups[0]?.hits[0]?.routeQuery.prompt, 'pr-title')

    const secret = '只有提示词才有的暗号'
    assert.deepEqual(queryContentSearch(db, secret).groups, [])
    const promptByContent = queryPromptSearch(db, secret)
    assert.equal(promptByContent.groups[0]?.hits[0]?.id, 'pr-content')
    assert.match(promptByContent.groups[0]?.hits[0]?.snippet ?? '', /暗号/)

    // 删除提示词后按需查询也不再返回。
    db.prepare("UPDATE project_prompt SET is_deleted = 1 WHERE id = 'pr-content'").run()
    assert.deepEqual(queryPromptSearch(db, secret).groups, [])
    assert.deepEqual(queryPromptSearch(db, '').groups, [])
  } finally {
    db.close()
  }
})

test('最近使用工具只记录搜索点击：倒序去重、验证启用状态并持久化', () => {
  const db = seededDb()
  try {
    assert.deepEqual(getRecentSearchToolIds(db), [])
    assert.deepEqual(recordRecentSearchTool(db, 'json-formatter'), ['json-formatter'])
    assert.deepEqual(recordRecentSearchTool(db, 'base64'), ['base64', 'json-formatter'])
    assert.deepEqual(recordRecentSearchTool(db, 'json-formatter'), ['json-formatter', 'base64'])
    assert.deepEqual(getRecentSearchToolIds(db), ['json-formatter', 'base64'])

    // 无效工具不写入；禁用工具拒绝新增，但历史原值不会被异常破坏。
    assert.equal(recordRecentSearchTool(db, ''), null)
    assert.equal(recordRecentSearchTool(db, 'not-a-tool'), null)
    db.prepare("UPDATE tool_registry SET enabled = 0 WHERE tool_id = 'url-formatter'").run()
    assert.equal(recordRecentSearchTool(db, 'url-formatter'), null)
    assert.deepEqual(getRecentSearchToolIds(db), ['json-formatter', 'base64'])
  } finally {
    db.close()
  }
})

test('最近工具历史值容错并限制最多保留 20 条', () => {
  const many = Array.from({ length: 25 }, (_, i) => `tool-${i}`)
  const normalized = normalizeRecentToolIds({ toolIds: [...many, 'tool-0', '', 3] })
  assert.equal(normalized.length, RECENT_SEARCH_TOOL_STORE_LIMIT)
  assert.equal(normalized[0], 'tool-0')
  assert.equal(normalized[19], 'tool-19')
  assert.deepEqual(normalizeRecentToolIds({ toolIds: 'bad' }), [])

  const db = seededDb()
  try {
    db.prepare('UPDATE workbench_config SET value_json = ? WHERE key = ?').run(
      '{broken json',
      RECENT_SEARCH_TOOLS_KEY
    )
    // 初始种子没有该键时插入损坏值，同样应安全回退为空。
    db.prepare(
      'INSERT OR REPLACE INTO workbench_config (key, value_json, updated_at) VALUES (?, ?, ?)'
    ).run(RECENT_SEARCH_TOOLS_KEY, '{broken json', Date.now())
    assert.deepEqual(getRecentSearchToolIds(db), [])
    assert.deepEqual(recordRecentSearchTool(db, 'base64'), ['base64'])
  } finally {
    db.close()
  }
})
