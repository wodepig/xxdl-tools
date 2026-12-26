import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  PINNED_ALIAS_MAX_LENGTH,
  emptyAliasMap,
  normalizePinnedAlias,
  parsePinnedAliasMap,
  pinnedAliasFor,
  withPinnedAlias
} from '../src/renderer/src/utils/pinnedAliases.ts'
import {
  pinnedProjectTarget,
  useDensePinnedGrid
} from '../src/renderer/src/utils/pinnedProjects.ts'

test('固定项别名表容忍损坏输入，按类型隔离 ID，并限制为 60 字', () => {
  assert.deepEqual(parsePinnedAliasMap(null), emptyAliasMap())
  assert.deepEqual(parsePinnedAliasMap('{broken'), emptyAliasMap())
  assert.deepEqual(parsePinnedAliasMap('[]'), emptyAliasMap())
  const map = parsePinnedAliasMap(
    JSON.stringify({
      tool: { same: '  工作台方案  ', bad: 1 },
      project: { same: '星舰计划' },
      task: { other: '  ' },
      unknown: { x: '不应读取' }
    })
  )
  assert.equal(pinnedAliasFor(map, 'tool', 'same', '原工具'), '工作台方案')
  assert.equal(pinnedAliasFor(map, 'project', 'same', '原项目'), '星舰计划')
  assert.equal(pinnedAliasFor(map, 'task', 'same', '原任务'), '原任务')
  assert.deepEqual(Object.keys(map), ['tool', 'project', 'task'])
  assert.equal(normalizePinnedAlias('  a  '), 'a')
  assert.equal(normalizePinnedAlias('长'.repeat(80)).length, PINNED_ALIAS_MAX_LENGTH)
})

test('重命名只生成前端显示映射，空值或原名恢复默认且不串类型', () => {
  let map = withPinnedAlias(emptyAliasMap(), 'project', 'p1', '  星舰  ', '项目一')
  assert.equal(pinnedAliasFor(map, 'project', 'p1', '项目一'), '星舰')
  assert.equal(pinnedAliasFor(map, 'task', 'p1', '项目一'), '项目一')
  assert.equal(pinnedAliasFor(map, 'project', 'p2', '项目二'), '项目二')

  const other = withPinnedAlias(map, 'tool', 'p1', '工具别名', '工具原名')
  assert.equal(pinnedAliasFor(other, 'project', 'p1', '项目一'), '星舰')
  assert.equal(pinnedAliasFor(other, 'tool', 'p1', '工具原名'), '工具别名')
  assert.equal(pinnedAliasFor(map, 'project', 'p1', '项目一'), '星舰', '修改不原地污染旧映射')

  map = withPinnedAlias(map, 'project', 'p1', '   ', '项目一')
  assert.equal(pinnedAliasFor(map, 'project', 'p1', '项目一'), '项目一')
  assert.equal(map.project.p1, undefined)
  map = withPinnedAlias(map, 'project', 'p1', '项目一', '项目一')
  assert.equal(map.project.p1, undefined)
})

test('固定项目快捷跳转按最新归档状态选目标，已删除项目不可导航', () => {
  assert.deepEqual(pinnedProjectTarget({ id: 'p1', isArchived: false, isDeleted: false }), {
    name: 'project',
    query: { view: 'active', tab: 'projects', project: 'p1' }
  })
  assert.deepEqual(pinnedProjectTarget({ id: 'p2', isArchived: true, isDeleted: false }), {
    name: 'project',
    query: { view: 'archived', tab: 'projects', project: 'p2' }
  })
  assert.equal(pinnedProjectTarget({ id: 'p3', isArchived: false, isDeleted: true }), null)
  assert.equal(pinnedProjectTarget(null), null)
})

test('默认应用设置包含独立的 pinnedProjects 列表', () => {
  const root = resolve(import.meta.dirname, '..')
  const workbench = readFileSync(resolve(root, 'src/shared/types/workbench.ts'), 'utf8')
  const settings = readFileSync(resolve(root, 'src/shared/types/settings.ts'), 'utf8')
  assert.match(workbench, /pinnedProjects:\s*\[\]/)
  assert.match(settings, /pinnedProjects:\s*string\[\]/)
})

test('工具、项目、任务固定分区共用严格超过 3 个才切换两列的规则', () => {
  assert.equal(useDensePinnedGrid(0), false)
  assert.equal(useDensePinnedGrid(1), false)
  assert.equal(useDensePinnedGrid(3), false)
  assert.equal(useDensePinnedGrid(4), true)
  assert.equal(useDensePinnedGrid(8), true)
})
