/**
 * 极简 tar / tgz 解包
 *
 * 只做一件事：把 npm registry 下载的 .tgz（gzip + tar）解到指定目录。
 * 之所以自己写而不用 tar 包：工具要能在没装任何依赖的运行环境里工作，
 * 而 npm 的 tarball 格式很稳定，几百字节的 header + 512 对齐的数据块，解析成本极低。
 *
 * 支持的特性（npm tarball 实际会用到的）：
 *   - ustar 格式：name(100) + prefix(155) 拼接的长路径
 *   - GNU 长名（typeflag 'L'）与 PAX 扩展头（typeflag 'x' / 'g'，取 path 字段）
 *   - 普通文件（'0' / '\0'）、目录（'5'）
 *   - size 字段的 octal 与 base-256（超大文件）两种编码
 *
 * 安全：拒绝绝对路径、盘符路径与含 `..` 的路径，防止 tarball 逃出目标目录。
 */

import { gunzipSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, normalize, sep } from 'node:path'

export interface TarEntry {
  /** 条目路径（tar 内记录的原始路径，不 strip） */
  name: string
  type: 'file' | 'dir' | 'other'
  /** 文件内容（仅 type === 'file'） */
  data: Buffer | null
}

const BLOCK = 512

/** 读以 NUL 结尾的 C 字符串 */
function readCStr(buf: Buffer, start: number, length: number): string {
  const slice = buf.subarray(start, start + length)
  const end = slice.indexOf(0)
  const usable = end === -1 ? slice : slice.subarray(0, end)
  return usable.toString('utf-8')
}

/** 解析 octal 字符串；空串视为 0。首字节 0x80/0xff 时按 base-256 处理 */
function readNumeric(buf: Buffer, start: number, length: number): number {
  const field = buf.subarray(start, start + length)
  const first = field[0]
  if (first === 0x80 || first === 0xff) {
    // base-256：首字节是标志位，其余是大端整数
    let value = first === 0xff ? -1 : 0
    const negative = first === 0xff
    for (let i = 1; i < field.length; i += 1) {
      value = value * 256 + (negative ? 255 - field[i] : field[i])
    }
    return Math.max(0, value)
  }
  const text = field.toString('utf-8').replace(/[^0-7]/g, '').trim()
  if (text === '') return 0
  return parseInt(text, 8) || 0
}

/** 解析 PAX 扩展头内容（"30 path=xxx\n" 格式） */
function parsePax(data: Buffer): Record<string, string> {
  const out: Record<string, string> = {}
  let rest = data.toString('utf-8')
  while (rest.length > 0) {
    const match = /^(\d+)\s/.exec(rest)
    if (!match) break
    const declared = Number(match[1])
    const spaceIndex = match[0].length
    if (declared <= spaceIndex || declared > rest.length) break
    const record = rest.slice(spaceIndex, declared - 1) // 末尾一个 \n
    const eq = record.indexOf('=')
    if (eq > 0) out[record.slice(0, eq)] = record.slice(eq + 1)
    rest = rest.slice(declared)
  }
  return out
}

/** 解析 tar 缓冲区 */
export function parseTar(buf: Buffer): TarEntry[] {
  const entries: TarEntry[] = []
  let offset = 0
  let pendingName: string | null = null

  while (offset + BLOCK <= buf.length) {
    const header = buf.subarray(offset, offset + BLOCK)
    // 全零块：tar 结束（通常连续两个）
    if (header.every((b) => b === 0)) break

    let name = readCStr(header, 0, 100)
    const size = readNumeric(header, 124, 12)
    const typeflag = String.fromCharCode(header[156]) || '0'
    const prefix = readCStr(header, 345, 155)

    if (prefix !== '' && (typeflag === '0' || typeflag === '\0' || typeflag === '5')) {
      name = `${prefix}/${name}`
    }

    const dataStart = offset + BLOCK
    const dataEnd = dataStart + size
    const raw = buf.subarray(dataStart, Math.min(dataEnd, buf.length))

    if (typeflag === 'L') {
      // GNU 长文件名：内容就是下一个条目的名字
      pendingName = raw.toString('utf-8').replace(/\0+$/, '')
    } else if (typeflag === 'x' || typeflag === 'g') {
      // PAX 扩展头：取 path 覆盖下一个条目的名字
      const pax = parsePax(raw)
      if (pax.path) pendingName = pax.path
    } else if (typeflag === '5') {
      entries.push({ name: pendingName ?? name, type: 'dir', data: null })
      pendingName = null
    } else if (typeflag === '0' || typeflag === '\0') {
      entries.push({ name: pendingName ?? name, type: 'file', data: Buffer.from(raw) })
      pendingName = null
    } else {
      // 符号链接、硬链接等 npm tarball 用不到，直接跳过
      pendingName = null
    }

    // 数据块按 512 对齐
    offset = dataStart + Math.ceil(size / BLOCK) * BLOCK
  }

  return entries
}

/** 路径是否安全（相对、不含 .. 段、不是盘符/UNC 绝对路径） */
export function isSafeRelativePath(name: string): boolean {
  if (name === '' || name.includes('\0')) return false
  const normalized = name.replace(/\\/g, '/')
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) return false
  const segments = normalized.split('/')
  return !segments.some((seg) => seg === '..')
}

/** 去掉路径前 N 段（npm tarball 统一带一层 package/ 前缀） */
export function stripPrefix(name: string, strip: number): string {
  const segments = name.replace(/\\/g, '/').split('/').filter((s) => s !== '' && s !== '.')
  return segments.slice(strip).join('/')
}

/**
 * 解 .tgz 到目标目录。
 * @param tgz gzip 后的 tar 数据
 * @param destDir 目标目录（会自动创建）
 * @param strip 去掉的路径段数，npm tarball 传 1
 * @returns 写入的文件数
 */
export function extractTgz(tgz: Buffer, destDir: string, strip = 1): number {
  const tar = gunzipSync(tgz)
  const entries = parseTar(tar)
  let written = 0

  for (const entry of entries) {
    const relative = stripPrefix(entry.name, strip)
    if (relative === '') continue // 被 strip 干净的顶层目录
    if (!isSafeRelativePath(relative)) continue

    const target = join(destDir, ...relative.split('/'))
    // 双重确认没有越界（normalize 后仍应在 destDir 内）
    const resolved = normalize(target)
    const root = normalize(destDir)
    if (!resolved.startsWith(root + sep) && resolved !== root) continue

    if (entry.type === 'dir') {
      mkdirSync(resolved, { recursive: true })
      continue
    }
    if (entry.type !== 'file' || !entry.data) continue
    mkdirSync(dirname(resolved), { recursive: true })
    writeFileSync(resolved, entry.data)
    written += 1
  }

  return written
}

/** 是否是绝对路径（外部判断是否可用时复用） */
export { isAbsolute }
