import heroiconsData from '@iconify-json/heroicons/icons.json'

const icons = (heroiconsData as { icons?: Record<string, unknown> }).icons ?? {}

/** 判断 i-heroicons-* 是否真实存在；工具元数据里可能有拼错/已删除的图标 */
export function hasHeroicon(name: string): boolean {
  if (!name.startsWith('i-heroicons-')) return false
  return !!icons[name.slice('i-heroicons-'.length)]
}

export function safeHeroicon(
  name: string | null | undefined,
  fallback = 'i-heroicons-wrench-screwdriver'
): string {
  return name && hasHeroicon(name) ? name : fallback
}
