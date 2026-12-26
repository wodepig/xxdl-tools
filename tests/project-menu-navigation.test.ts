import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createProjectMenuMemory,
  projectMenuDestination,
  rememberProjectRoute
} from '../src/renderer/src/composables/layout/projectMenuNavigation.ts'

test('项目菜单在当前项目内回列表，离开后恢复最后停留的项目路由', () => {
  const memory = createProjectMenuMemory()
  assert.equal(projectMenuDestination(memory, 'dashboard'), null)

  const editingPrompt = '/projects?project=p1&task=t1'
  rememberProjectRoute(memory, 'project', editingPrompt)
  assert.equal(projectMenuDestination(memory, 'tool'), editingPrompt)
  assert.equal(projectMenuDestination(memory, 'dashboard'), editingPrompt)
  assert.equal(projectMenuDestination(memory, 'project'), null)

  // 离开项目后的路由不能覆盖项目记忆。
  rememberProjectRoute(memory, 'tool', '/tools/json-formatter')
  rememberProjectRoute(memory, 'dashboard', '/')
  assert.equal(projectMenuDestination(memory, 'tool'), editingPrompt)
})

test('项目内部切换会更新最后停留界面，点项目回列表后的记忆也随之更新', () => {
  const memory = createProjectMenuMemory()
  rememberProjectRoute(memory, 'project', '/projects?project=p1&task=t1')
  rememberProjectRoute(memory, 'project', '/projects?project=p1&tab=prompts')
  assert.equal(projectMenuDestination(memory, 'tool'), '/projects?project=p1&tab=prompts')

  const listFromParentClick = projectMenuDestination(memory, 'project')
  assert.equal(listFromParentClick, null)
  rememberProjectRoute(memory, 'project', '/projects')
  assert.equal(projectMenuDestination(memory, 'tool'), '/projects')
})
