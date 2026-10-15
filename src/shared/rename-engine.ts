/**
 * 改名引擎（纯函数，无副作用）。
 *
 * 渲染进程用它做实时预览，主进程不做任何字符串运算，
 * 只接收渲染层算好的新文件名。
 */

import type { ScannedFile } from './types/scan'

/** 改名规则类型 */
export type RenameRuleKind = 'affix' | 'template' | 'replace'

/** ① 前/后缀追加 */
export interface AffixRule {
  kind: 'affix'
  prefix: string
  suffix: string
}

/** ② 变量模板重排 */
export interface TemplateRule {
  kind: 'template'
  /** 例如 '{dirname}_{index:000}_{name}' */
  template: string
  /** true（默认）：渲染结果作为文件名主体，自动补回原扩展名 */
  keepExt: boolean
}

/** ③ 查找替换（纯字符串，非正则） */
export interface ReplaceRule {
  kind: 'replace'
  find: string
  replace: string
  /** 是否区分大小写 */
  caseSensitive: boolean
  /** 是否也作用于扩展名 */
  includeExt: boolean
  /** true = 全部替换；false = 仅第一处 */
  replaceAll: boolean
}

export type RenameRule = AffixRule | TemplateRule | ReplaceRule

/** 变量上下文 */
export interface RenameVarContext {
  name: string
  ext: string
  /** 全局序号，从 indexStart 起 */
  index: number
  /** 目录内序号，从 dirIndexStart 起 */
  dirIndex: number
  dirname: string
  dirPath: string
  size: number
  width: number | null
  height: number | null
  createdAt: number
  modifiedAt: number
  /** {date} / {time} 的取值时刻 */
  now: number
}

/** 序号起始配置 */
export interface SequenceOptions {
  indexStart: number
  dirIndexStart: number
}

/** 默认规则 */
export function defaultAffixRule(): AffixRule {
  return { kind: 'affix', prefix: '', suffix: '' }
}

export function defaultTemplateRule(): TemplateRule {
  return { kind: 'template', template: '{name}_{index:000}', keepExt: true }
}

export function defaultReplaceRule(): ReplaceRule {
  return {
    kind: 'replace',
    find: '',
    replace: '',
    caseSensitive: true,
    includeExt: false,
    replaceAll: true
  }
}

/** 变量占位符：{key} 或 {key:format} */
const TOKEN_RE = /\{([A-Za-z]+)(?::([^{}]*))?\}/g

/** 渲染模板 */
export function renderTemplate(tpl: string, ctx: RenameVarContext): string {
  return tpl.replace(TOKEN_RE, (raw, keyRaw: string, fmtRaw?: string) => {
    const key = keyRaw.toLowerCase()
    const fmt = (fmtRaw ?? '').trim()
    switch (key) {
      case 'name':
        return ctx.name
      case 'ext':
        return ctx.ext
      case 'index':
        return padNum(ctx.index, fmt)
      case 'dirindex':
        return padNum(ctx.dirIndex, fmt)
      case 'dirname':
        return ctx.dirname
      case 'dirpath':
        return ctx.dirPath
      case 'date':
        return formatDate(new Date(ctx.now), fmt || 'YYYY-MM-DD')
      case 'time':
        return formatDate(new Date(ctx.now), fmt || 'HH-mm-ss')
      case 'created':
        return ctx.createdAt > 0
          ? formatDate(new Date(ctx.createdAt), fmt || 'YYYY-MM-DD')
          : ''
      case 'modified':
        return ctx.modifiedAt > 0
          ? formatDate(new Date(ctx.modifiedAt), fmt || 'YYYY-MM-DD')
          : ''
      case 'size':
        return formatSize(ctx.size, fmt)
      case 'width':
        return ctx.width == null ? '' : String(ctx.width)
      case 'height':
        return ctx.height == null ? '' : String(ctx.height)
      default:
        return raw
    }
  })
}

/** 数字补零：{index:001} → 001 */
function padNum(n: number, fmt: string): string {
  return /^\d+$/.test(fmt) && fmt.length > 1 ? String(n).padStart(fmt.length, '0') : String(n)
}

const pad2 = (n: number): string => String(n).padStart(2, '0')

/** 日期格式 token，顺序敏感（长的在前） */
const DATE_TOKENS: [string, (d: Date) => string][] = [
  ['YYYY', (d) => String(d.getFullYear())],
  ['SSS', (d) => String(d.getMilliseconds()).padStart(3, '0')],
  ['YY', (d) => String(d.getFullYear()).slice(-2)],
  ['MM', (d) => pad2(d.getMonth() + 1)],
  ['DD', (d) => pad2(d.getDate())],
  ['HH', (d) => pad2(d.getHours())],
  ['mm', (d) => pad2(d.getMinutes())],
  ['ss', (d) => pad2(d.getSeconds())]
]

/** 按格式串格式化日期，支持 YYYY YY MM DD HH mm ss SSS */
export function formatDate(d: Date, fmt: string): string {
  let out = ''
  let i = 0
  while (i < fmt.length) {
    let matched = false
    for (const [tok, fn] of DATE_TOKENS) {
      if (fmt.startsWith(tok, i)) {
        out += fn(d)
        i += tok.length
        matched = true
        break
      }
    }
    if (!matched) {
      out += fmt[i]
      i++
    }
  }
  return out
}

