import { open } from 'fs/promises'

/** 图片尺寸 */
export interface ImageSize {
  width: number
  height: number
}

/**
 * 读取图片尺寸：只解析文件头，不解码整图。
 * 避免用 jimp 全量解码导致几千张图时卡死。
 */
export async function readImageSize(filePath: string): Promise<ImageSize | null> {
  let fh: Awaited<ReturnType<typeof open>> | null = null
  try {
    fh = await open(filePath, 'r')
    const buf = Buffer.alloc(65536)
    const { bytesRead } = await fh.read(buf, 0, 65536, 0)
    const head = buf.subarray(0, bytesRead)
    const hit = parseImageSize(head)
    if (hit) return hit
    // JPEG 的 SOF 可能被超大 EXIF/ICC 推后，再读一段
    if (head.length >= 2 && head[0] === 0xff && head[1] === 0xd8) {
      const buf2 = Buffer.alloc(196608)
      const { bytesRead: n2 } = await fh.read(buf2, 0, 196608, 0)
      return parseImageSize(buf2.subarray(0, n2))
    }
    return null
  } catch {
    return null
  } finally {
    try {
      await fh?.close()
    } catch {
      /* ignore */
    }
  }
}

/** 从缓冲区头部解析图片尺寸 */
export function parseImageSize(b: Buffer): ImageSize | null {
  if (b.length < 32) return null

  // PNG: 89 50 4E 47 0D 0A 1A 0A，IHDR 宽@16 高@20（大端 u32）
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
  }

  // GIF87a / GIF89a: 宽@6 高@8（小端 u16）
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) {
    return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) }
  }

  // BMP: 'BM'，宽@18 高@22（小端 i32，高可为负表示自上而下）
  if (b[0] === 0x42 && b[1] === 0x4d) {
    return { width: b.readInt32LE(18), height: Math.abs(b.readInt32LE(22)) }
  }

  // WEBP: 'RIFF'....'WEBP'
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const fourcc = b.toString('ascii', 12, 16)
    if (fourcc === 'VP8 ') {
      return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff }
    }
    if (fourcc === 'VP8L') {
      const bits = b.readUInt32LE(21)
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
    }
    if (fourcc === 'VP8X') {
      return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 }
    }
    return null
  }

  // TIFF: 'II*\0'（小端）或 'MM\0*'（大端）
  if (
    (b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2a) ||
    (b[0] === 0x4d && b[1] === 0x4d && b[2] === 0x00 && b[3] === 0x2a)
  ) {
    return parseTiff(b)
  }

  // JPEG
  return parseJpeg(b)
}

/** JPEG：扫描 marker 段找 SOFn */
function parseJpeg(b: Buffer): ImageSize | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null
  let p = 2
  while (p + 9 < b.length) {
    if (b[p] !== 0xff) {
      p++
      continue
    }
    const m = b[p + 1]
    // 无长度字段的 marker
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
      p += 2
      continue
    }
    const len = b.readUInt16BE(p + 2)
    // SOF0~SOF15，排除 DHT(C4) / JPG(C8) / DAC(CC)
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { height: b.readUInt16BE(p + 5), width: b.readUInt16BE(p + 7) }
    }
    p += 2 + len
  }
  return null
}

/** TIFF：解析 IFD0 的 ImageWidth(0x0100) / ImageLength(0x0101) */
function parseTiff(b: Buffer): ImageSize | null {
  const le = b[0] === 0x49
  const readU16 = (o: number): number => (le ? b.readUInt16LE(o) : b.readUInt16BE(o))
  const readU32 = (o: number): number => (le ? b.readUInt32LE(o) : b.readUInt32BE(o))
  const ifd = readU32(4)
  if (ifd + 2 > b.length) return null
  const count = readU16(ifd)
  let width: number | null = null
  let height: number | null = null
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12
    if (entry + 12 > b.length) break
    const tag = readU16(entry)
    const type = readU16(entry + 2)
    if (tag === 0x0100) width = type === 3 ? readU16(entry + 8) : readU32(entry + 8)
    if (tag === 0x0101) height = type === 3 ? readU16(entry + 8) : readU32(entry + 8)
    if (width != null && height != null) break
  }
  if (width == null || height == null) return null
  return { width, height }
}
