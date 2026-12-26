import test from 'node:test'
import assert from 'node:assert/strict'
import { ICON_NAME_MAX, isIconName, optionalIconName, parseIconName } from '../src/shared/icons.ts'

test('本地图标名称允许 Heroicons、Lucide 与 Tabler，拒绝任意前缀与脚本内容', () => {
  assert.equal(isIconName('i-lucide-rocket'), true)
  assert.equal(isIconName('i-heroicons-squares-2x2'), true)
  assert.equal(isIconName('i-lucide-chart-no-axes-column-increasing'), true)
  assert.equal(isIconName('i-tabler-building-skyscraper'), true)
  assert.equal(isIconName('i-tabler-rocket'), true)
  assert.equal(isIconName('i-tabler2-rocket'), false)
  assert.equal(isIconName('mdi-rocket'), false)
  assert.equal(isIconName('i-lucide-'), false)
  assert.equal(isIconName('i-lucide-Rocket'), false)
  assert.equal(isIconName('i-lucide-rocket" onclick="x'), false)
  assert.equal(isIconName('https://example.com/x.svg'), false)
  assert.equal(isIconName(`i-lucide-${'a'.repeat(ICON_NAME_MAX)}`), false)
  assert.deepEqual(parseIconName('i-lucide-folder-kanban'), {
    prefix: 'lucide',
    key: 'folder-kanban'
  })
  assert.deepEqual(parseIconName('i-heroicons-folder'), { prefix: 'heroicons', key: 'folder' })
  assert.deepEqual(parseIconName('i-tabler-rocket'), { prefix: 'tabler', key: 'rocket' })
  assert.equal(parseIconName('i-other-folder'), null)
})

test('可选项目图标空值归一为 null，非法值以 undefined 拒绝', () => {
  assert.equal(optionalIconName(null), null)
  assert.equal(optionalIconName(undefined), null)
  assert.equal(optionalIconName(''), null)
  assert.equal(optionalIconName('   '), null)
  assert.equal(optionalIconName(' i-lucide-rocket '), 'i-lucide-rocket')
  assert.equal(optionalIconName('i-heroicons-folder'), 'i-heroicons-folder')
  assert.equal(optionalIconName('i-tabler-rocket'), 'i-tabler-rocket')
  assert.equal(optionalIconName('https://bad'), undefined)
  assert.equal(optionalIconName(123), undefined)
})
