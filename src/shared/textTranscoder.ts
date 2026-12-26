/** 字符转码核心：文本、Base64、Unicode 转义、严格 ISO-8859-1 十六进制任意互转。 */

export type TextFormat = 'text' | 'base64' | 'unicode' | 'latin1'

export const TEXT_FORMAT_LABELS: Record<TextFormat, string> = {
  text: '文本（UTF-8）',
  base64: 'Base64',
  unicode: 'Unicode 转义',
  latin1: 'ISO-8859-1（Hex）'
}

export class TextTranscodeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TextTranscodeError'
  }
}

function binaryFromBytes(bytes: Uint8Array): string {
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  }
  return binary
}

export function encodeBase64Text(text: string): string {
  return btoa(binaryFromBytes(new TextEncoder().encode(text)))
}

export function decodeBase64Text(input: string, fatalUtf8 = true): string {
  const compact = input.replace(/\s+/g, '')
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(compact) || compact.length % 4 === 1) {
    throw new TextTranscodeError('不是有效的标准 Base64 字符串')
  }
  const withoutPadding = compact.replace(/=+$/, '')
  if (withoutPadding.length % 4 === 1) {
    throw new TextTranscodeError('Base64 长度无效，无法补齐')
  }
  const padded = withoutPadding + '='.repeat((4 - (withoutPadding.length % 4)) % 4)
  let binary: string
  try {
    binary = atob(padded)
  } catch {
    throw new TextTranscodeError('Base64 解码失败，请检查字符或补齐')
  }
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
  try {
    return new TextDecoder('utf-8', { fatal: fatalUtf8 }).decode(bytes)
  } catch {
    throw new TextTranscodeError('Base64 解出的字节不是有效的 UTF-8 文本，不能作为文字转换')
  }
}

function hex4(code: number): string {
  return code.toString(16).padStart(4, '0')
}

/** 保留可打印 ASCII；反斜杠、控制字符、非 ASCII 及代理项用 \\uXXXX 表示。 */
export function encodeUnicodeEscapes(text: string): string {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code === 0x5c) out += '\\\\'
    else if (code >= 0x20 && code <= 0x7e) out += text[i]
    else out += `\\u${hex4(code)}`
  }
  return out
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff
}
function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff
}

export function decodeUnicodeEscapes(input: string): string {
  let out = ''
  for (let i = 0; i < input.length;) {
    const ch = input[i]
    if (ch === '\\') {
      if (input[i + 1] === '\\') {
        out += '\\'
        i += 2
        continue
      }
      if (input[i + 1] !== 'u') {
        throw new TextTranscodeError(`位置 ${i + 1} 的转义无效：只支持 \\\\、\\uXXXX 或 \\u{...}`)
      }
      if (input[i + 2] === '{') {
        const close = input.indexOf('}', i + 3)
        const hex = close > i + 3 ? input.slice(i + 3, close) : ''
        if (!/^[0-9a-fA-F]{1,6}$/.test(hex)) {
          throw new TextTranscodeError(`位置 ${i + 1} 的 \\u{...} 转义格式无效`)
        }
        const cp = Number.parseInt(hex, 16)
        if (cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
          throw new TextTranscodeError(`位置 ${i + 1} 的 Unicode 码点超出有效范围`)
        }
        out += String.fromCodePoint(cp)
        i = close + 1
        continue
      }
      const hex = input.slice(i + 2, i + 6)
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
        throw new TextTranscodeError(`位置 ${i + 1} 的 \\uXXXX 转义不足四位十六进制`)
      }
      let code = Number.parseInt(hex, 16)
      i += 6
      if (isHighSurrogate(code)) {
        const nextHex = input.slice(i + 2, i + 6)
        if (input[i] !== '\\' || input[i + 1] !== 'u' || !/^[0-9a-fA-F]{4}$/.test(nextHex)) {
          throw new TextTranscodeError('Unicode 转义包含没有配对的代理项')
        }
        const low = Number.parseInt(nextHex, 16)
        if (!isLowSurrogate(low)) {
          throw new TextTranscodeError('Unicode 转义包含没有配对的代理项')
        }
        code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00)
        i += 6
      } else if (isLowSurrogate(code)) {
        throw new TextTranscodeError('Unicode 转义包含孤立的低位代理项')
      }
      out += String.fromCodePoint(code)
      continue
    }
    if (isLowSurrogate(input.charCodeAt(i))) {
      throw new TextTranscodeError(`位置 ${i + 1} 包含孤立的代理字符`)
    }
    out += ch
    i++
  }
  return out
}

