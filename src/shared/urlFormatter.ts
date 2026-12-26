/** URL 解析、查询参数格式化与百分号编解码（纯函数，不访问网络）。 */

export interface UrlQueryEntry {
  index: number
  rawKey: string
  rawValue: string
  key: string
  value: string
  hasEquals: boolean
}

export interface UrlAnalysis {
  raw: string
  normalized: string
  protocol: string
  username: string
  password: string
  hostname: string
  port: string
  pathname: string
  hash: string
  query: string
  entries: UrlQueryEntry[]
  formatted: string
}

export class UrlFormatError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UrlFormatError'
  }
}

function decodeQueryPart(raw: string, label: string): string {
  try {
    return decodeURIComponent(raw.replace(/\+/g, ' '))
  } catch {
    throw new UrlFormatError(`${label}「${raw}」包含非法的百分号编码`)
  }
}

export function parseQueryEntries(search: string): UrlQueryEntry[] {
  let query = search
  if (query.startsWith('?')) query = query.slice(1)
  if (query.startsWith('#')) return []
  const hashAt = query.indexOf('#')
  if (hashAt >= 0) query = query.slice(0, hashAt)
  if (!query) return []

  return query.split('&').map((part, index) => {
    const equals = part.indexOf('=')
    const rawKey = equals >= 0 ? part.slice(0, equals) : part
    const rawValue = equals >= 0 ? part.slice(equals + 1) : ''
    return {
      index: index + 1,
      rawKey,
      rawValue,
      key: decodeQueryPart(rawKey, '参数名'),
      value: decodeQueryPart(rawValue, '参数值'),
      hasEquals: equals >= 0
    }
  })
}

/** 每个参数一行；无值项不补等号，重复 key、顺序和空值都原样保留。 */
export function formatQueryEntries(entries: UrlQueryEntry[]): string {
  return entries
    .map((entry) => {
      const key = entry.key === '' ? '（空参数名）' : entry.key
      if (!entry.hasEquals) return `${key}（无值）`
      return `${key} = ${entry.value}`
    })
    .join('\n')
}

export function analyzeUrl(raw: string): UrlAnalysis {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    throw new UrlFormatError('不是有效的绝对 URL，请包含协议，例如 https://example.com/path?a=1')
  }
  if (!url.protocol) throw new UrlFormatError('URL 缺少协议')
  const query = url.search.startsWith('?') ? url.search.slice(1) : url.search
  const entries = parseQueryEntries(url.search)
  const queryText = formatQueryEntries(entries)
  const lines = [
    `协议    ${url.protocol}`,
    `主机    ${url.hostname}${url.port ? `:${url.port}` : ''}`,
    `路径    ${url.pathname}`,
    `查询    ${query || '（无）'}`,
    `锚点    ${url.hash || '（无）'}`
  ]
  if (url.username || url.password) {
    lines.splice(1, 0, `用户    ${url.username}${url.password ? '（含密码）' : ''}`)
  }
  if (entries.length) lines.push(`参数\n${queryText}`)
  return {
    raw,
    normalized: url.toString(),
    protocol: url.protocol,
    username: url.username,
    password: url.password,
    hostname: url.hostname,
    port: url.port,
    pathname: url.pathname,
    hash: url.hash,
    query,
    entries,
    formatted: lines.join('\n')
  }
}

export function convertUrlEncoding(
  input: string,
  direction: 'encode' | 'decode',
  scope: 'component' | 'uri'
): string {
  try {
    if (direction === 'encode') {
      return scope === 'component' ? encodeURIComponent(input) : encodeURI(input)
    }
    return scope === 'component' ? decodeURIComponent(input) : decodeURI(input)
  } catch {
    throw new UrlFormatError('输入包含残缺或非法的百分号编码，无法解码')
  }
}
