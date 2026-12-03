import { TOOL_IDS } from '../../shared/tools'

/**
 * 主进程 IPC 入参的统一收窄工具。
 * 之前 workbench.ts / quick-phrase.ts / fenxi-tools.ts 各写了一套等价实现，
 * 这里收敛成单一真源，纯替换、零行为变化。
 */

export function isObj(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

export function bool(value: unknown): boolean {
  return value === true
}

export function isToolId(value: string): boolean {
  return (TOOL_IDS as readonly string[]).includes(value)
}
