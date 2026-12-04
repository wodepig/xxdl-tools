import { getDb } from '../connection'
import type { ToolState } from '../../../shared/types/workbench'
import { categoryExists } from './workbenchMenus'

type ToolStateRow = {
  tool_id: string
  sort_order: number
  category_override: string | null
  last_opened_at: number | null
  open_count: number
  max_history_override: number | null
  layout_json: string | null
  updated_at: number
}

function toState(row: ToolStateRow): ToolState {
  return { ...row }
}

export function getToolState(toolId: string): ToolState | null {
  const row = getDb()
    .prepare('SELECT * FROM tool_state WHERE tool_id = ?')
    .get(toolId) as unknown as ToolStateRow | undefined
  return row ? toState(row) : null
}

export function getToolStates(): ToolState[] {
  const rows = getDb()
    .prepare('SELECT * FROM tool_state ORDER BY sort_order, tool_id')
    .all() as unknown as ToolStateRow[]
  return rows.map(toState)
}

/** AppLayout 上报工具打开 */
export function recordToolOpened(toolId: string): void {
  const t = Date.now()
  getDb()
    .prepare(
      `UPDATE tool_state SET
         last_opened_at = ?, open_count = open_count + 1, updated_at = ?
       WHERE tool_id = ?`
    )
    .run(t, t, toolId)
}

export interface ToolLayoutPatch {
  sort_order?: number
  category_override?: string | null
  layout_json?: string | null
  max_history_override?: number | null
}

/**
 * 布局写入。返回是否成功：
 * category_override 非空时必须指向 menu_categories 里存在的分类（`all` 是虚拟筛选值，拒绝），
 * 否则整次写入拒绝，避免工具被归到一个已被删除 / 不存在的分类。
 */
export function setToolLayout(toolId: string, patch: ToolLayoutPatch): boolean {
  const fields: string[] = []
  const values: (string | number | null)[] = []
  if (patch.sort_order !== undefined) {
    fields.push('sort_order = ?')
    values.push(patch.sort_order)
  }
  if (patch.category_override !== undefined) {
    const v = patch.category_override
    if (v !== null && v !== '' && !categoryExists(v)) return false
    fields.push('category_override = ?')
    values.push(v === '' ? null : v)
  }
  if (patch.layout_json !== undefined) {
    fields.push('layout_json = ?')
    values.push(patch.layout_json)
  }
  if (patch.max_history_override !== undefined) {
    fields.push('max_history_override = ?')
    values.push(patch.max_history_override)
  }
  if (fields.length === 0) return false
  fields.push('updated_at = ?')
  values.push(Date.now(), toolId)
  const result = getDb()
    .prepare(`UPDATE tool_state SET ${fields.join(', ')} WHERE tool_id = ?`)
    .run(...values)
  return result.changes > 0
}

/** 清空工具运行态，但保留排序 / 分类 / 历史上限覆盖（属于布局配置，不该被清空） */
export function clearToolRuntimeStates(): void {
  getDb()
    .prepare(
      `UPDATE tool_state SET
         last_opened_at = NULL, open_count = 0, layout_json = NULL, updated_at = ?`
    )
    .run(Date.now())
}