function trimZeros(n: number): string {
  return String(Math.round(n * 100) / 100)
}

/** 文件大小格式化：{size} 自动，{size:KB} / {size:MB} / {size:GB} */
export function formatSize(bytes: number, fmt: string): string {
  const u = fmt.toUpperCase()
  if (u === 'B') return String(bytes)
  if (u === 'KB') return trimZeros(bytes / 1024)
  if (u === 'MB') return trimZeros(bytes / 1048576)
  if (u === 'GB') return trimZeros(bytes / 1073741824)
  if (bytes < 1024) return `${bytes}B`
  if (bytes < 1048576) return trimZeros(bytes / 1024) + 'KB'
  if (bytes < 1073741824) return trimZeros(bytes / 1048576) + 'MB'
  return trimZeros(bytes / 1073741824) + 'GB'
}

/** 纯字符串替换（非正则，支持忽略大小写） */
export function replaceStr(
  src: string,
  find: string,
  rep: string,
  all: boolean,
  caseSensitive: boolean
): string {
  if (!find) return src
  if (caseSensitive) {
    if (!all) {
      const i = src.indexOf(find)
      return i < 0 ? src : src.slice(0, i) + rep + src.slice(i + find.length)
    }
    return src.split(find).join(rep)
  }
  const ls = src.toLowerCase()
  const lf = find.toLowerCase()
  let out = ''
  let i = 0
  for (;;) {
    const idx = ls.indexOf(lf, i)
    if (idx < 0) {
      out += src.slice(i)
      break
    }
    out += src.slice(i, idx) + rep
    i = idx + lf.length
    if (!all) {
      out += src.slice(i)
      break
    }
  }
  return out
}

/** Windows 保留设备名 */
const WIN_RESERVED = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i

/** 文件名消毒：非法字符、尾点尾空格、保留名、超长截断 */
export function sanitizeFileName(name: string, fallback = 'unnamed'): string {
  let s = name.replace(/[\\/:*?"<>|\r\n\t]/g, '_').trim()
  s = s.replace(/\.+$/, '')
  s = s.replace(/\s+$/, '')
  if (!s) s = fallback
  if (WIN_RESERVED.test(s)) s = '_' + s
  if (s.length > 180) s = s.slice(0, 180)
  return s
}

/** 模板里用到了哪些变量（渲染层据此决定是否探测图片宽高） */
export function usedVars(tpl: string): Set<string> {
  const s = new Set<string>()
  for (const m of tpl.matchAll(TOKEN_RE)) {
    s.add(m[1].toLowerCase())
  }
  return s
}

/** 规则是否用到图片宽高（决定是否开启 probeImageSize） */
export function ruleNeedsImageSize(rule: RenameRule): boolean {
  if (rule.kind !== 'template') return false
  const vars = usedVars(rule.template)
  return vars.has('width') || vars.has('height')
}

/** 计算单个文件的新文件名（含扩展名） */
export function computeNewName(
  file: ScannedFile,
  rule: RenameRule,
  ctx: RenameVarContext
): string {
  const dot = file.ext ? '.' + file.ext : ''
  switch (rule.kind) {
    case 'affix':
      return (
        sanitizeFileName(rule.prefix + file.baseName + rule.suffix, file.baseName) + dot
      )
    case 'template': {
      const rendered = renderTemplate(rule.template, ctx)
      return rule.keepExt
        ? sanitizeFileName(rendered, file.baseName) + dot
        : sanitizeFileName(rendered, file.baseName)
    }
    case 'replace': {
      const target = rule.includeExt ? file.name : file.baseName
      const out = replaceStr(
        target,
        rule.find,
        rule.replace,
        rule.replaceAll,
        rule.caseSensitive
      )
      return rule.includeExt
        ? sanitizeFileName(out, file.baseName)
        : sanitizeFileName(out, file.baseName) + dot
    }
  }
}

/**
 * 按文件列表顺序构建变量上下文，并计算全部新文件名。
 * index 为全局序号，dirIndex 为同一目录内的序号，均按传入顺序递增。
 */
export function computeRenamePlan(
  files: ScannedFile[],
  rule: RenameRule,
  seq: SequenceOptions,
  now = Date.now()
): { file: ScannedFile; newName: string }[] {
  const dirCounters = new Map<string, number>()
  return files.map((file, i) => {
    const dirKey = file.dirRelPath
    const dirIndex = dirCounters.get(dirKey) ?? seq.dirIndexStart
    dirCounters.set(dirKey, dirIndex + 1)
    const ctx: RenameVarContext = {
      name: file.baseName,
      ext: file.ext,
      index: seq.indexStart + i,
      dirIndex,
      dirname: file.dirName,
      dirPath: file.dirPath,
      size: file.size,
      width: file.width ?? null,
      height: file.height ?? null,
      createdAt: file.createdAt,
      modifiedAt: file.modifiedAt,
      now
    }
    return { file, newName: computeNewName(file, rule, ctx) }
  })
}
