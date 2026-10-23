/**
 * 快捷短语 —— 全局快捷键引擎（主进程）
 *
 * 为什么必须放在主进程：
 * 全局快捷键要在其它应用（微信、浏览器）聚焦时也能触发，此时渲染层没有焦点，
 * navigator.clipboard 会失败，所以渲染变量与写入剪贴板都得由主进程完成。
 *
 * 注册时机：app ready 之后（见 src/main/index.ts）。
 */

import { clipboard, globalShortcut } from 'electron'
import {
  hasClipboardPlaceholder,
  renderTemplate
} from '../../shared/quick-phrase-template'
import type { TemplateRenderContext } from '../../shared/quick-phrase-template'
import {
  QUICK_PHRASE_IPC
} from '../../shared/types/quick-phrase'
import type {
  QuickPhraseHotkeyBinding,
  QuickPhraseHotkeyListData,
  QuickPhraseHotkeyView,
  QuickPhraseLoadedGroup
} from '../../shared/types/quick-phrase'
import {
  findHotkey,
  listGroups,
  loadGroup,
  readHotkeys,
  reportStats,
  resolveDataDir
} from './quick-phrase-store'
import { sendToRenderer } from './progress'
import { mlog, mwarn, merror } from './logger'

const TAG = 'quick-phrase-hotkey'

// ————————————————————————————————————————
// accelerator 规范化与校验
// ————————————————————————————————————————

/** 归一化成 CommandOrControl 的等价写法 */
const CMD_ALIASES = new Set([
  'ctrl',
  'control',
  'cmd',
  'command',
  'commandorcontrol',
  'meta',
  'super'
])

/**
 * 硬性禁用：这些组合如果被占用，会导致系统级功能不可用
 * （复制/粘贴/剪切/全选/撤销/保存/查找/关闭窗口/退出）。
 * 其余组合允许绑定，但 UI 会提示「可能与其它程序冲突」。
 */
const HARD_RESERVED = new Set([
  'CommandOrControl+C',
  'CommandOrControl+V',
  'CommandOrControl+X',
  'CommandOrControl+A',
  'CommandOrControl+Z',
  'CommandOrControl+Y',
  'CommandOrControl+S',
  'CommandOrControl+F',
  'CommandOrControl+P',
  'CommandOrControl+N',
  'CommandOrControl+T',
  'CommandOrControl+R',
  'CommandOrControl+W',
  'CommandOrControl+Q',
  'CommandOrControl+Shift+Q',
  'CommandOrControl+Shift+W',
  'Alt+F4',
  'CommandOrControl+Alt+Delete'
])

/** 主键只支持字母 / 数字 / F1-F24，其它键名 Electron 不一定认 */
function normalizeKey(raw: string): string | null {
  const k = raw.trim()
  if (/^[0-9]$/.test(k)) return k
  if (/^[a-zA-Z]$/.test(k)) return k.toUpperCase()
  const f = /^f(\d{1,2})$/i.exec(k)
  if (f) {
    const n = Number(f[1])
    if (n >= 1 && n <= 24) return `F${n}`
  }
  return null
}

export interface AcceleratorParseResult {
  ok: boolean
  /** 规范化后的 Electron accelerator */
  accelerator?: string
  reason?: string
}

/**
 * 把渲染层录到的按键组合规范化为 Electron accelerator。
 * 规则：必须有 CommandOrControl 或 Alt（单独的 Shift 不算，
 * 因为 Shift+数字/字母是要用来输入符号的），主键只能是字母/数字/F 键。
 */
