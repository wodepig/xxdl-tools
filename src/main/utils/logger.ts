import { appendFile } from 'fs/promises'
import { mkdirSync } from 'fs'
import { join } from 'path'
import { getAppDataDir } from './paths'

/**
 * 主进程日志。
 *
 * - dev 模式：console 输出到终端，够用
 * - 打包后：console 看不到，所以同步落盘一份，便于排查「点了没反应」这类问题
 *
 * 日志文件：<数据根目录>/logs/xxdl-tools-YYYYMMDD.log（无连字符）
 */

let logDirReady = false
let logFile: string | null = null

function pad(n: number, w = 2): string {
  return String(n).padStart(w, '0')
}

function stamp(): string {
  const d = new Date()
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`
}

function day(): string {
  const d = new Date()
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`
}

/** 当前日志文件绝对路径（供界面/排查时查看） */
export function logFilePath(): string {
  if (logFile) return logFile
  let root: string
  try {
    root = getAppDataDir()
  } catch {
    root = join(process.env.TEMP ?? process.env.TMP ?? '.', 'xxdl-tools-logs')
  }
  return join(root, 'logs', `xxdl-tools-${day()}.log`)
}

/** 切换数据目录后刷新进程内缓存，否则日志仍会写进旧目录 */
export function resetLoggerCache(): void {
  logDirReady = false
  logFile = null
}

function ensureDir(): void {
  if (logDirReady) return
  logDirReady = true
  logFile = logFilePath()
  try {
    mkdirSync(join(logFile, '..'), { recursive: true })
  } catch {
    /* 目录建不出来就只走 console */
  }
}

function write(level: 'INFO' | 'WARN' | 'ERROR', tag: string, text: string): void {
  ensureDir()
  const line = `${stamp()} [${level}] [${tag}] ${text}\n`
  // 写失败不影响主流程
  void appendFile(logFile!, line, 'utf-8').catch(() => undefined)
}

function fmt(args: unknown[]): string {
  return args
    .map((a) => {
      if (typeof a === 'string') return a
      if (a instanceof Error) return `${a.name}: ${a.message}`
      try {
        return JSON.stringify(a)
      } catch {
        return String(a)
      }
    })
    .join(' ')
}

/** 普通日志：同时 console.log + 落盘 */
export function mlog(tag: string, ...args: unknown[]): void {
  console.log(`[${tag}]`, ...args)
  write('INFO', tag, fmt(args))
}

/** 警告 */
export function mwarn(tag: string, ...args: unknown[]): void {
  console.warn(`[${tag}]`, ...args)
  write('WARN', tag, fmt(args))
}

/** 错误 */
export function merror(tag: string, ...args: unknown[]): void {
  console.error(`[${tag}]`, ...args)
  write('ERROR', tag, fmt(args))
}
