import heroiconsData from '@iconify-json/heroicons/icons.json'
import iconSubsetData from './iconSubset.json'
import {
  DEFAULT_TOOL_ICON,
  isIconName,
  parseIconName,
  type IconPrefix
} from '../../../shared/icons'

/**
 * 本地离线渲染，不请求远程图标服务。
 * Heroicons 保留完整集合兼容旧数据；Lucide / Tabler 只打包图标目录里精选的子集。
 */
interface RawIcon {
  body: string
  width?: number
  height?: number
  left?: number
  top?: number
  rotate?: number
}

interface RawCollection {
  prefix: string
  width?: number
  height?: number
  left?: number
  top?: number
  icons: Record<string, RawIcon>
}

const SUBSET = iconSubsetData.collections as unknown as Record<'lucide' | 'tabler', RawCollection>
const COLLECTIONS: Record<IconPrefix, RawCollection> = {
  heroicons: heroiconsData as unknown as RawCollection,
  lucide: SUBSET.lucide,
  tabler: SUBSET.tabler
}

export interface ResolvedIcon {
  name: string
  prefix: IconPrefix
  key: string
  body: string
  width: number
  height: number
  left: number
  top: number
  rotate: number
}

export function resolveIcon(name: string | null | undefined): ResolvedIcon | null {
  const parsed = parseIconName(name)
  if (!parsed) return null
  const collection = COLLECTIONS[parsed.prefix]
  const icon = collection?.icons?.[parsed.key]
  if (!collection || !icon?.body) return null
  return {
    name: name!,
    prefix: parsed.prefix,
    key: parsed.key,
    body: icon.body,
    width: icon.width ?? collection.width ?? 24,
    height: icon.height ?? collection.height ?? 24,
    left: icon.left ?? collection.left ?? 0,
    top: icon.top ?? collection.top ?? 0,
    rotate: icon.rotate ?? 0
  }
}

export function hasIcon(name: string | null | undefined): boolean {
  return !!resolveIcon(name)
}

export function safeIcon(name: string | null | undefined, fallback = DEFAULT_TOOL_ICON): string {
  return isIconName(name) && hasIcon(name) ? name : fallback
}

export function iconExists(name: string): boolean {
  return hasIcon(name)
}
