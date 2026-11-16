import { existsSync, readFileSync } from 'fs'
import type { WatermarkPreset, WatermarkTextImageRef } from '../../shared/types/watermark'
import { normalizeWatermarkItems } from '../../shared/watermark-preset'

/** 一张待绘制的水印贴图：data 为 data URL 或纯 base64 */
export interface WatermarkSourceItem {
  type: 'text' | 'image'
  data: string
}

/** data URL → 纯 base64；本来就是 base64 时原样返回 */
export function stripDataUrl(data: string): string {
  if (!data) return ''
  const commaIdx = data.indexOf(',')
  if (commaIdx >= 0 && /^data:/i.test(data)) return data.substring(commaIdx + 1)
  return data
}

/** 读文件成 data URL；路径为空/不存在/读失败一律返回 null */
export function readFileAsDataUrl(filePath?: string | null): string | null {
  if (!filePath) return null
  try {
    if (!existsSync(filePath)) return null
    const base64 = readFileSync(filePath).toString('base64')
    if (!base64) return null
    return `data:image/png;base64,${base64}`
  } catch {
    return null
  }
}

/**
 * 把「已保存的预设 + 渲染层送来的文字贴图」解析成绘制源数组。
 *
 * - 图片项直接用 items[i].content 里的 base64，不接受外部覆盖
 * - 文字项取 textImages 里 index 匹配的临时 PNG；缺失时回退旧字段（仅 index === 0）
 * - 解析失败的项直接跳过，不影响其余项的相对顺序
 */
export function resolveSourceItems(
  preset: WatermarkPreset,
  opts?: { textImages?: WatermarkTextImageRef[]; legacyTextAsImagePath?: string }
): WatermarkSourceItem[] {
  const items = normalizeWatermarkItems(preset)
  const pathByIndex = new Map<number, string>()
  for (const ref of opts?.textImages ?? []) {
    if (Number.isInteger(ref.index) && ref.path) pathByIndex.set(ref.index, ref.path)
  }
  const legacyPath = opts?.legacyTextAsImagePath

  const sources: WatermarkSourceItem[] = []
  items.forEach((item, index) => {
    if (item.type === 'image') {
      const data = stripDataUrl(item.content)
      if (data) sources.push({ type: 'image', data })
      return
    }
    // 只有该下标确实是文字项时才采用贴图，防止并发改预设后把图贴到别的内容上
    const path = pathByIndex.get(index) ?? (index === 0 ? legacyPath : undefined)
    const data = readFileAsDataUrl(path)
    if (data) sources.push({ type: 'text', data })
  })
  return sources
}
