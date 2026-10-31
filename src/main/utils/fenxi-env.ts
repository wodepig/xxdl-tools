/**
 * .env 读写（分析云工具专用）
 *
 * 自己实现而不引 dotenv，原因：
 *   1) 只需要 KEY=VALUE 这一种形态，第三方库带来的 API 负担大于收益；
 *   2) 保存时要**保留用户手写的其它键和注释顺序**，dotenv 写回会打乱；
 *   3) 密码里可能带 #、空格、引号，需要可控的转义规则。
 *
 * 规则：
 *   - 每行形如 KEY=VALUE，允许 `export KEY=VALUE`；
 *   - 行首 # 或 ; 视为注释（原样保留在 order 之外的注释表里）；
 *   - 值可用单/双引号包裹，双引号内支持 \n \r \t \" \\ \' 转义；
 *   - 空行原样保留；值里的 # 只有在**没有引号**时才被当作注释起点（与 docker/npm 的惯例一致）。
 */

export interface ParsedEnv {
  /** 键值（按出现顺序覆盖同名键） */
  values: Record<string, string>
  /** 键的出现顺序，保存时按这个顺序写回 */
  order: string[]
  /** 原始文本里的注释与空行，保存时原样保留在文件末尾之前 */
  comments: string[]
}

const LINE_SPLIT = /\r?\n/

/** 去掉值两端的空白，并按引号规则反转义 */
function unquoteValue(raw: string): string {
  const value = raw.trim()
  const quote = value[0]
  if ((quote === '"' || quote === "'") && value.length >= 2 && value.endsWith(quote)) {
    const inner = value.slice(1, -1)
    if (quote === "'") return inner
    return inner
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '\r')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\')
  }
  return value
}

/** 值是否需要加引号：含空白、#、引号、换行，或为空 */
function needsQuote(value: string): boolean {
  return value === '' || /[\s#"']/.test(value) || value.includes('\n')
}

export function quoteValue(value: string): string {
  if (!needsQuote(value)) return value
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')}"`
}

/** 解析 .env 文本 */
export function parseEnv(text: string): ParsedEnv {
  const values: Record<string, string> = {}
  const order: string[] = []
  const comments: string[] = []

  for (const line of text.split(LINE_SPLIT)) {
    const trimmed = line.trim()
    if (trimmed === '') {
      comments.push('')
      continue
    }
    if (trimmed.startsWith('#') || trimmed.startsWith(';')) {
      comments.push(line)
      continue
    }
    // 去掉可选的 export 前缀
    const body = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed
    const eq = body.indexOf('=')
    if (eq <= 0) {
      // 不是 KEY=VALUE，原样当注释保留，避免把用户内容吃掉
      comments.push(line)
      continue
    }
    const key = body.slice(0, eq).trim()
    let rawValue = body.slice(eq + 1)
    // 无引号时：# 之后是注释
    const first = rawValue.trimStart()[0]
    if (first !== '"' && first !== "'") {
      const hash = rawValue.indexOf(' #')
      if (hash >= 0) rawValue = rawValue.slice(0, hash)
      const hashStart = rawValue.indexOf('#')
      if (hashStart >= 0) rawValue = rawValue.slice(0, hashStart)
    }
    const value = unquoteValue(rawValue)
    if (!(key in values)) order.push(key)
    values[key] = value
  }

  return { values, order, comments }
}

/**
 * 序列化 .env。
 * 已知键按 order 顺序输出（值来自 values），其余键追加在后面；
 * 原始注释与空行放在最前面（保持文件头部说明不被打乱）。
 */
export function stringifyEnv(parsed: ParsedEnv): string {
  const lines: string[] = []
  for (const comment of parsed.comments) lines.push(comment)
  for (const key of parsed.order) {
    if (!(key in parsed.values)) continue
    lines.push(`${key}=${quoteValue(parsed.values[key])}`)
  }
  // order 里没有但 values 里有的（例如调用方新增的键）
  for (const key of Object.keys(parsed.values)) {
    if (parsed.order.includes(key)) continue
    lines.push(`${key}=${quoteValue(parsed.values[key])}`)
  }
  return `${lines.join('\n').replace(/\n+$/, '')}\n`
}

/** 取字符串值（缺失或空白返回兜底值） */
export function envString(
  values: Record<string, string>,
  key: string,
  fallback = ''
): string {
  const raw = values[key]
  return raw === undefined || raw.trim() === '' ? fallback : raw.trim()
}
