import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSidebarAfterNavigation } from '../src/renderer/src/composables/layout/sidebarNavigation.ts'

const base = {
  pinned: false,
  userExpanded: false,
  keepOpen: false,
  viewportNarrow: false
}

test('工具之间切换标签或内部路由不改变侧栏临时收窄状态', () => {
  assert.deepEqual(resolveSidebarAfterNavigation({ ...base, fromName: 'tool', toName: 'tool' }), {
    consumeKeepOpen: false,
    narrow: null
  })
  // 已经是收窄态时不强制展开；固定/手动展开也不改变。
  assert.equal(
    resolveSidebarAfterNavigation({ ...base, pinned: true, fromName: 'tool', toName: 'tool' })
      .narrow,
    null
  )
  assert.equal(
    resolveSidebarAfterNavigation({
      ...base,
      userExpanded: true,
      viewportNarrow: true,
      fromName: 'tool',
      toName: 'tool'
    }).narrow,
    null
  )
})

test('从其他菜单进入工具沿用未固定自动收起、固定侧栏按视口宽度', () => {
  assert.deepEqual(
    resolveSidebarAfterNavigation({ ...base, fromName: 'tool-manage', toName: 'tool' }),
    { consumeKeepOpen: false, narrow: true }
  )
  assert.deepEqual(
    resolveSidebarAfterNavigation({
      ...base,
      pinned: true,
      fromName: 'tool-manage',
      toName: 'tool'
    }),
    { consumeKeepOpen: false, narrow: false }
  )
  assert.deepEqual(
    resolveSidebarAfterNavigation({
      ...base,
      pinned: true,
      viewportNarrow: true,
      fromName: 'dashboard',
      toName: 'tool'
    }),
    { consumeKeepOpen: false, narrow: true }
  )
})

test('一次性保持展开、用户主动展开与回到非工具页语义不变', () => {
  assert.deepEqual(
    resolveSidebarAfterNavigation({
      ...base,
      keepOpen: true,
      fromName: 'dashboard',
      toName: 'tool'
    }),
    { consumeKeepOpen: true, narrow: null }
  )
  assert.deepEqual(
    resolveSidebarAfterNavigation({
      ...base,
      userExpanded: true,
      fromName: 'settings',
      toName: 'tool'
    }),
    { consumeKeepOpen: false, narrow: null }
  )
  // 关闭最后一个标签 / 回工作台后解除工具页临时收窄（按宽屏恢复）。
  assert.deepEqual(
    resolveSidebarAfterNavigation({ ...base, fromName: 'tool', toName: 'dashboard' }),
    { consumeKeepOpen: false, narrow: false }
  )
  assert.deepEqual(
    resolveSidebarAfterNavigation({
      ...base,
      viewportNarrow: true,
      fromName: 'tool',
      toName: 'project'
    }),
    { consumeKeepOpen: false, narrow: true }
  )
})
