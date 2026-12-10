import { computed, reactive } from 'vue'

export type ToolPaneId = 'left' | 'right'
export type ToolWorkspaceMode = 'tabs' | 'split'

export interface ToolPaneState {
  tabs: string[]
  activeToolId: string | null
}

export interface ToolWorkspaceState {
  mode: ToolWorkspaceMode
  left: ToolPaneState
  right: ToolPaneState
  focusedPane: ToolPaneId
  splitRatio: number
}

const STORAGE_KEY = 'xxdl-tools:tool-workspace:v1'
const MIN_RATIO = 0.28
const MAX_RATIO = 0.72

function emptyPane(): ToolPaneState {
  return { tabs: [], activeToolId: null }
}
function defaultState(): ToolWorkspaceState {
  return {
    mode: 'tabs',
    left: emptyPane(),
    right: emptyPane(),
    focusedPane: 'left',
    splitRatio: 0.5
  }
}

function uniqueValid(list: unknown, enabled: Set<string>): string[] {
  if (!Array.isArray(list)) return []
  const out: string[] = []
  for (const id of list) {
    if (typeof id === 'string' && enabled.has(id) && !out.includes(id)) out.push(id)
  }
  return out
}

function normalizePane(raw: unknown, enabled: Set<string>): ToolPaneState {
  if (!raw || typeof raw !== 'object') return emptyPane()
  const r = raw as { tabs?: unknown; activeToolId?: unknown }
  const tabs = uniqueValid(r.tabs, enabled)
  const active =
    typeof r.activeToolId === 'string' && tabs.includes(r.activeToolId)
      ? r.activeToolId
      : (tabs[0] ?? null)
  return { tabs, activeToolId: active }
}

function clampRatio(v: unknown): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : 0.5
  return Math.min(MAX_RATIO, Math.max(MIN_RATIO, n))
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function useToolWorkspaceStoreInternal() {
  const state = reactive<ToolWorkspaceState>(defaultState())
  let ready = false

  const allToolIds = computed(() => {
    const out: string[] = []
    for (const id of [...state.left.tabs, ...state.right.tabs]) {
      if (!out.includes(id)) out.push(id)
    }
    return out
  })
  const focusedActive = computed(() => state[state.focusedPane].activeToolId)
  const rightTabCount = computed(() => state.right.tabs.length)

  function persist(): void {
    if (!ready) return
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch {
      // localStorage 不可用时只保留内存状态
    }
  }

  function normalize(): void {
    // 去重：同一工具只允许在一个栏；保留左栏优先
    const seen = new Set(state.left.tabs)
    state.right.tabs = state.right.tabs.filter((id) => {
      if (seen.has(id)) return false
      seen.add(id)
      return true
    })
    for (const pane of [state.left, state.right] as ToolPaneState[]) {
      if (!pane.activeToolId || !pane.tabs.includes(pane.activeToolId)) {
        pane.activeToolId = pane.tabs[0] ?? null
      }
    }
    if (state.mode === 'tabs' && state.focusedPane === 'right') state.focusedPane = 'left'
    // 标签页模式下左栏为空但右栏有内容：切分栏，避免恢复后空白
    if (state.mode === 'tabs' && !state.left.tabs.length && state.right.tabs.length) {
      state.mode = 'split'
      state.focusedPane = 'right'
    }
  }

  /** 从 localStorage 恢复并按当前启用工具清单校验；只执行一次 */
  function restore(enabledIds: string[]): void {
    if (ready) return
    const enabled = new Set(enabledIds)
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ToolWorkspaceState>
        state.mode = parsed.mode === 'split' ? 'split' : 'tabs'
        state.left = normalizePane(parsed.left, enabled)
        state.right = normalizePane(parsed.right, enabled)
        state.focusedPane = parsed.focusedPane === 'right' ? 'right' : 'left'
        state.splitRatio = clampRatio(parsed.splitRatio)
      }
    } catch {
      Object.assign(state, defaultState())
    }
    normalize()
    ready = true
    persist()
  }

  /** 工具禁用/删除后清理标签 */
  function prune(enabledIds: string[]): void {
    const enabled = new Set(enabledIds)
    state.left.tabs = state.left.tabs.filter((id) => enabled.has(id))
    state.right.tabs = state.right.tabs.filter((id) => enabled.has(id))
    normalize()
    persist()
  }

  function paneOf(toolId: string): ToolPaneId | null {
    if (state.left.tabs.includes(toolId)) return 'left'
    if (state.right.tabs.includes(toolId)) return 'right'
    return null
  }

  function activeOf(pane: ToolPaneId): string | null {
    return state[pane].activeToolId
  }

  function activate(pane: ToolPaneId, toolId: string): void {
    const target = state[pane]
    if (!target.tabs.includes(toolId)) return
    target.activeToolId = toolId
    state.focusedPane = pane
    // 右栏在标签页模式下不可见，激活右栏标签时自动切分栏
    if (pane === 'right' && state.mode === 'tabs') state.mode = 'split'
    persist()
  }

  /** 打开/激活工具；返回它所在栏 */
  function openTool(toolId: string): ToolPaneId {
    const existing = paneOf(toolId)
    if (existing) {
      activate(existing, toolId)
      return existing
    }
    const targetPane: ToolPaneId =
      state.mode === 'split' ? state.focusedPane : 'left'
    const target = state[targetPane]
    target.tabs.push(toolId)
    target.activeToolId = toolId
    state.focusedPane = targetPane
    persist()
    return targetPane
  }

  function focusPane(pane: ToolPaneId): void {
    if (pane === 'right' && state.mode === 'tabs') return
    state.focusedPane = pane
    persist()
  }

  /** 关闭标签；返回关闭后焦点栏的 active（可能为 null） */
  function closeTool(pane: ToolPaneId, toolId: string): string | null {
    const target = state[pane]
    const idx = target.tabs.indexOf(toolId)
    if (idx < 0) return focusedActive.value
    target.tabs.splice(idx, 1)
    if (target.activeToolId === toolId) {
      target.activeToolId = target.tabs[Math.min(idx, target.tabs.length - 1)] ?? null
    }
    if (!target.tabs.length && state.focusedPane === pane) {
      const other: ToolPaneId = pane === 'left' ? 'right' : 'left'
      if (state[other].tabs.length) state.focusedPane = other
    }
    normalize()
    persist()
    return focusedActive.value
  }

  /** 切换布局；tabs 模式左栏为空时拒绝并保持分栏 */
  function setMode(mode: ToolWorkspaceMode): boolean {
    if (mode === 'tabs') {
      if (!state.left.tabs.length && state.right.tabs.length) return false
      state.mode = 'tabs'
      state.focusedPane = 'left'
    } else {
      state.mode = 'split'
      // 分栏后默认把焦点放右栏，方便紧接着从侧栏打开第二个工具
      state.focusedPane = 'right'
    }
    persist()
    return true
  }

  function setSplitRatio(v: number): void {
    state.splitRatio = clampRatio(v)
    persist()
  }

  function resetSplitRatio(): void {
    state.splitRatio = 0.5
    persist()
  }

  return {
    state,
    allToolIds,
    focusedActive,
    rightTabCount,
    restore,
    prune,
    paneOf,
    activeOf,
    activate,
    openTool,
    focusPane,
    closeTool,
    setMode,
    setSplitRatio,
    resetSplitRatio
  }
}

let instance: ReturnType<typeof useToolWorkspaceStoreInternal> | null = null

export function useToolWorkspaceStore(): ReturnType<typeof useToolWorkspaceStoreInternal> {
  if (!instance) instance = useToolWorkspaceStoreInternal()
  return instance
}
