/**
 * 水印预设 - 纯函数
 *
 * 一个预设可以带多组内容（items），多组之间只有「内容」不同，
 * 透明度/旋转/缩放/平铺间距/字号/颜色统一跟随预设。
 *
 * `type` 与 `content` 保留为首项的镜像，任何只读这两个字段的老代码都能继续工作。
 */

import type { WatermarkPreset, WatermarkPresetItem } from './types/watermark'

/** 一个预设最多几组内容（避免 watermark.json 被 base64 撑爆） */
export const MAX_WATERMARK_ITEMS = 8

/**
 * 取出预设的全部内容项。
 *
 * 缺省或空数组时退化为单项，因此老预设（只有 type/content）不需要迁移。
 * **不丢弃空项**：渲染层要靠同一份数组给每项算 index，丢项会导致贴图错位。
 */
export function normalizeWatermarkItems(
  preset: Pick<WatermarkPreset, 'type' | 'content' | 'items'>
): WatermarkPresetItem[] {
  if (preset.items && preset.items.length > 0) return preset.items
  return [{ type: preset.type, content: preset.content }]
}

/** 该项是否有可绘制的内容（文字要非空白，图片要非空） */
export function isRenderableItem(item: WatermarkPresetItem): boolean {
  if (!item) return false
  return item.content.trim().length > 0
}

/**
 * 写盘前的规范化：trim 文字、丢掉空项、截断到上限，并把首项同步回 type/content。
 *
 * 只在保存时调用；读取侧一律用 `normalizeWatermarkItems`，不要用它做过滤。
 */
export function finalizeWatermarkPreset(preset: WatermarkPreset): WatermarkPreset {
  const items = normalizeWatermarkItems(preset)
    .map((item) => ({
      type: item.type,
      content: item.content.trim()
    }))
    .filter(isRenderableItem)
    .slice(0, MAX_WATERMARK_ITEMS)

  const first = items[0]
  return {
    ...preset,
    items,
    type: first ? first.type : preset.type,
    content: first ? first.content : ''
  }
}
