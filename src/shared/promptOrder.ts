import type { ChangeType } from './types/project'

/**
 * 提示词列表统一排序规则：未完成始终在前，已完成沉底。
 * 完成状态是主分组，组内继续使用各列表原有的排序方式。
 */

export type TaskPromptSortMode = 'newest' | 'oldest' | 'type'

interface TaskPromptSortable {
  isCompleted: boolean
  createdAt: number
  type: ChangeType
  index: number
}

interface SummaryPromptSortable {
  isCompleted: boolean
  updatedAt: number
}

function compareCompletion(a: { isCompleted: boolean }, b: { isCompleted: boolean }): number {
  return Number(a.isCompleted) - Number(b.isCompleted)
}

export function compareTaskPrompts<T extends TaskPromptSortable>(
  a: T,
  b: T,
  mode: TaskPromptSortMode
): number {
  const byCompletion = compareCompletion(a, b)
  if (byCompletion !== 0) return byCompletion

  if (mode === 'oldest') return a.createdAt - b.createdAt || a.index - b.index
  if (mode === 'type') {
    return a.type.localeCompare(b.type) || b.createdAt - a.createdAt || b.index - a.index
  }
  return b.createdAt - a.createdAt || b.index - a.index
}

export function sortTaskPrompts<T extends TaskPromptSortable>(
  items: readonly T[],
  mode: TaskPromptSortMode
): T[] {
  return [...items].sort((a, b) => compareTaskPrompts(a, b, mode))
}

export function sortSummaryPrompts<T extends SummaryPromptSortable>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => compareCompletion(a, b) || b.updatedAt - a.updatedAt)
}
