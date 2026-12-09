import { getDb } from '../connection'
import { withTransaction } from '../transaction'
import type { AppSettings } from '../../../shared/types/settings'
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_HISTORY_RECORDS,
  MIN_HISTORY_RECORDS,
  MAX_HISTORY_RECORDS,
  type WorkbenchConfig
} from '../../../shared/types/workbench'

/**
 * workbench_config（纵向 KV）与 app_settings 的读写。
 * 后续加 dashboard/todo/project 配置直接写新 key，无需 ALTER TABLE。
 */

type ValueRow = { value_json: string }
type OverrideRow = { max_history_override: number | null }

export function getConfigValue<T>(key: string, fallback: T): T {
  const row = getDb()
    .prepare('SELECT value_json FROM workbench_config WHERE key = ?')
    .get(key) as unknown as ValueRow | undefined
  if (!row) return fallback
  try {
    return JSON.parse(row.value_json) as T
  } catch {
    return fallback
  }
}

export function setConfigValue(key: string, value: unknown): void {
  getDb()
    .prepare(
      `INSERT INTO workbench_config (key, value_json, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value_json = excluded.value_json, updated_at = excluded.updated_at`
    )
    .run(key, JSON.stringify(value), Date.now())
}

export function clampHistory(n: unknown): number {
  const v = typeof n === 'number' && Number.isFinite(n) ? Math.floor(n) : DEFAULT_HISTORY_RECORDS
  return Math.min(MAX_HISTORY_RECORDS, Math.max(MIN_HISTORY_RECORDS, v))
}

/** settings:get/set 用的应用设置，始终与默认值浅合并（容忍旧数据缺字段）；profile 单独深合并 */
export function getAppSettings(): AppSettings {
  const stored = getConfigValue<Partial<AppSettings>>('app_settings', {})
  const profile =
    stored.profile && typeof stored.profile === 'object'
      ? { ...DEFAULT_APP_SETTINGS.profile, ...stored.profile }
      : { ...DEFAULT_APP_SETTINGS.profile }
  return { ...DEFAULT_APP_SETTINGS, ...stored, profile }
}

/** settings:set 的浅合并语义：只覆盖传入的字段；profile 做一层深合并 */
export function setAppSettings(partial: Partial<AppSettings>): void {
  withTransaction(() => {
    const current = getAppSettings()
    const next: AppSettings = {
      ...current,
      ...partial,
      profile: partial.profile
        ? { ...current.profile, ...partial.profile }
        : current.profile
    }
    setConfigValue('app_settings', next)
  })
}

/** 工具最大历史记录：per-tool 覆盖优先，否则全局默认，最后钳制到 1..1000 */
export function getMaxHistoryRecords(toolId?: string): number {
  if (toolId) {
    const row = getDb()
      .prepare('SELECT max_history_override FROM tool_state WHERE tool_id = ?')
      .get(toolId) as unknown as OverrideRow | undefined
    if (row?.max_history_override != null) return clampHistory(row.max_history_override)
  }
  return clampHistory(
    getConfigValue<number>('max_history_records', DEFAULT_HISTORY_RECORDS)
  )
}

export function setMaxHistoryRecords(n: number): void {
  setConfigValue('max_history_records', clampHistory(n))
}

export function setToolMaxHistoryOverride(toolId: string, n: number | null): void {
  getDb()
    .prepare(
      'UPDATE tool_state SET max_history_override = ?, updated_at = ? WHERE tool_id = ?'
    )
    .run(n === null ? null : clampHistory(n), Date.now(), toolId)
}

const RESERVED_KEYS = new Set([
  'max_history_records',
  'data_dir_setup_dismissed',
  'workbench_layout'
])

/** 工作台配置视图（供 workbench:get-config 返回） */
export function getWorkbenchConfig(): WorkbenchConfig {
  return {
    max_history_records: getMaxHistoryRecords(),
    data_dir_setup_dismissed: getConfigValue<boolean>('data_dir_setup_dismissed', false),
    workbench_layout: getConfigValue<Record<string, unknown>>('workbench_layout', {})
  }
}

/** 局部更新；未知 key 也按纵向 KV 落库，为后续功能留扩展位 */
export function setWorkbenchConfig(partial: Partial<WorkbenchConfig>): void {
  withTransaction(() => {
    if (partial.max_history_records !== undefined) {
      setConfigValue('max_history_records', clampHistory(partial.max_history_records))
    }
    if (partial.data_dir_setup_dismissed !== undefined) {
      setConfigValue('data_dir_setup_dismissed', !!partial.data_dir_setup_dismissed)
    }
    if (partial.workbench_layout !== undefined) {
      setConfigValue('workbench_layout', partial.workbench_layout)
    }
    for (const [key, value] of Object.entries(partial)) {
      if (RESERVED_KEYS.has(key)) continue
      setConfigValue(key, value)
    }
  })
}
