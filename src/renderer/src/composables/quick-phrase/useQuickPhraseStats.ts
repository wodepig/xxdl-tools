/**
 * 快捷短语 —— 统计 / 格式化类无副作用纯函数。
 * 从主页 script 中原样抽出，函数签名与行为保持不变，由主页 import 使用。
 */
import type { QuickPhraseItem } from '../../../../shared/types/quick-phrase'

/** 时间戳格式化 */
export function formatTime(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return '—'
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** 目录缩略 */
export function shortDir(dir: string): string {
  if (!dir) return '未选择'
  return dir.length > 42 ? `…${dir.slice(-40)}` : dir
}

/** 搜索结果摘要 */
export function excerpt(text: string, max = 120): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max)}…` : flat
}

/** 标签串解析 */
export function parseTags(raw: string): string[] {
  return raw
    .split(/[,，]/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
    .slice(0, 10)
}

/** 内容够长或带换行时才给「展开 / 收起」 */
export function isLongContent(item: QuickPhraseItem): boolean {
  return item.content.length > 90 || item.content.includes('\n')
}
