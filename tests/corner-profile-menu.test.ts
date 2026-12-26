import test from 'node:test'
import assert from 'node:assert/strict'
import { CORNER_MENU_ITEMS } from '../src/renderer/src/components/layout/cornerMenuConfig.ts'
import {
  DEFAULT_WORKBENCH_MENU_ITEMS,
  WORKBENCH_MENU_CONFIG_VERSION
} from '../src/shared/types/workbench-menu.ts'

test('左下角悬浮菜单视觉顺序自上而下，个人资料紧邻底部操作栏', () => {
  assert.deepEqual(
    CORNER_MENU_ITEMS.map((item) => [item.id, item.label]),
    [
      ['layout', '菜单栏显示'],
      ['categories', '工具分类维护'],
      ['menu-items', '菜单项管理'],
      ['app-settings', '应用设置'],
      ['profile', '个人资料']
    ]
  )
  assert.equal(CORNER_MENU_ITEMS.at(-1)?.routeName, null)
  assert.deepEqual(
    CORNER_MENU_ITEMS.filter((item) => item.routeName).map((item) => item.routeName),
    ['settings-layout', 'settings-categories', 'settings-menu-items', 'settings']
  )
})

test('默认导航菜单不再生成设置树，菜单契约升级到 v4', () => {
  const removed = new Set([
    'settings',
    'settings-app',
    'settings-menu-items',
    'settings-categories',
    'settings-layout'
  ])
  assert.equal(DEFAULT_WORKBENCH_MENU_ITEMS.length, 9)
  assert.equal(
    DEFAULT_WORKBENCH_MENU_ITEMS.some((item) => removed.has(item.id)),
    false
  )
  assert.equal(
    DEFAULT_WORKBENCH_MENU_ITEMS.some((item) => item.group === 'system'),
    false
  )
  assert.equal(WORKBENCH_MENU_CONFIG_VERSION, 4)
})
