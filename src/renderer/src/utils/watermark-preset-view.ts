/**
 * 水印预设的展示文案。
 *
 * 预设选择器、水印管理页、两个工具页的预设信息区都用这里，
 * 避免三处各写一遍「平铺 / 居中」和「文字×2 + 图片×1」。
 */

import type { WatermarkPreset } from '../../../shared/types/watermark'
import { normalizeWatermarkItems } from '../../../shared/watermark-preset'
import { WATERMARK_POSITION_OPTIONS } from './watermark-text'

/** 位置的中文名 */
export function positionLabel(position: WatermarkPreset['position']): string {
  const hit = WATERMARK_POSITION_OPTIONS.find((opt) => opt.value === position)
  return hit?.label ?? position
}

/** 内容构成：「文字」「图片」「多组 · 文字×2 + 图片×1」 */
export function presetContentSummary(preset: WatermarkPreset): string {
  const items = normalizeWatermarkItems(preset)
  const first = items[0]
  if (!first) return '空'
  if (items.length <= 1) return first.type === 'text' ? '文字' : '图片'

  const textCount = items.filter((item) => item.type === 'text').length
  const imageCount = items.length - textCount
  const parts: string[] = []
  if (textCount > 0) parts.push(`文字×${textCount}`)
  if (imageCount > 0) parts.push(`图片×${imageCount}`)
  return `多组 · ${parts.join(' + ')}`
}

/** 一行元信息：平铺 · 透明度 80% · 3 组 */
export function presetMetaSummary(preset: WatermarkPreset): string {
  const items = normalizeWatermarkItems(preset)
  const parts = [positionLabel(preset.position), `透明度 ${preset.opacity}%`]
  if (items.length > 1) parts.push(`${items.length} 组`)
  return parts.join(' · ')
}

/** 搜索用：名称 + 所有文字项内容 */
export function presetSearchText(preset: WatermarkPreset): string {
  const texts = normalizeWatermarkItems(preset)
    .filter((item) => item.type === 'text')
    .map((item) => item.content)
  return [preset.name, ...texts].join(' ').toLowerCase()
}