export function parseAccelerator(input: string): AcceleratorParseResult {
  if (typeof input !== 'string' || !input.trim()) {
    return { ok: false, reason: '按键组合不能为空' }
  }
  const parts = input
    .split('+')
    .map((s) => s.trim())
    .filter(Boolean)
  if (parts.length === 0) return { ok: false, reason: '按键组合不能为空' }

  let hasCmd = false
  let hasAlt = false
  let hasShift = false
  const rest: string[] = []

  for (const p of parts) {
    const low = p.toLowerCase()
    if (CMD_ALIASES.has(low)) hasCmd = true
    else if (low === 'alt' || low === 'option') hasAlt = true
    else if (low === 'shift') hasShift = true
    else rest.push(p)
  }

  if (rest.length === 0) return { ok: false, reason: '请再按一个字母、数字或 F1-F12 键' }
  if (rest.length > 1) return { ok: false, reason: '只能有一个主键' }

  const key = normalizeKey(rest[0])
  if (!key) return { ok: false, reason: '主键只支持字母、数字和 F1-F12' }
  if (!hasCmd && !hasAlt) {
    return { ok: false, reason: '必须带上 Ctrl（mac 为 Cmd）或 Alt' }
  }

  const out: string[] = []
  if (hasCmd) out.push('CommandOrControl')
  if (hasAlt) out.push('Alt')
  if (hasShift) out.push('Shift')
  out.push(key)
  const accelerator = out.join('+')

  if (HARD_RESERVED.has(accelerator)) {
    return { ok: false, reason: `${acceleratorLabel(accelerator)} 是系统保留组合，不能占用` }
  }
  return { ok: true, accelerator }
}

/** 平台化展示：Windows 输出 Ctrl+Shift+1，mac 输出 ⌘⇧1 */
export function acceleratorLabel(accelerator: string): string {
  const isMac = process.platform === 'darwin'
  const parts = accelerator.split('+').map((p) => {
    if (p === 'CommandOrControl') return isMac ? '⌘' : 'Ctrl'
    if (p === 'Alt') return isMac ? '⌥' : 'Alt'
    if (p === 'Shift') return isMac ? '⇧' : 'Shift'
    return p
  })
  return parts.join(isMac ? '' : '+')
}

// ————————————————————————————————————————
// 注册
// ————————————————————————————————————————

/** 当前已成功注册的 accelerator，卸载时只解绑自己注册的 */
let registered: string[] = []
/** 上一次注册失败的 accelerator */
let lastFailed: string[] = []
let started = false

export interface RefreshResult {
  total: number
  failed: string[]
}

/** 按当前配置重新注册；可重复调用 */
export function refreshHotkeys(): RefreshResult {
  if (!started) return { total: 0, failed: [] }

  for (const acc of registered) {
    try {
      globalShortcut.unregister(acc)
    } catch {
      /* 已失效则忽略 */
    }
  }
  registered = []
  lastFailed = []

  const bindings = readHotkeys().filter((b) => b.enabled)
  for (const b of bindings) {
    if (registered.includes(b.accelerator)) continue
    let ok = false
    try {
      ok = globalShortcut.register(b.accelerator, () => {
        void fireHotkey(b.accelerator)
      })
    } catch (e) {
      mwarn(TAG, `注册 ${b.accelerator} 抛异常:`, e)
    }
    if (ok) {
      registered.push(b.accelerator)
    } else {
      lastFailed.push(b.accelerator)
      mwarn(TAG, `快捷键 ${b.accelerator} 注册失败，可能被其它程序占用`)
    }
  }

  mlog(TAG, `快捷键注册完成：成功 ${registered.length} / 失败 ${lastFailed.length}`)
  return { total: registered.length, failed: [...lastFailed] }
}

/** app ready 后调用一次 */
export function startHotkeys(): RefreshResult {
  started = true
  return refreshHotkeys()
}

/** 应用退出前解绑（Electron 自己也会清，这里显式做一遍便于日志排查） */
export function stopHotkeys(): void {
  for (const acc of registered) {
    try {
      globalShortcut.unregister(acc)
    } catch {
      /* ignore */
    }
  }
  registered = []
  lastFailed = []
  started = false
}

