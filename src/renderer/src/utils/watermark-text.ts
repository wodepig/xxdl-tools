/**
 * 文字水印预渲染。
 *
 * 主进程没有字体能力，所以文字统一由渲染进程用 Canvas 渲染成 PNG，
 * 再交给主进程按「图片贴图」处理。
 */

/** 水印位置选项 */
export const WATERMARK_POSITION_OPTIONS = [
  { label: '居中', value: 'center' },
  { label: '平铺', value: 'tile' },
  { label: '左上', value: 'top-left' },
  { label: '右上', value: 'top-right' },
  { label: '左下', value: 'bottom-left' },
  { label: '右下', value: 'bottom-right' }
] as const

/** 将文字渲染为图片 data URL（自动裁剪到文字包围盒，支持中文） */
export function renderTextAsImage(
  text: string,
  fontSize: number,
  color: string,
  scale: number
): string {
  const pxSize = Math.round(fontSize * (scale / 100))
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!

  // 先测量文字尺寸
  ctx.font = `bold ${pxSize}px "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif`
  const m = ctx.measureText(text)
  const textWidth = m.width
  const textHeight = pxSize * 1.4 // 行高估算
  const pad = Math.round(pxSize * 0.4)

  canvas.width = Math.ceil(textWidth) + pad * 2
  canvas.height = Math.ceil(textHeight) + pad * 2

  // 重新设置裁剪后的上下文
  ctx.font = `bold ${pxSize}px "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = color
  ctx.fillText(text, canvas.width / 2, canvas.height / 2)

  return canvas.toDataURL('image/png')
}

/** 生成内置样本图片（400x300 白底），返回落盘后的路径 */
export async function createSampleImage(
  saveTempImage: (base64: string) => Promise<string>
): Promise<string> {
  try {
    const canvas = document.createElement('canvas')
    canvas.width = 400
    canvas.height = 300
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, 400, 300)
    ctx.strokeStyle = '#e5e7eb'
    ctx.lineWidth = 1
    ctx.strokeRect(0.5, 0.5, 399, 299)
    ctx.strokeStyle = '#f3f4f6'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(400, 300)
    ctx.moveTo(400, 0)
    ctx.lineTo(0, 300)
    ctx.stroke()
    ctx.fillStyle = '#d1d5db'
    ctx.font = '20px sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('预览区域', 200, 155)

    const dataUrl = canvas.toDataURL('image/png')
    const base64 = dataUrl.split(',')[1]
    return await saveTempImage(base64)
  } catch {
    return ''
  }
}

/** data URL → 纯 base64 */
export function stripDataUrl(dataUrl: string): string {
  const commaIdx = dataUrl.indexOf(',')
  return commaIdx >= 0 ? dataUrl.substring(commaIdx + 1) : dataUrl
}
