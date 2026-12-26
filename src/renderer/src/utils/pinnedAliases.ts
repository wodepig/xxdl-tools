import { ref } from 'vue'

/** 侧栏固定项的显示别名：仅保存在渲染进程 localStorage，不写数据库或真实业务名称。 */
export type PinnedAliasKind = 'tool' | 'project' | 'task'

export type PinnedAliasMap = Record<PinnedAliasKind, Record<string, string>>

export const PINNED_ALIAS_STORAGE_KEY = 'xxdl-tools:pinned-aliases'
export const PINNED_ALIAS_MAX_LENGTH = 60

export function emptyAliasMap(): PinnedAliasMap {
  return { tool: {}, project: {}, task: {} }
}

export function normalizePinnedAlias(raw: string): string {
  return raw.trim().slice(0, PINNED_ALIAS_MAX_LENGTH)
}

function cleanMap(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!id || typeof value !== 'string') continue
    const name = normalizePinnedAlias(value)
    if (name) out[id] = name
  }
  return out
}

/** 容忍损坏 JSON、未知类型和非字符串值。 */
export function parsePinnedAliasMap(raw: string | null | undefined): PinnedAliasMap {
  if (!raw) return emptyAliasMap()
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return emptyAliasMap()
    const data = parsed as Record<string, unknown>
    return {
      tool: cleanMap(data.tool),
      project: cleanMap(data.project),
      task: cleanMap(data.task)
    }
  } catch {
    return emptyAliasMap()
  }
}

export function pinnedAliasFor(
  aliases: PinnedAliasMap,
  kind: PinnedAliasKind,
  id: string,
  realName: string
): string {
  return aliases[kind][id] || realName
}

/** 空值或与真实名称一致时删除自定义项，恢复真实名称。 */
export function withPinnedAlias(
  aliases: PinnedAliasMap,
  kind: PinnedAliasKind,
  id: string,
  raw: string,
  realName: string
): PinnedAliasMap {
  const next: PinnedAliasMap = {
    tool: { ...aliases.tool },
    project: { ...aliases.project },
    task: { ...aliases.task }
  }
  const value = normalizePinnedAlias(raw)
  if (!id || !value || value === realName.trim()) delete next[kind][id]
  else next[kind][id] = value
  return next
}

function loadAliases(): PinnedAliasMap {
  if (typeof window === 'undefined') return emptyAliasMap()
  try {
    return parsePinnedAliasMap(window.localStorage.getItem(PINNED_ALIAS_STORAGE_KEY))
  } catch {
    return emptyAliasMap()
  }
}

const aliases = ref<PinnedAliasMap>(loadAliases())

function persist(): void {
  try {
    window.localStorage.setItem(PINNED_ALIAS_STORAGE_KEY, JSON.stringify(aliases.value))
  } catch {
    // 写入失败时保留当前会话内存值，不阻断侧栏操作。
  }
}

export function usePinnedAliases(): {
  aliases: typeof aliases
  setAlias: (kind: PinnedAliasKind, id: string, raw: string, realName: string) => void
  removeAlias: (kind: PinnedAliasKind, id: string) => void
  clearAliases: () => void
} {
  function setAlias(kind: PinnedAliasKind, id: string, raw: string, realName: string): void {
    aliases.value = withPinnedAlias(aliases.value, kind, id, raw, realName)
    persist()
  }
  function removeAlias(kind: PinnedAliasKind, id: string): void {
    if (!(id in aliases.value[kind])) return
    const next = {
      tool: { ...aliases.value.tool },
      project: { ...aliases.value.project },
      task: { ...aliases.value.task }
    }
    delete next[kind][id]
    aliases.value = next
    persist()
  }
  function clearAliases(): void {
    aliases.value = emptyAliasMap()
    persist()
  }
  return { aliases, setAlias, removeAlias, clearAliases }
}