// ————————————————————————————————————————
// 触发
// ————————————————————————————————————————

function notifyFired(
  accelerator: string,
  binding: QuickPhraseHotkeyBinding | undefined,
  title: string,
  ok: boolean,
  error?: string
): void {
  sendToRenderer(QUICK_PHRASE_IPC.HOTKEY_FIRED, {
    accelerator,
    label: acceleratorLabel(accelerator),
    groupId: binding?.groupId ?? '',
    itemId: binding?.itemId ?? '',
    title,
    ok,
    error
  })
}

async function fireHotkey(accelerator: string): Promise<void> {
  const binding = findHotkey(accelerator)
  if (!binding) {
    notifyFired(accelerator, undefined, '', false, '该快捷键没有绑定')
    return
  }

  try {
    const dir = resolveDataDir()
    if (!dir) throw new Error('尚未选择数据目录')

    const pair: QuickPhraseLoadedGroup = await loadGroup(binding.groupId)
    const item = pair.groupFile.items.find((i) => i.id === binding.itemId)
    if (!item) throw new Error('绑定的短语已被删除')

    const ctx: TemplateRenderContext = { now: new Date(), clipboard: '' }
    if (hasClipboardPlaceholder(item.content)) {
      try {
        ctx.clipboard = clipboard.readText()
      } catch {
        // 读不到就保留占位符，不静默置空
        ctx.clipboard = '{clipboard}'
      }
    }
    clipboard.writeText(renderTemplate(item.content, ctx))

    await reportStats([
      {
        groupId: binding.groupId,
        itemId: binding.itemId,
        copyDelta: 1,
        lastCopiedAt: new Date().toISOString()
      }
    ])

    mlog(TAG, `${accelerator} 触发，已复制「${item.title}」`)
    notifyFired(accelerator, binding, item.title, true)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    merror(TAG, `${accelerator} 触发失败: ${msg}`)
    notifyFired(accelerator, binding, '', false, msg)
  }
}

// ————————————————————————————————————————
// 列表（给管理 UI）
// ————————————————————————————————————————

export async function buildHotkeyViews(): Promise<QuickPhraseHotkeyListData> {
  const bindings = readHotkeys()

  const nameMap = new Map<string, string>()
  try {
    const { groups } = await listGroups()
    for (const g of groups) nameMap.set(g.id, g.name)
  } catch {
    // 未初始化数据目录时拿不到分组名，不阻塞列表
  }

  const pairCache = new Map<string, QuickPhraseLoadedGroup | null>()
  const views: QuickPhraseHotkeyView[] = []

  for (const b of bindings) {
    let itemTitle = ''
    let exists = false

    if (nameMap.has(b.groupId)) {
      if (!pairCache.has(b.groupId)) {
        const pair = await loadGroup(b.groupId).catch(() => null)
        pairCache.set(b.groupId, pair)
      }
      const pair = pairCache.get(b.groupId) ?? null
      const found = pair?.groupFile.items.find((i) => i.id === b.itemId)
      if (found) {
        itemTitle = found.title
        exists = true
      }
    }

    views.push({
      accelerator: b.accelerator,
      label: acceleratorLabel(b.accelerator),
      groupId: b.groupId,
      itemId: b.itemId,
      groupName: nameMap.get(b.groupId) ?? '',
      itemTitle,
      exists,
      enabled: b.enabled,
      registered: b.enabled && registered.includes(b.accelerator),
      updatedAt: b.updatedAt
    })
  }

  // 同一分组的排一起，再按按键字面序；失效分组（拿不到名字的）沉到最后
  views.sort((a, b) => {
    if (a.groupName !== b.groupName) {
      if (!a.groupName) return 1
      if (!b.groupName) return -1
      return a.groupName.localeCompare(b.groupName, 'zh-CN')
    }
    return a.label.localeCompare(b.label)
  })

  return { bindings: views, failed: [...lastFailed] }
}
