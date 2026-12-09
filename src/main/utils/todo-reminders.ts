import { BrowserWindow, Notification, powerMonitor } from 'electron'
import { getDb } from '../db/connection'
import { getAppSettings } from '../db/repositories/workbenchConfig'
import { todoReminderAt } from '../../shared/todo-time'
import { mlog } from './logger'

/**
 * 待办到期提醒（2026-12-09）。
 *
 * 设计目标：不做 60 秒轮询。只用**一个** setTimeout 指向最近一条待办的
 * 下一次提醒时间；没有到期项时不保留定时器；距目标超过 6 小时时按 6 小时
 * 分片重算（兜底跨天 / 系统时间变化），正常路径由事件触发。
 * 触发重排的来源：
 *  - 应用启动 / 退出
 *  - 待办增删改勾选、恢复、彻底删除（todo IPC 调用 rescheduleTodoReminders）
 *  - 提醒开关变化（settings:set）
 *  - 系统从睡眠恢复（powerMonitor.resume）
 *  - 窗口重新获得焦点（用户回到应用时补一次）
 *
 * 到期语义：due_has_time=0 的仅日期待办当天 09:00 提醒；=1 的按精确时间提醒。
 * reminded_at 记录最后一次提醒时间，按本地日期去重，同一天同一待办只提醒一次，
 * 第二天仍未完成会再次提醒；修改截止时间会让仓储清空 reminded_at。
 */

const MAX_TIMEOUT_MS = 6 * 60 * 60 * 1000
const NOTIFY_LIMIT = 20

type DueRow = {
  id: string
  title: string
  due_at: number
  due_has_time: number
  reminded_at: number | null
}

let timer: ReturnType<typeof setTimeout> | null = null
let started = false
let resumeBound = false
/** 防止 Notification 对象被 GC 提前回收（Electron 官方建议持有引用直到 close） */
const liveNotifications = new Set<Notification>()

function startOfDay(ts = Date.now()): number {
  const d = new Date(ts)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

function targetFor(row: DueRow): number {
  return todoReminderAt(row.due_at, !!row.due_has_time)
}

function clearTimer(): void {
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
}

/**
 * 读取“今天还没提醒过”的未完成待办。
 * reminded_at < 今天 00:00 视为可提醒；今天提醒过的跳过。
 */
function listEligible(): DueRow[] {
  const todayStart = startOfDay()
  return getDb()
    .prepare(
      `SELECT id, title, due_at, due_has_time, reminded_at
       FROM todo_item
       WHERE is_deleted = 0
         AND status = 'pending'
         AND due_at IS NOT NULL
         AND (reminded_at IS NULL OR reminded_at < ?)
       ORDER BY due_at ASC
       LIMIT 200`
    )
    .all(todayStart) as unknown as DueRow[]
}

function markReminded(ids: string[], at: number): void {
  if (!ids.length) return
  const stmt = getDb().prepare('UPDATE todo_item SET reminded_at = ? WHERE id = ?')
  for (const id of ids) stmt.run(at, id)
}

function focusMainWindow(): void {
  const win = BrowserWindow.getAllWindows()[0]
  if (!win || win.isDestroyed()) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  win.webContents.send('app:navigate', '/todos?due=overdue')
}

function notify(rows: DueRow[]): void {
  const n = rows.length
  const names = rows.slice(0, 2).map((r) => r.title).join('、')
  const body = n > 2 ? `${names} 等 ${n} 项待办已到期` : `${names} 已到期`
  try {
    const notification = new Notification({
      title: '待办到期提醒',
      body,
      silent: false,
      timeoutType: 'default'
    })
    liveNotifications.add(notification)
    notification.on('click', () => {
      focusMainWindow()
      liveNotifications.delete(notification)
    })
    notification.on('close', () => liveNotifications.delete(notification))
    notification.show()
    mlog('todo', `已发送到期提醒 · ${n} 项`)
  } catch (e) {
    // 系统通知不可用时只记日志，不能让主进程崩掉
    mlog('todo', `发送到期提醒失败: ${e instanceof Error ? e.message : String(e)}`)
  }
}

function fire(): void {
  timer = null
  try {
    if (!getAppSettings().todoReminders) {
      scheduleNext()
      return
    }
    const now = Date.now()
    const due = listEligible().filter((r) => targetFor(r) <= now)
    if (due.length) {
      notify(due.slice(0, NOTIFY_LIMIT))
      // 即使通知发送失败也记录，避免同一批待办在每次重排时反复尝试
      markReminded(due.map((r) => r.id), now)
    }
  } catch (e) {
    mlog('todo', `到期提醒执行失败: ${e instanceof Error ? e.message : String(e)}`)
  } finally {
    scheduleNext()
  }
}

/** 求下一次触发时间并挂一个定时器；无到期项时保持空闲 */
function scheduleNext(): void {
  clearTimer()
  if (!started) return
  let settings
  try {
    settings = getAppSettings()
  } catch {
    return
  }
  if (!settings.todoReminders) return

  let next = Number.POSITIVE_INFINITY
  let hasDue = false
  try {
    const now = Date.now()
    for (const row of listEligible()) {
      const target = targetFor(row)
      if (target <= now) hasDue = true
      else if (target < next) next = target
    }
  } catch (e) {
    mlog('todo', `计算下一次提醒失败: ${e instanceof Error ? e.message : String(e)}`)
    return
  }

  if (hasDue) {
    // 已到期且今天还没提醒：1 秒后执行，执行完再重排
    timer = setTimeout(fire, 1000)
    return
  }
  if (!Number.isFinite(next)) return

  const delay = Math.max(1000, Math.min(next - Date.now(), MAX_TIMEOUT_MS))
  timer = setTimeout(fire, delay)
}

/** 供 todo IPC / settings / 窗口聚焦调用：立即按最新数据重排 */
export function rescheduleTodoReminders(): void {
  if (!started) return
  scheduleNext()
}

export function startTodoReminders(): void {
  if (started) return
  started = true
  if (!resumeBound) {
    resumeBound = true
    powerMonitor.on('resume', () => {
      mlog('todo', '系统从睡眠恢复，重排待办提醒')
      rescheduleTodoReminders()
    })
  }
  scheduleNext()
  mlog('todo', '待办到期提醒已启动（事件驱动，无轮询）')
}

export function stopTodoReminders(): void {
  started = false
  clearTimer()
  liveNotifications.clear()
}
