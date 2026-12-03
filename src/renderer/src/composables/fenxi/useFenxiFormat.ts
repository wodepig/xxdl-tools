import type { FenxiSummaryRow } from '../../../../shared/types/fenxi-tools'

const NOT_FOUND_TEXT = '未找到'

/** 格式化 req.json 文本；解析失败会抛错，由调用方 try/catch 处理 */
export function formatJsonText(text: string): string {
  return JSON.stringify(JSON.parse(text), null, 2)
}

export function formatTime(ms: number): string {
  if (!ms) return '—'
  const d = new Date(ms)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** 行内展示用的结果名：命中多条时跟随已点选的候选 */
export function rowResultName(row: FenxiSummaryRow): string {
  if (row.nameEdited) return row.resultName
  const picked = row.candidates.find((c) => String(c.id) === row.pickedId)
  if (picked) return String(picked.task_id ?? '').trim() || NOT_FOUND_TEXT
  return row.resultName
}

/** 状态徽章配色 */
export function statusColor(status: FenxiSummaryRow['status']): { bg: string; fg: string } {
  if (status === 'ok') return { bg: '#10b98118', fg: '#10b981' }
  if (status === 'multiple') return { bg: '#f59e0b18', fg: '#f59e0b' }
  if (status === 'skipped') return { bg: '#94a3b818', fg: '#94a3b8' }
  return { bg: '#ef444418', fg: '#ef4444' }
}
