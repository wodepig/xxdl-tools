import type { WatermarkPreset } from '../../shared/types/watermark'
import {
  listPresets,
  replaceAllPresets
} from '../db/repositories/watermarkPresets'

/**
 * 水印预设存储。
 *
 * 底层从 `<数据根目录>/tools/watermark.json`（数组）换成
 * `tool_watermark_presets` 表，load/save 签名与「数组语义」保持不变，
 * DOCX/PPT 水印工具与批量图片/视频加水印工具依旧共用同一份预设。
 */
export function loadWatermarkPresets(): WatermarkPreset[] {
  return listPresets()
}

export function saveWatermarkPresets(presets: WatermarkPreset[]): void {
  replaceAllPresets(presets)
}
