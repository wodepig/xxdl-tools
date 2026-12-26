import type { ProjectAsset } from './types/project'

/**
 * 提示词中的资料库引用。
 *
 * 存储格式：{{asset:<id>}}
 * 只保存资料 ID；显示与复制时再查当前资料。解析严格只做一层：
 * 资料正文中即使出现同样的格式，也只会作为普通文字，不会递归解析。
 *
 * 划线引用/收藏需要把展开后的普通文字冻结下来。普通文字里形似引用的内容
 * 用反斜杠转义；反斜杠紧贴引用格式时按奇偶转义，其他位置的反斜杠原样保留。
 */

export type PromptAssetRef = Pick<
  ProjectAsset,
  'id' | 'label' | 'content' | 'isArchived' | 'isDeleted'
>

export type PromptAssetLookup = ReadonlyMap<string, PromptAssetRef>

export type PromptContentSegment =
  | { kind: 'text'; text: string; from: number; to: number }
  | {
      kind: 'assetRef'
      id: string
      raw: string
      token: string
      prefix: string
      from: number
      to: number
    }
  | { kind: 'literalRef'; text: string; raw: string; from: number; to: number }

export interface MentionQueryMatch {
  /** 相对传入文本的 @ 下标；在 CodeMirror 中加上窗口起点即可作为 from */
  from: number
  query: string
}

const ASSET_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/
const ASSET_TOKEN_SOURCE = String.raw`\{\{asset:([A-Za-z0-9][A-Za-z0-9_-]*)\}\}`

export function isAssetId(value: string): boolean {
  return ASSET_ID_RE.test(value)
}

export function assetRefToken(id: string): string {
  if (!isAssetId(id)) throw new Error(`非法的资料 ID：${id}`)
  return `{{asset:${id}}}`
}

function tokenRegex(): RegExp {
  return new RegExp(ASSET_TOKEN_SOURCE, 'g')
}

/**
 * 把原始正文拆成普通文字、可点击引用、转义后的字面引用。
 * from/to 始终是原始正文下标，选区提取据此把命中引用扩展为完整节点。
 */
export function parsePromptContent(text: string): PromptContentSegment[] {
  const segments: PromptContentSegment[] = []
  const pushText = (from: number, to: number): void => {
    if (to > from) segments.push({ kind: 'text', text: text.slice(from, to), from, to })
  }

  const regex = tokenRegex()
  let last = 0
  let match: RegExpExecArray | null
  while ((match = regex.exec(text))) {
    const tokenStart = match.index
    const tokenEnd = tokenStart + match[0].length
    let runStart = tokenStart
    while (runStart > last && text[runStart - 1] === '\\') runStart--
    pushText(last, runStart)

    const escapeCount = tokenStart - runStart
    const id = match[1]
    if (escapeCount % 2 === 1) {
      const raw = text.slice(runStart, tokenEnd)
      segments.push({
        kind: 'literalRef',
        // 每两个反斜杠表示一个字面反斜杠，剩下一个负责转义引用格式。
        text: '\\'.repeat((escapeCount - 1) / 2) + match[0],
        raw,
        from: runStart,
        to: tokenEnd
      })
    } else {
      const raw = text.slice(runStart, tokenEnd)
      segments.push({
        kind: 'assetRef',
        id,
        raw,
        token: match[0],
        prefix: '\\'.repeat(escapeCount / 2),
        from: runStart,
        to: tokenEnd
      })
    }
    last = tokenEnd
  }
  pushText(last, text.length)
  return segments
}

/** 当前资料能提供的原始文本；空正文沿用旧行为用名称兜底。 */
export function promptAssetOriginalText(asset: PromptAssetRef): string {
  return asset.content.length > 0 ? asset.content : asset.label
}

function resolvedSegmentText(
  segment: Extract<PromptContentSegment, { kind: 'assetRef' }>,
  lookup: PromptAssetLookup
): string {
  const asset = lookup.get(segment.id)
  return segment.prefix + (asset ? promptAssetOriginalText(asset) : segment.token)
}

export function collectPromptAssetRefIds(text: string): string[] {
  const seen = new Set<string>()
  for (const segment of parsePromptContent(text)) {
    if (segment.kind === 'assetRef') seen.add(segment.id)
  }
  return [...seen]
}

/**
 * 解析整段正文为纯文本：仅用于复制等明确需要原文的出口，不改写已存储内容。
 * 引用的资料正文原样插入且只替换一层；转义的字面引用还原为普通文字。
 */
export function resolvePromptText(text: string, lookup: PromptAssetLookup): string {
  let out = ''
  for (const segment of parsePromptContent(text)) {
    if (segment.kind === 'text') out += segment.text
    else if (segment.kind === 'literalRef') out += segment.text
    else out += resolvedSegmentText(segment, lookup)
  }
  return out
}

/**
 * 提取原始正文的一个选区。
 * 只要选区碰到引用（含转义后的字面引用）的一部分，就取完整节点；有效的
 * 引用展开为资料原始正文，失效引用保留原格式，字面引用按普通文字输出。
 */
export function resolvePromptSelection(
  text: string,
  from: number,
  to: number,
  lookup: PromptAssetLookup
): string {
  const start = Math.max(0, Math.min(text.length, Math.min(from, to)))
  const end = Math.max(0, Math.min(text.length, Math.max(from, to)))
  if (start === end) return ''

  let out = ''
  for (const segment of parsePromptContent(text)) {
    if (segment.to <= start || segment.from >= end) continue
    if (segment.kind === 'text') {
      out += segment.text.slice(
        Math.max(start, segment.from) - segment.from,
        Math.min(end, segment.to) - segment.from
      )
    } else if (segment.kind === 'literalRef') {
      out += segment.text
    } else {
      out += resolvedSegmentText(segment, lookup)
    }
  }
  return out
}

/**
 * 把普通文字保存为不会再被解析成引用的存储文本。
 * 只处理引用格式及其紧邻的反斜杠，其他 Markdown、路径、换行保持原样。
 */
export function freezePromptText(text: string): string {
  if (!text) return ''
  const regex = tokenRegex()
  let out = ''
  let last = 0
  let match: RegExpExecArray | null
  while ((match = regex.exec(text))) {
    let runStart = match.index
    while (runStart > last && text[runStart - 1] === '\\') runStart--
    out += text.slice(last, runStart)
    const escapeCount = match.index - runStart
    // 原有反斜杠各写两份，再补一个转义符让这个引用格式成为字面文字。
    out += '\\'.repeat(escapeCount * 2 + 1) + match[0]
    last = match.index + match[0].length
  }
  return out + text.slice(last)
}

/**
 * 在光标前的文本中找 @ 资料查询。
 * 从 @ 到光标必须完全没有空白；出现任何空格、全角空格、Tab 或换行都终止。
 */
export function findMentionQuery(textBeforeCursor: string): MentionQueryMatch | null {
  const match = /@([^\s@]*)$/.exec(textBeforeCursor)
  if (!match) return null
  const from = match.index
  const prev = from > 0 ? textBeforeCursor[from - 1] : ''
  if (prev && /[A-Za-z0-9._-]/.test(prev)) return null
  return { from, query: match[1] }
}

/** CodeMirror completion.update 收到的文本必须是完整的 @无空白查询。 */
export function isMentionQueryText(text: string): boolean {
  return /^@[^\s@]*$/.test(text)
}
