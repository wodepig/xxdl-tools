import { getDb } from '../connection'
import type { WindowState } from '../../../shared/types/workbench'

type WindowRow = {
  x: number | null
  y: number | null
  width: number
  height: number
  maximized: number
  display_id: number | null
  updated_at: number
}

/** 读取窗口上次状态；没有记录返回 null */
export function getWindowState(): WindowState | null {
  const row = getDb()
    .prepare(
      'SELECT x, y, width, height, maximized, display_id, updated_at FROM window_state WHERE id = 1'
    )
    .get() as unknown as WindowRow | undefined
  if (!row) return null
  return {
    x: row.x,
    y: row.y,
    width: row.width,
    height: row.height,
    maximized: row.maximized === 1,
    display_id: row.display_id,
    updated_at: row.updated_at
  }
}

export type WindowStateInput = Omit<WindowState, 'updated_at'>

/** 落盘窗口状态（单行 upsert） */
export function saveWindowState(state: WindowStateInput): void {
  getDb()
    .prepare(
      `INSERT INTO window_state (id, x, y, width, height, maximized, display_id, updated_at)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         x = excluded.x, y = excluded.y,
         width = excluded.width, height = excluded.height,
         maximized = excluded.maximized, display_id = excluded.display_id,
         updated_at = excluded.updated_at`
    )
    .run(
      state.x,
      state.y,
      state.width,
      state.height,
      state.maximized ? 1 : 0,
      state.display_id,
      Date.now()
    )
}
