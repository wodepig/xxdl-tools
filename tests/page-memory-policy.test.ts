import test from 'node:test'
import assert from 'node:assert/strict'
import {
  canonicalRoutePath,
  isMenuItemActive,
  isMenuWorkspaceActive,
  menuIdsRememberedForRoute,
  pageCacheKey,
  pageMemoryPolicy,
  type MenuMemoryItem
} from '../src/renderer/src/composables/layout/pageMemoryPolicy.ts'

const menus: MenuMemoryItem[] = [
  { id: 'dashboard', routeName: 'dashboard', routeQuery: null, parentId: null },
  { id: 'project', routeName: 'project', routeQuery: null, parentId: null },
  {
    id: 'project-list',
    routeName: 'project',
    routeQuery: { view: 'active', tab: 'projects' },
    parentId: 'project'
  },
  {
    id: 'project-assets',
    routeName: 'project',
    routeQuery: { view: 'active', tab: 'assets' },
    parentId: 'project'
  },
  { id: 'tasks', routeName: 'tasks', routeQuery: null, parentId: null },
  { id: 'todo', routeName: 'todo', routeQuery: null, parentId: null },
  { id: 'tool-manage', routeName: 'tool-manage', routeQuery: null, parentId: null }
]

test('页面键规范化可省略默认 query，真正有意义的参数参与缓存键', () => {
  assert.equal(
    canonicalRoutePath({
      name: 'project',
      path: '/projects',
      query: { tab: 'projects', view: 'active' }
    }),
    '/projects'
  )
  assert.equal(
    canonicalRoutePath({
      name: 'project',
      path: '/projects',
      query: { z: '2', view: 'archived', tab: 'assets', a: '1' }
    }),
    '/projects?a=1&tab=assets&view=archived&z=2'
  )
  assert.equal(
    canonicalRoutePath({
      name: 'project',
      path: '/projects',
      query: { project: 'prj-1', tab: 'projects', view: 'active' }
    }),
    '/projects?project=prj-1'
  )
  assert.notEqual(
    pageCacheKey({ name: 'project', path: '/projects', query: {} }),
    pageCacheKey({ name: 'project', path: '/projects', query: { tab: 'assets' } })
  )
  assert.equal(
    pageCacheKey({ name: 'todo', path: '/todos', query: { focus: 't1' } }),
    pageCacheKey({ name: 'todo', path: '/todos', query: { focus: 't1' } })
  )
})

test('新页面默认完整记忆；仅工具工作区与工具管理是实时路由单例', () => {
  assert.deepEqual(pageMemoryPolicy('project'), { mode: 'full', liveRoute: false })
  assert.deepEqual(pageMemoryPolicy('todo'), { mode: 'full', liveRoute: false })
  assert.deepEqual(pageMemoryPolicy('some-new-page'), { mode: 'full', liveRoute: false })
  assert.deepEqual(pageMemoryPolicy('tool'), { mode: 'singleton', liveRoute: true })
  assert.deepEqual(pageMemoryPolicy('tool-manage'), {
    mode: 'singleton',
    liveRoute: true
  })
  assert.equal(
    pageCacheKey({ name: 'tool', path: '/tools/base64', query: {} }),
    pageCacheKey({
      name: 'tool',
      path: '/tools/timestamp',
      query: {}
    })
  )
  assert.equal(
    pageCacheKey({ name: 'tool-manage', path: '/tools', query: { category: 'text' } }),
    pageCacheKey({ name: 'tool-manage', path: '/tools', query: {} })
  )
})

test('项目总入口覆盖整个工作区，二级项只在对应 active 页面更新', () => {
  const prompt = { name: 'project', query: { project: 'p1', task: 't1' } }
  assert.deepEqual(menuIdsRememberedForRoute(menus, prompt), ['project'])
  assert.equal(isMenuWorkspaceActive('project', menus[1], prompt), true)
  assert.equal(isMenuWorkspaceActive('project-list', menus[2], prompt), false)
  assert.equal(isMenuItemActive(menus[2]!, prompt), false)

  const assets = { name: 'project', query: { tab: 'assets' } }
  assert.deepEqual(menuIdsRememberedForRoute(menus, assets), ['project', 'project-assets'])
  assert.equal(isMenuWorkspaceActive('project-assets', menus[3], assets), true)
  assert.equal(isMenuWorkspaceActive('project-assets', menus[3], prompt), false)

  const listWithDefaults = { name: 'project', query: { view: 'active', tab: 'projects' } }
  assert.deepEqual(menuIdsRememberedForRoute(menus, listWithDefaults), ['project', 'project-list'])
  assert.equal(isMenuWorkspaceActive('project-list', menus[2], listWithDefaults), true)
})

test('其他顶级菜单按工作范围记忆，左下角固定设置入口也有稳定 id', () => {
  const taskDetail = { name: 'tasks', query: { task: 'task-1' } }
  assert.deepEqual(menuIdsRememberedForRoute(menus, taskDetail), ['tasks'])
  assert.equal(isMenuWorkspaceActive('tasks', menus[4], taskDetail), true)
  assert.equal(isMenuWorkspaceActive('todo', menus[5], taskDetail), false)

  const todo = { name: 'todo', query: { focus: 'todo-1' } }
  assert.deepEqual(menuIdsRememberedForRoute(menus, todo), ['todo'])
  assert.equal(isMenuWorkspaceActive('todo', menus[5], todo), true)

  assert.deepEqual(menuIdsRememberedForRoute(menus, { name: 'settings-layout', query: {} }), [
    'layout'
  ])
  assert.equal(isMenuWorkspaceActive('layout', undefined, { name: 'settings-layout' }), true)
})
