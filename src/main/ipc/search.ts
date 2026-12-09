import { ipcMain } from 'electron'
import { getDb } from '../db/connection'
import { SEARCH_IPC } from '../../shared/types/search'
import type { SearchGroup, SearchResult } from '../../shared/types/search'
import { isObj, str } from '../utils/ipc-guard'
import { mlog } from '../utils/logger'

/**
 * 全局内容搜索（2026-12-09）。
 *
 * 只读、无写入；每类最多 5 条、总数 30 条。搜索用 LIKE + ESCAPE，
 * 只匹配 active 数据（排除删除 / 归档 / 父级失效）。snippet 在主进程生成，
 * 避免把大段提示词/备注整段传给渲染层。
 */

const PER_TYPE_LIMIT = 5
const TOTAL_LIMIT = 30
const KEYWORD_MAX = 100

function escapeLike(raw: string): string {
  return raw.replace(/[\\%_]/g, (m) => `\\${m}`)
}
function likeParam(raw: string): string {
  return `%${escapeLike(raw)}%`
}

/** 把正文压成单行，并在命中位置前后各留 40 字 */
function snippetOf(text: string, keyword: string): string {
  if (!text) return ''
  const flat = text.replace(/\s+/g, ' ').trim()
  if (!flat) return ''
  const idx = flat.toLowerCase().indexOf(keyword.toLowerCase())
  if (idx < 0) return flat.length > 120 ? flat.slice(0, 120) + '…' : flat
  const start = Math.max(0, idx - 40)
  const end = Math.min(flat.length, idx + keyword.length + 40)
  return `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`
}

function limit<T>(rows: T[]): T[] {
  return rows.slice(0, PER_TYPE_LIMIT)
}

