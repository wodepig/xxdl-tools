/** 应用本地支持的 Iconify 集合；只保存名称，不保存 SVG 或远程地址。 */
export const ICON_PREFIXES = ['heroicons', 'lucide', 'tabler'] as const
export type IconPrefix = (typeof ICON_PREFIXES)[number]

export const DEFAULT_TOOL_ICON = 'i-heroicons-squares-2x2'
export const ICON_NAME_MAX = 80
const ICON_NAME_RE = /^i-(heroicons|lucide|tabler)-[a-z0-9]+(?:-[a-z0-9]+)*$/

export function isIconName(value: unknown): value is string {
  return typeof value === 'string' && value.length <= ICON_NAME_MAX && ICON_NAME_RE.test(value)
}

/** null / undefined / 空串表示未选择；非法名称返回 undefined 供 IPC 拒绝。 */
export function optionalIconName(value: unknown): string | null | undefined {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'string') return undefined
  const name = value.trim()
  if (!name) return null
  return isIconName(name) ? name : undefined
}

export function parseIconName(
  name: string | null | undefined
): { prefix: IconPrefix; key: string } | null {
  if (!isIconName(name)) return null
  const rest = name.slice(2)
  for (const prefix of ICON_PREFIXES) {
    if (rest.startsWith(`${prefix}-`)) return { prefix, key: rest.slice(prefix.length + 1) }
  }
  return null
}
