import { join } from 'path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import type { WatermarkPreset } from '../../shared/types/watermark'
import { getAppDataDir } from './paths'

/**
 * 水印预设存储。
 *
 * 落在 `<数据根目录>/tools/watermark.json`，是一个数组。
 * DOCX/PPT 水印工具与批量图片加水印工具**共用同一份**，
 * 一边新建的预设另一边立即可用。
 */
function getPresetsPath(): string {
  const dir = join(getAppDataDir(), 'tools')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return join(dir, 'watermark.json')
}

export function loadWatermarkPresets(): WatermarkPreset[] {
  const p = getPresetsPath()
  if (!existsSync(p)) return []
  try {
    const parsed = JSON.parse(readFileSync(p, 'utf-8'))
    return Array.isArray(parsed) ? (parsed as WatermarkPreset[]) : []
  } catch {
    return []
  }
}

export function saveWatermarkPresets(presets: WatermarkPreset[]): void {
  writeFileSync(getPresetsPath(), JSON.stringify(presets, null, 2), 'utf-8')
}