/** 严格 ISO-8859-1（不是 Windows-1252）：一个 Unicode 码点只能映射到一个字节。 */
export function encodeLatin1Hex(text: string): string {
  const bytes: string[] = []
  let offset = 0
  for (const char of text) {
    const cp = char.codePointAt(0)!
    if (cp > 0xff) {
      throw new TextTranscodeError(
        `字符「${char}」位于第 ${Array.from(text.slice(0, offset)).length + 1} 个字符，超出 ISO-8859-1 的 U+0000–U+00FF 范围`
      )
    }
    bytes.push(cp.toString(16).padStart(2, '0').toUpperCase())
    offset += char.length
  }
  return bytes.join(' ')
}

export function decodeLatin1Hex(input: string): string {
  if (!input.trim()) return ''
  const cleaned = input.replace(/0x/gi, '').replace(/[\s,]+/g, '')
  if (!cleaned || cleaned.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(cleaned)) {
    throw new TextTranscodeError('ISO-8859-1 应为偶数位的十六进制字节，例如 E4 BD A0')
  }
  let out = ''
  for (let i = 0; i < cleaned.length; i += 2) {
    out += String.fromCharCode(Number.parseInt(cleaned.slice(i, i + 2), 16))
  }
  return out
}

export function convertTextFormat(input: string, from: TextFormat, to: TextFormat): string {
  if (from === to) return input
  let text: string
  switch (from) {
    case 'text':
      text = input
      break
    case 'base64':
      text = decodeBase64Text(input)
      break
    case 'unicode':
      text = decodeUnicodeEscapes(input)
      break
    case 'latin1':
      text = decodeLatin1Hex(input)
      break
  }
  switch (to) {
    case 'text':
      return text
    case 'base64':
      return encodeBase64Text(text)
    case 'unicode':
      return encodeUnicodeEscapes(text)
    case 'latin1':
      return encodeLatin1Hex(text)
  }
}

export function detectImageMime(bytes: Uint8Array): string | null {
  if (
    bytes.length >= 8 &&
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((value, i) => bytes[i] === value)
  ) {
    return 'image/png'
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }
  if (bytes.length >= 6) {
    const head = String.fromCharCode(...bytes.slice(0, 6))
    if (head === 'GIF87a' || head === 'GIF89a') return 'image/gif'
  }
  if (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
  ) {
    return 'image/webp'
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) return 'image/bmp'
  return null
}

/** 图片 Data URL 解析：返回 MIME 与解码字节，拒绝 SVG/HTML 或头与内容不符。 */
export function parseImageDataUrl(input: string): { mime: string; bytes: Uint8Array } {
  let raw = input.trim()
  let declaredMime: string | null = null
  const dataUrl = /^data:([^;,]+);base64,([\s\S]*)$/i.exec(raw)
  if (dataUrl) {
    declaredMime = dataUrl[1].toLowerCase()
    raw = dataUrl[2]
  }
  const compact = raw.replace(/\s+/g, '')
  if (!compact || !/^[A-Za-z0-9+/]*={0,2}$/.test(compact)) {
    throw new TextTranscodeError('不是有效的图片 Base64 或 Data URL')
  }
  let binary: string
  try {
    binary = atob(
      compact.replace(/=+$/, '') + '='.repeat((4 - (compact.replace(/=+$/, '').length % 4)) % 4)
    )
  } catch {
    throw new TextTranscodeError('图片 Base64 解码失败')
  }
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
  const actual = detectImageMime(bytes)
  if (!actual) {
    throw new TextTranscodeError('只支持 PNG、JPEG、GIF、WebP、BMP 位图，不能识别该内容的图片类型')
  }
  if (declaredMime && declaredMime !== actual) {
    throw new TextTranscodeError(`Data URL 声明为 ${declaredMime}，实际内容是 ${actual}`)
  }
  return { mime: actual, bytes }
}

export function imageDataUrl(mime: string, bytes: Uint8Array): string {
  return `data:${mime};base64,${btoa(binaryFromBytes(bytes))}`
}
