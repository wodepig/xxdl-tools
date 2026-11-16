/**
 * 水印预设的多组内容工具。
 *
 * 三处调用（编辑器预览、批量图片、DOCX/PPT）都走这里，
 * 保证「第几个 item 对应哪张文字贴图」的索引语义完全一致。
 */

import type {
  WatermarkPreset,
  WatermarkPresetItem,
  WatermarkTextImageRef
} from '../../../shared/types/watermark'
import { normalizeWatermarkItems } from '../../../shared/watermark-preset'
import { renderTextAsImage, stripDataUrl } from './watermark-text'

/** 编辑器里的一组可编辑内容：文字/图片两个槽位并存，切类型不丢数据 */
export interface EditableItem {
  key: string
  type: 'text' | 'image'
  text: string
  imageBase64: string
}

let keySeq = 0
function nextKey(): string {
  keySeq += 1
  return `wi_${Date.now().toString(36)}_${keySeq.toString(36)}`
}

export function makeEditableItem(type: 'text' | 'image' = 'text'): EditableItem {
  return { key: nextKey(), type, text: '', imageBase64: '' }
}

/** 预设 → 可编辑项（老预设只有一组，自然得到 1 项） */
export function toEditableItems(preset: WatermarkPreset): EditableItem[] {
  return normalizeWatermarkItems(preset).map((item) => ({
    key: nextKey(),
    type: item.type,
    text: item.type === 'text' ? item.content : '',
    imageBase64: item.type === 'image' ? item.content : ''
  }))
}

/** 可编辑项 → 预设内容项：trim 文字、丢掉空项、保持顺序 */
export function toPresetItems(items: EditableItem[]): WatermarkPresetItem[] {
  return items
    .map((item) => ({
      type: item.type,
      content: item.type === 'text' ? item.text.trim() : item.imageBase64
    }))
    .filter((item) => item.content.length > 0)
}

/** 把一组内容渲染成贴图路径；图片项直接返回 null（主进程自己读 base64） */
async function renderItemToPath(
  item: WatermarkPresetItem,
  ctx: { fontSize: number; color: string; scale: number },
  saveTempImage: (base64: string) => Promise<string>
): Promise<string | null> {
  if (item.type !== 'text' || !item.content.trim()) return null
  try {
    const dataUrl = renderTextAsImage(item.content, ctx.fontSize, ctx.color, ctx.scale)
    return await saveTempImage(stripDataUrl(dataUrl))
  } catch {
    return null
  }
}

/**
 * 编辑器预览用：文字项落盘成 PNG，返回与 items **严格对齐**的路径数组，
 * 图片项与非文字项的位置为 null。
 */
export async function materializePreviewItems(
  items: WatermarkPresetItem[],
  ctx: {
    fontSize: number
    color: string
    scale: number
    saveTempImage: (base64: string) => Promise<string>
  }
): Promise<(string | null)[]> {
  const paths: (string | null)[] = []
  for (const item of items) {
    paths.push(await renderItemToPath(item, ctx, ctx.saveTempImage))
  }
  return paths
}

/**
 * 工具页应用/预览用：只给文字项落盘，返回带下标的贴图引用。
 *
 * 参数取值与改造前逐字一致（fontSize 36 / color #000000 / scale 100），
 * 文字的双重缩放属于既有行为，不在这里调整。
 */
export async function buildTextImages(
  preset: WatermarkPreset,
  saveTempImage: (base64: string) => Promise<string>
): Promise<WatermarkTextImageRef[]> {
  const items = normalizeWatermarkItems(preset)
  const ctx = {
    fontSize: preset.fontSize || 36,
    color: preset.color || '#000000',
    scale: preset.scale || 100
  }
  const refs: WatermarkTextImageRef[] = []
  for (let index = 0; index < items.length; index++) {
    const path = await renderItemToPath(items[index], ctx, saveTempImage)
    if (path) refs.push({ index, path })
  }
  return refs
}
