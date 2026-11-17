import { nativeImage } from 'electron'
import { Jimp } from 'jimp'
import { existsSync, mkdirSync } from 'fs'
import { dirname, join } from 'path'
import type { WatermarkPreset } from '../../shared/types/watermark'
import { normalizeWatermarkItems } from '../../shared/watermark-preset'
import { getAppDataDir } from './paths'
import { stripDataUrl } from './watermark-source'
import type { WatermarkSourceItem } from './watermark-source'

/**
 * Jimp 实例类型。
 * 不能直接 import `JimpInstance`：pnpm 下它会解析到另一份 @jimp/types，
 * 与 `Jimp.read()` 返回的实例不是同一个类型，composite/write 会报不兼容。
 */
type JimpImage = Awaited<ReturnType<typeof Jimp.read>>

/** 平铺时行/列的步数硬上限，防止参数异常时死循环 */
const MAX_TILE_STEPS = 100_000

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

/** 已完成缩放/旋转/透明度处理的水印贴图，可在多张目标图之间复用 */
export interface PreparedSource {
  image: JimpImage
  /** 处理后宽度 */
  sw: number
  /** 处理后高度 */
  sh: number
  /** 平铺时的横向步长 = sw + tileGapX */
  stepX: number
  /** 平铺时的纵向步长 = sh + tileGapY */
  stepY: number
}

export interface WatermarkDrawOptions {
  /** 显式指定绘制源；不传则用 preset 里的 items/content */
  sources?: WatermarkSourceItem[]
  /** 已准备好的源；批量处理时复用，composite 不改源图，可安全共享 */
  prepared?: PreparedSource[]
}

/**
 * 目录递归扫描同款思路：把水印源统一解码成可复用的贴图对象。
 *
 * 单张失败（空内容 / 脏 base64 / 尺寸异常）只跳过该项，不影响其他项。
 */
export async function prepareWatermarkSources(
  preset: WatermarkPreset,
  sources: WatermarkSourceItem[]
): Promise<PreparedSource[]> {
  const gapX = Math.max(0, preset.tileGapX ?? 0)
  const gapY = Math.max(0, preset.tileGapY ?? 0)
  const prepared: PreparedSource[] = []

  for (const source of sources) {
    const raw = stripDataUrl(source.data)
    if (!raw) continue

    let watermarkImg: JimpImage
    try {
      watermarkImg = await Jimp.read(Buffer.from(raw, 'base64'))
    } catch {
      continue
    }

    const ww = watermarkImg.bitmap.width
    if (!(ww > 0)) continue

    // 缩放：图片默认 20%，文字默认 100%（文字已由 Canvas 按 scale 渲染过，保持既有双重缩放行为）
    const scale = preset.scale || (source.type === 'image' ? 20 : 100)
    const targetW = Math.max(1, Math.floor((ww * scale) / 100))
    if (targetW !== ww) watermarkImg.resize({ w: targetW })

    if (preset.rotation !== 0) {
      watermarkImg.rotate({ deg: preset.rotation })
    }

    watermarkImg.opacity(Math.max(0.05, preset.opacity / 100))

    // 旋转会扩张画布，尺寸必须在旋转之后重新读
    const sw = watermarkImg.bitmap.width
    const sh = watermarkImg.bitmap.height
    if (!(sw > 0) || !(sh > 0)) continue

    prepared.push({ image: watermarkImg, sw, sh, stepX: sw + gapX, stepY: sh + gapY })
  }

  return prepared
}

/**
 * 平铺：逐行推进，第 1 行铺满第 1 组，第 2 行铺满第 2 组，依次循环。
 * 行高和行内步长都取当前这一行的水印尺寸，跨行不做列对齐。
 *
 * 导出给视频水印复用：在一张全帧透明画布上跑同样的逻辑，
 * 图片与视频的水印排布才能完全一致。
 */
export function drawTiled(
  img: JimpImage,
  width: number,
  height: number,
  prepared: PreparedSource[]
): void {
  let y = 0
  let row = 0
  let guard = 0

  while (y < height && guard++ < MAX_TILE_STEPS) {
    const current = prepared[row % prepared.length]
    const stepX = Math.max(1, current.stepX)
    const stepY = Math.max(1, current.stepY)

    for (let x = 0, col = 0; x < width && col < MAX_TILE_STEPS; x += stepX, col++) {
      img.composite(current.image, x, y)
    }

    y += stepY
    row++
  }
}

/** 非平铺：九宫格定位，只用第一组（同样导出给视频水印复用） */
export function drawSingle(
  img: JimpImage,
  width: number,
  height: number,
  position: WatermarkPreset['position'],
  prepared: PreparedSource
): void {
  const pad = 20
  let px = 0
  let py = 0
  switch (position) {
    case 'top-left':
      px = pad
      py = pad
      break
    case 'top-right':
      px = width - prepared.sw - pad
      py = pad
      break
    case 'bottom-left':
      px = pad
      py = height - prepared.sh - pad
      break
    case 'bottom-right':
      px = width - prepared.sw - pad
      py = height - prepared.sh - pad
      break
    default:
      px = (width - prepared.sw) / 2
      py = (height - prepared.sh) / 2
      break
  }
  img.composite(prepared.image, Math.max(0, px), Math.max(0, py))
}

/**
 * 把 preset 绘制到图片上并落盘。
 *
 * - 不传 outPath：原地覆写 imagePath（DOCX/PPT 水印工具的原有语义，行为不变）
 * - 传 outPath：结果写到 outPath，源文件不动
 * - 多组内容只在 position === 'tile' 时生效，其它位置只用第 1 组
 */
export async function applyWatermarkToImage(
  imagePath: string,
  preset: WatermarkPreset,
  outPath?: string,
  options?: WatermarkDrawOptions
): Promise<void> {
  const img = await Jimp.read(imagePath)
  const w = img.bitmap.width
  const h = img.bitmap.height

  // 显式传入 prepared（哪怕是空数组）就按它来，不再回头重算，
  // 避免批量流程里「贴图解析失败」被悄悄换成另一种绘制源
  let prepared: PreparedSource[]
  if (options?.prepared) {
    prepared = options.prepared
  } else {
    const sources =
      options?.sources ??
      normalizeWatermarkItems(preset).map((item) => ({ type: item.type, data: item.content }))
    prepared = await prepareWatermarkSources(preset, sources)
  }

  try {
    if (prepared.length === 0) {
      // 没有可绘制的水印，且不是导出模式时直接返回，原图保持不动
      if (!outPath) return
    } else if (preset.position === 'tile') {
      drawTiled(img, w, h, prepared)
    } else {
      drawSingle(img, w, h, preset.position, prepared[0])
    }
  } catch {
    /* 绘制失败时仍然落盘（导出模式下至少保证副本存在） */
  }

  const target = outPath ?? imagePath
  if (outPath) {
    const dir = dirname(outPath)
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  }
  await img.write(target as unknown as `${string}.${string}`)
}