/** 可复用的只读查询入口：IPC handler 与临时验证脚本共用 */
export function queryContentSearch(rawKeyword: string): SearchResult {
  const keyword = rawKeyword.trim().slice(0, KEYWORD_MAX)
  if (!keyword) return { keyword: '', groups: [], truncated: false }

  try {
    const db = getDb()
    const like = likeParam(keyword)
    const groups: SearchGroup[] = []

      // ——— 项目 ———
      const projectRows = db
        .prepare(
          `SELECT id, name, description FROM project
           WHERE is_deleted = 0 AND is_archived = 0
             AND (name LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\')
           ORDER BY updated_at DESC LIMIT ?`
        )
        .all(like, like, PER_TYPE_LIMIT) as unknown as {
        id: string
        name: string
        description: string
      }[]
      groups.push({
        type: 'project',
        label: '项目',
        hits: limit(projectRows).map((r) => ({
          type: 'project',
          id: r.id,
          title: r.name,
          subtitle: '项目',
          snippet: snippetOf(r.description, keyword),
          routeName: 'project',
          routeQuery: { view: 'active', tab: 'projects', project: r.id }
        }))
      })

      // ——— 任务（父项目 active） ———
      const taskRows = db
        .prepare(
          `SELECT t.id, t.title, t.description, t.project_id, p.name AS project_name
           FROM project_task t
           LEFT JOIN project p ON p.id = t.project_id
           WHERE t.is_deleted = 0 AND t.is_archived = 0
             AND (p.id IS NULL OR (p.is_deleted = 0 AND p.is_archived = 0))
             AND (t.title LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\')
           ORDER BY t.updated_at DESC LIMIT ?`
        )
        .all(like, like, PER_TYPE_LIMIT) as unknown as {
        id: string
        title: string
        description: string
        project_id: string | null
        project_name: string | null
      }[]
      groups.push({
        type: 'task',
        label: '任务',
        hits: limit(taskRows).map((r) => ({
          type: 'task',
          id: r.id,
          title: r.title,
          subtitle: r.project_name ?? '未绑定项目',
          snippet: snippetOf(r.description, keyword),
          routeName: 'tasks',
          routeQuery: { task: r.id }
        }))
      })

      // ——— 提示词（提示词与任务均未删除） ———
      const promptRows = db
        .prepare(
          `SELECT p.id, p.title, p.content, p.task_id, t.title AS task_title
           FROM project_prompt p
           JOIN project_task t ON t.id = p.task_id
           LEFT JOIN project pr ON pr.id = t.project_id
           WHERE p.is_deleted = 0 AND t.is_deleted = 0
             AND (pr.id IS NULL OR (pr.is_deleted = 0 AND pr.is_archived = 0))
             AND (p.title LIKE ? ESCAPE '\\' OR p.content LIKE ? ESCAPE '\\')
           ORDER BY p.updated_at DESC LIMIT ?`
        )
        .all(like, like, PER_TYPE_LIMIT) as unknown as {
        id: string
        title: string
        content: string
        task_id: string
        task_title: string
      }[]
      groups.push({
        type: 'prompt',
        label: '提示词',
        hits: limit(promptRows).map((r) => ({
          type: 'prompt',
          id: r.id,
          title: r.title || '未命名提示词',
          subtitle: r.task_title,
          snippet: snippetOf(r.content, keyword),
          routeName: 'tasks',
          routeQuery: { task: r.task_id, prompt: r.id }
        }))
      })

      // ——— 待办 ———
      const todoRows = db
        .prepare(
          `SELECT id, title, note, status FROM todo_item
           WHERE is_deleted = 0
             AND (title LIKE ? ESCAPE '\\' OR note LIKE ? ESCAPE '\\')
           ORDER BY updated_at DESC LIMIT ?`
        )
        .all(like, like, PER_TYPE_LIMIT) as unknown as {
        id: string
        title: string
        note: string
        status: string
      }[]
      groups.push({
        type: 'todo',
        label: '待办',
        hits: limit(todoRows).map((r) => ({
          type: 'todo',
          id: r.id,
          title: r.title,
          subtitle: r.status === 'done' ? '已完成待办' : '待办',
          snippet: snippetOf(r.note, keyword),
          routeName: 'todo',
          routeQuery: { focus: r.id }
        }))
      })

      // ——— 线索（仅已绑定项目的线索可直达详情 Tab） ———
      const leadRows = db
        .prepare(
          `SELECT l.id, l.title, l.note, l.project_id, p.name AS project_name
           FROM project_lead l
           JOIN project p ON p.id = l.project_id
           WHERE l.is_deleted = 0 AND p.is_deleted = 0 AND p.is_archived = 0
             AND (l.title LIKE ? ESCAPE '\\' OR l.note LIKE ? ESCAPE '\\')
           ORDER BY l.updated_at DESC LIMIT ?`
        )
        .all(like, like, PER_TYPE_LIMIT) as unknown as {
        id: string
        title: string
        note: string
        project_id: string
        project_name: string
      }[]
      groups.push({
        type: 'lead',
        label: '线索',
        hits: limit(leadRows).map((r) => ({
          type: 'lead',
          id: r.id,
          title: r.title,
          subtitle: r.project_name,
          snippet: snippetOf(r.note, keyword),
          routeName: 'project',
          routeQuery: { view: 'active', tab: 'projects', project: r.project_id, ptab: 'leads' }
        }))
      })

      // ——— 资料库 ———
      const assetRows = db
        .prepare(
          `SELECT a.id, a.label, a.content, a.project_id, p.name AS project_name
           FROM project_asset a
           LEFT JOIN project p ON p.id = a.project_id
           WHERE a.is_deleted = 0 AND a.is_archived = 0
             AND (p.id IS NULL OR (p.is_deleted = 0 AND p.is_archived = 0))
             AND (a.label LIKE ? ESCAPE '\\' OR a.content LIKE ? ESCAPE '\\')
           ORDER BY a.use_count DESC, a.updated_at DESC LIMIT ?`
        )
        .all(like, like, PER_TYPE_LIMIT) as unknown as {
        id: string
        label: string
        content: string
        project_id: string | null
        project_name: string | null
      }[]
      groups.push({
        type: 'asset',
        label: '资料库',
        hits: limit(assetRows).map((r) => ({
          type: 'asset',
          id: r.id,
          title: r.label,
          subtitle: r.project_name ?? '公共资料',
          snippet: snippetOf(r.content, keyword),
          routeName: 'project',
          routeQuery: { view: 'active', tab: 'assets', ...(r.project_id ? { project: r.project_id } : {}) }
        }))
      })

      let total = 0
      const nonEmpty: SearchGroup[] = []
      for (const g of groups) {
        if (!g.hits.length) continue
        const remain = TOTAL_LIMIT - total
        if (remain <= 0) break
        const hits = g.hits.slice(0, remain)
        total += hits.length
        nonEmpty.push({ ...g, hits })
      }
      return { keyword, groups: nonEmpty, truncated: total >= TOTAL_LIMIT }
    } catch (e) {
      mlog('search', `全局搜索失败: ${e instanceof Error ? e.message : String(e)}`)
      return { keyword, groups: [], truncated: false }
    }
}

export function registerSearchHandlers(): void {
  ipcMain.handle(SEARCH_IPC.QUERY, (_e, raw: unknown) =>
    queryContentSearch(isObj(raw) ? str(raw.keyword) : '')
  )

  mlog('search', '全局搜索 IPC 已注册')
}
