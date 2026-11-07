/**
 * 文件名筛选 - 纯函数
 *
 * 语法（对普通用户足够，不引入正则心智负担）：
 * - 多个关键词用空格 / 逗号 / 顿号 / 分号分隔，彼此是「或」关系，任一命中即通过
 * - `*` 匹配任意长度字符，`?` 匹配单个字符
 * - 不区分大小写
 *
 * 例：`2026* img_?` → 命中「2026财报.png」或「img_1.jpg」
 */

const SEPARATOR = /[,，、;；\s]+/

/** 正则元字符（* 与 ? 单独处理，不在此集合内） */
const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/

/** 把筛选输入拆成关键词数组（去空、去重、保序） */
export function parseNameKeywords(input: string): string[] {
  if (!input) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of input.split(SEPARATOR)) {
    const kw = raw.trim()
    if (!kw) continue
    const key = kw.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(kw)
  }
  return out
}

/** 单字符转义成正则字面量 */
function escapeChar(ch: string): string {
  return REGEX_SPECIAL.test(ch) ? '\\' + ch : ch
}

/** 关键词 → 正则片段：* = 任意串，? = 单个字符 */
function keywordToPattern(keyword: string): string {
  let out = ''
  let hasWildcard = false
  for (const ch of keyword) {
    if (ch === '*') {
      out += '.*'
      hasWildcard = true
    } else if (ch === '?') {
      out += '.'
      hasWildcard = true
    } else {
      out += escapeChar(ch)
    }
  }
  // 含通配符时整串锚定（写 `2026*` 意思是「以 2026 开头」，
  // 不该命中 `x2026财报.png`）；不含通配符时按子串包含。
  return hasWildcard ? `^${out}$` : out
}

function compileKeyword(keyword: string): RegExp | null {
  try {
    return new RegExp(keywordToPattern(keyword), 'i')
  } catch {
    return null
  }
}

/**
 * 生成文件名匹配器。
 *
 * 输入为空（或全是分隔符）时返回 null，表示「不做筛选」。
 * 调用方应把结果缓存起来（computed），不要每次渲染都重新编译正则。
 *
 * 匹配时会同时试 `name`（含扩展名）与 `baseName`（不含扩展名），
 * 这样 `img_?` 既能命中 `img_1`，`2026*.png` 也能命中 `2026财报.png`。
 */
export function createNameMatcher(
  input: string
): ((name: string, baseName?: string) => boolean) | null {
  const keywords = parseNameKeywords(input)
  if (keywords.length === 0) return null
  const patterns = keywords.map(compileKeyword).filter((re): re is RegExp => re !== null)
  if (patterns.length === 0) return null
  return (name: string, baseName?: string): boolean =>
    patterns.some((re) => re.test(name) || (baseName ? re.test(baseName) : false))
}
