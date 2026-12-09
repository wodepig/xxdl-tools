/**
 * 头像处理：File → 256×256 JPEG data URL。
 *
 * CSP 只允许 img-src 'self' data: https:，所以不能用 blob: URL；
 * 这里用 FileReader 读成 data URL 再交给 Image 解码，最后 Canvas 压缩。
 */

export const AVATAR_INPUT_MAX_BYTES = 5 * 1024 * 1024
export const AVATAR_DATA_URL_MAX = 200_000
const AVATAR_SIZE = 256

const ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.readAsDataURL(file)
  })
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图片解码失败'))
    img.src = src
  })
}

/** 居中裁切为正方形并缩放到 256，输出 JPEG data URL */
export async function fileToAvatarDataUrl(file: File): Promise<string> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error('只支持 PNG / JPEG / WebP / GIF 图片')
  }
  if (file.size > AVATAR_INPUT_MAX_BYTES) {
    throw new Error('图片不能超过 5MB')
  }
  const source = await readAsDataUrl(file)
  const img = await loadImage(source)
  const side = Math.min(img.naturalWidth, img.naturalHeight)
  if (!side) throw new Error('图片尺寸无效')
  const sx = Math.floor((img.naturalWidth - side) / 2)
  const sy = Math.floor((img.naturalHeight - side) / 2)

  const canvas = document.createElement('canvas')
  canvas.width = AVATAR_SIZE
  canvas.height = AVATAR_SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('当前环境不支持图片处理')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE)
  ctx.drawImage(img, sx, sy, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE)

  for (const quality of [0.86, 0.72, 0.6]) {
    const dataUrl = canvas.toDataURL('image/jpeg', quality)
    if (dataUrl.length <= AVATAR_DATA_URL_MAX) return dataUrl
  }
  throw new Error('头像压缩后仍然过大，请换一张更小的图片')
}

/** 无头像时的首字：中文取前 2 字，英文取前 2 个字符 */
export function initialsOf(name: string): string {
  const text = name.trim()
  if (!text) return 'W'
  return text.slice(0, /^[A-Za-z0-9]/.test(text) ? 2 : 1)
}
