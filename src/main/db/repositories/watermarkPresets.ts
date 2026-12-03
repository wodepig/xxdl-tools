import { getDb } from '../connection'
import { withTransaction } from '../transaction'
import type { WatermarkPreset } from '../../../shared/types/watermark'

/**
 * 水印预设（三个加水印工具共用同一份）。
 * 旧 watermark.json 是「数组」，所以这里也保持整份数组覆盖语义：
 * list() 返回数组、replaceAll() 用 DELETE + INSERT 还原顺序。
 */

type PresetRow = { data_json: string }

export function listPresets(): WatermarkPreset[] {
  const rows = getDb()
    .prepare('SELECT data_json FROM tool_watermark_presets ORDER BY sort_order, rowid')
    .all() as unknown as PresetRow[]
  const out: WatermarkPreset[] = []
  for (const row of rows) {
    try {
      const value = JSON.parse(row.data_json) as WatermarkPreset
      if (value && typeof value === 'object' && typeof value.id === 'string') out.push(value)
    } catch {
      /* 跳过损坏行 */
    }
  }
  return out
}

export function replaceAllPresets(presets: WatermarkPreset[]): void {
  withTransaction(() => {
    const db = getDb()
    db.prepare('DELETE FROM tool_watermark_presets').run()
    const t = Date.now()
    const stmt = db.prepare(
      `INSERT INTO tool_watermark_presets
       (id, name, data_json, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    presets.forEach((preset, index) => {
      stmt.run(
        preset.id,
        preset.name ?? '',
        JSON.stringify(preset),
        index,
        t,
        t
      )
    })
  })
}

export function clearPresets(): void {
  getDb().prepare('DELETE FROM tool_watermark_presets').run()
}
