import { nativeImage } from 'electron'
import { Jimp } from 'jimp'
import { existsSync, mkdirSync } from 'fs'
import { dirname, join } from 'path'
import type { WatermarkPreset } from '../../shared/types/watermark'
import { getAppDataDir } from './paths'

export function genId(): string {
  return Date.now().toString(36) + Math.random().toString(36).substring(2, 8)
}

/** 水印临时目录：`<数据根目录>/watermark-temp/` */
export function ensureTempDir(): string {
  const dir = join(getAppDataDir(), 'watermark-temp')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

/**
 * 缩略图 base64。
 * 优先用 Electron 的 nativeImage（Chromium Skia 解码，比 Jimp 快一个数量级），
 * 失败时回退到 Jimp（tiff 等 Chromium 不支持的格式）。
 */
export async function generateThumbnail(imagePath: string, maxSize = 200): Promise<string> {
  try {
    const ni = nativeImage.createFromPath(imagePath)
    if (!ni.isEmpty()) {
      const size = ni.getSize()
      const longest = Math.max(size.width || 1, size.height || 1)
      if (longest > maxSize) {
        const scale = maxSize / longest
        const resized = ni.resize({
          width: Math.max(1, Math.round((size.width || 1) * scale)),
          height: Math.max(1, Math.round((size.height || 1) * scale)),
          quality: 'good'
        })
        return resized.toDataURL()
      }
      return ni.toDataURL()
    }
  } catch {
    /* 回退到 Jimp */
  }

  try {
    const img = await Jimp.read(imagePath)
    const w = img.bitmap.width
    const h = img.bitmap.height
    if (w > h) {
      img.resize({ w: maxSize })
    } else {
      img.resize({ h: maxSize })
    }
    const buffer = await img.getBuffer('image/png')
    return `data:image/png;base64,${buffer.toString('base64')}`
  } catch {
    return ''
  }
}

/**
 * 把 preset 绘制到图片上并落盘。
 *
 * - 不传 outPath：原地覆写 imagePath（DOCX/PPT 水印工具的原有语义，行为不变）
 * - 传 outPath：结果写到 outPath，源文件不动
 */
export async function applyWatermarkToImage(
  imagePath: string,
  preset: WatermarkPreset,
  outPath?: string
): Promise<void> {
  const img = await Jimp.read(imagePath)
  const w = img.bitmap.width
  const h = img.bitmap.height

  // 文字水印和图片水印统一使用图片方式处理
  // 文字水印的内容已被渲染进程预渲染为 base64 PNG
  if (!preset.content && !outPath) return

  try {
    const base64Data = preset.content.replace(/^data:image\/\w+;base64,/, '')
    const watermarkImg = await Jimp.read(Buffer.from(base64Data, 'base64'))
    const ww = watermarkImg.bitmap.width

    // 缩放（对文字和图片水印都有效）
    const scale = preset.scale || (preset.type === 'image' ? 20 : 100)
    const targetW = Math.floor((ww * scale) / 100)
    watermarkImg.resize({ w: targetW })

    if (preset.rotation !== 0) {
      watermarkImg.rotate({ deg: preset.rotation })
    }

    watermarkImg.opacity(Math.max(0.05, preset.opacity / 100))

    if (preset.position === 'tile') {
      // 平铺模式：使用 tileGapX/tileGapY
      const gapX = preset.tileGapX ?? 0
      const gapY = preset.tileGapY ?? 0
      const sw = watermarkImg.bitmap.width
      const sh = watermarkImg.bitmap.height
      const stepX = sw + gapX
      const stepY = sh + gapY
      for (let y = 0; y < h; y += stepY) {
        for (let x = 0; x < w; x += stepX) {
          img.composite(watermarkImg, x, y)
        }
      }
    } else {
      const pad = 20
      let px = 0
      let py = 0
      const sw = watermarkImg.bitmap.width
      const sh = watermarkImg.bitmap.height
      switch (preset.position) {
        case 'top-left':
          px = pad
          py = pad
          break
        case 'top-right':
          px = w - sw - pad
          py = pad
          break
        case 'bottom-left':
          px = pad
          py = h - sh - pad
          break
        case 'bottom-right':
          px = w - sw - pad
          py = h - sh - pad
          break
        default:
          px = (w - sw) / 2
          py = (h - sh) / 2
          break
      }
      img.composite(watermarkImg, Math.max(0, px), Math.max(0, py))
    }
  } catch {
    /* ignore watermark error */
  }

  const target = outPath ?? imagePath
  if (outPath) {
    const dir = dirname(outPath)
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  }
  await img.write(target as unknown as `${string}.${string}`)
}
