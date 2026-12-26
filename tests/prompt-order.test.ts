import test from 'node:test'
import assert from 'node:assert/strict'
import {
  sortSummaryPrompts,
  sortTaskPrompts,
  type TaskPromptSortMode
} from '../src/shared/promptOrder.ts'
import type { ChangeType } from '../src/shared/types/project.ts'

interface FixturePrompt {
  id: string
  isCompleted: boolean
  createdAt: number
  updatedAt: number
  type: ChangeType
  index: number
}

const prompts: FixturePrompt[] = [
  { id: 'u1', isCompleted: false, createdAt: 100, updatedAt: 100, type: 'requirement', index: 1 },
  { id: 'c1', isCompleted: true, createdAt: 200, updatedAt: 1000, type: 'bug_fix', index: 2 },
  { id: 'u2', isCompleted: false, createdAt: 300, updatedAt: 300, type: 'bug_fix', index: 3 },
  { id: 'c2', isCompleted: true, createdAt: 400, updatedAt: 500, type: 'requirement', index: 4 },
  { id: 'u3', isCompleted: false, createdAt: 500, updatedAt: 200, type: 'requirement', index: 5 },
  { id: 'u4', isCompleted: false, createdAt: 500, updatedAt: 50, type: 'requirement', index: 6 }
]

function ids(items: { id: string }[]): string[] {
  return items.map((item) => item.id)
}

function sortTask(mode: TaskPromptSortMode, items: FixturePrompt[] = prompts): string[] {
  return ids(sortTaskPrompts(items, mode))
}

test('任务提示词三种排序都先排未完成，再排已完成，组内保持原规则', () => {
  assert.deepEqual(sortTask('newest'), ['u4', 'u3', 'u2', 'u1', 'c2', 'c1'])
  assert.deepEqual(sortTask('oldest'), ['u1', 'u2', 'u3', 'u4', 'c1', 'c2'])
  assert.deepEqual(sortTask('type'), ['u2', 'u4', 'u3', 'u1', 'c1', 'c2'])
})

test('排序不修改输入；勾选完成后沉底，取消完成后回到未完成组的原位置', () => {
  const original = ids(prompts)
  sortTask('newest')
  assert.deepEqual(ids(prompts), original)

  const completed = prompts.map((item) =>
    item.id === 'u3' ? { ...item, isCompleted: true } : item
  )
  assert.deepEqual(sortTask('newest', completed), ['u4', 'u2', 'u1', 'u3', 'c2', 'c1'])

  const restored = completed.map((item) =>
    item.id === 'u3' ? { ...item, isCompleted: false } : item
  )
  assert.deepEqual(sortTask('newest', restored), ['u4', 'u3', 'u2', 'u1', 'c2', 'c1'])
})

test('项目提示词汇总也先排未完成，组内按更新时间倒序', () => {
  assert.deepEqual(ids(sortSummaryPrompts(prompts)), ['u2', 'u3', 'u1', 'u4', 'c1', 'c2'])
  assert.deepEqual(ids(prompts), ['u1', 'c1', 'u2', 'c2', 'u3', 'u4'])
})
