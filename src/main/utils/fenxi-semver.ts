/**
 * 简化版 semver 范围匹配（分析云工具下载 mysql2 时用）
 *
 * 独立成文件的原因：它不依赖 Electron，可以脱离应用直接用断言脚本验证。
 * 只覆盖 npm dependencies 里真实会出现的几种写法：
 *   ^1.2.3 / ~1.2.3 / >=1.2.3 / >1.2.3 / 1.2.3 / latest / * / 空
 * 预发布版本（含 -）一律跳过 —— 驱动要的是稳定版。
 */

function parseSemver(version: string): [number, number, number] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version)
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a)
  const pb = parseSemver(b)
  if (!pa || !pb) return a.localeCompare(b)
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i]
  }
  return 0
}

/**
 * 在版本列表里挑一个满足 range 的最高版本。
 * @param versions 可用版本
 * @param range 范围字符串
 * @param distTags registry 的 dist-tags（用于 latest）
 */
export function pickVersion(
  versions: string[],
  range: string,
  distTags?: Record<string, string>
): string | null {
  const stable = versions.filter((v) => !v.includes('-'))
  if (stable.length === 0) return null

  const wanted = (range || 'latest').trim()
  if (wanted === 'latest' || wanted === '*' || wanted === '') {
    const tagged = distTags?.latest
    if (tagged && stable.includes(tagged)) return tagged
    return stable.slice().sort(compareSemver).pop() ?? null
  }

  if (/^v?\d+\.\d+\.\d+$/.test(wanted)) {
    return stable.includes(wanted) ? wanted : null
  }

  const rangeMatch = /^(\^|~|>=|>)?\s*v?(\d+)\.(\d+)\.(\d+)$/.exec(wanted)
  if (!rangeMatch) {
    // 看不懂的范围：退回 latest
    const tagged = distTags?.latest
    return tagged && stable.includes(tagged) ? tagged : (stable.slice().sort(compareSemver).pop() ?? null)
  }

  const op = rangeMatch[1] ?? '='
  const [major, minor, patch] = [Number(rangeMatch[2]), Number(rangeMatch[3]), Number(rangeMatch[4])]
  const base = `${major}.${minor}.${patch}`

  const candidates = stable.filter((v) => {
    const parsed = parseSemver(v)
    if (!parsed) return false
    const diff = compareSemver(v, base)
    if (op === '^') return parsed[0] === major && diff >= 0
    if (op === '~') return parsed[0] === major && parsed[1] === minor && diff >= 0
    if (op === '>=') return diff >= 0
    if (op === '>') return diff > 0
    return diff === 0
  })
  return candidates.sort(compareSemver).pop() ?? null
}
