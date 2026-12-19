import { computed, reactive } from 'vue'

/** 分栏 id 不再限定为 left/right，任意正整数栏都可按 id 操作。 */
export type ToolPaneId = string

export interface ToolPaneState {
  id: ToolPaneId
  tabs: string[]
  activeToolId: string | null
  /** flexGrow 权重；分栏宽度可拖拽调整并持久化 */
  weight: number
}

export interface ToolWorkspaceState {
  panes: ToolPaneState[]
  focusedPaneId: ToolPaneId
  /** pane-N 的下一可用序号；已持久化，避免刷新后重建的 pane id 冲突 */
  nextPaneSeq: number
}

const STORAGE_KEY = 'xxdl-tools:tool-workspace:v2'
const LEGACY_STORAGE_KEY = 'xxdl-tools:tool-workspace:v1'

interface LegacyPaneState {
  tabs?: unknown
  activeToolId?: unknown
}

interface LegacyWorkspaceState {
  mode?: unknown
  left?: LegacyPaneState
  right?: LegacyPaneState
  focusedPane?: unknown
  splitRatio?: unknown
}

function emptyPane(id: ToolPaneId, weight = 1): ToolPaneState {
  return { id, tabs: [], activeToolId: null, weight }
}

function defaultState(): ToolWorkspaceState {
  return {
    panes: [emptyPane('pane-1')],
    focusedPaneId: 'pane-1',
    nextPaneSeq: 2
  }
}

function validTabs(list: unknown, enabled: Set<string>): string[] {
  if (!Array.isArray(list)) return []
  const out: string[] = []
  for (const id of list) {
    if (typeof id === 'string' && enabled.has(id) && !out.includes(id)) out.push(id)
  }
  return out
}

function positiveWeight(value: unknown, fallback = 1): number {
  const n = typeof value === 'number' ? value : Number.NaN
  return Number.isFinite(n) && n > 0 ? n : fallback
}

function nextSeqValue(panes: unknown, rawNext: unknown): number {
  let max = 1
  if (Array.isArray(panes)) {
    for (const pane of panes) {
      const id = (pane as { id?: unknown } | null)?.id
      if (typeof id !== 'string') continue
      const matched = /^pane-(\d+)$/.exec(id)
      if (matched) max = Math.max(max, Number(matched[1]) + 1)
    }
  }
  const n = typeof rawNext === 'number' ? Math.floor(rawNext) : 1
  return Number.isFinite(n) && n > 1 ? Math.max(max, n) : max
}

function allocatePaneId(used: Set<string>, seqRef: { value: number }): string {
  let id: string
  do {
    id = `pane-${seqRef.value++}`
  } while (used.has(id))
  return id
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function useToolWorkspaceStoreInternal() {
  const state = reactive<ToolWorkspaceState>(defaultState())
  let ready = false

  const allToolIds = computed(() => {
    const out: string[] = []
    for (const pane of state.panes) {
      for (const id of pane.tabs) {
        if (!out.includes(id)) out.push(id)
      }
    }
    return out
  })
  const focusedPane = computed(
    () => state.panes.find((pane) => pane.id === state.focusedPaneId) ?? state.panes[0] ?? null
  )
  const focusedActive = computed(() => focusedPane.value?.activeToolId ?? null)

  function persist(): void {
    if (!ready) return
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch {
      // localStorage 不可用时只保留内存状态
    }
  }

  function findPane(paneId: ToolPaneId): ToolPaneState | undefined {
    return state.panes.find((pane) => pane.id === paneId)
  }

  function allocatePaneIdInState(): string {
    const used = new Set(state.panes.map((pane) => pane.id))
    return allocatePaneId(used, {
      get value() {
        return state.nextPaneSeq
      },
      set value(v: number) {
        state.nextPaneSeq = v
      }
    })
  }

  /**
   * 状态规范化：
   * - 至少保留一个 pane；多 pane 时清掉空 pane
   * - 同一 pane 的标签去重；active/focus 指向有效项
   * - 权重必须为正数并归一化到总和 1，避免移除分栏后右侧留下空白
   */
  function normalize(): void {
    const used = new Set<string>()
    state.panes = state.panes.filter((pane) => {
      if (!pane || typeof pane.id !== 'string' || !pane.id || used.has(pane.id)) return false
      used.add(pane.id)
      return true
    })
    if (!state.panes.length) {
      const fresh = defaultState()
      state.panes = fresh.panes
      state.focusedPaneId = fresh.focusedPaneId
      state.nextPaneSeq = Math.max(state.nextPaneSeq, fresh.nextPaneSeq)
    }

    for (const pane of state.panes) {
      pane.tabs = [...new Set(pane.tabs)]
      if (!pane.activeToolId || !pane.tabs.includes(pane.activeToolId)) {
        pane.activeToolId = pane.tabs[0] ?? null
      }
      pane.weight = positiveWeight(pane.weight, 1)
    }

    if (state.panes.length > 1) {
      const nonEmpty = state.panes.filter((pane) => pane.tabs.length > 0)
      state.panes = nonEmpty.length ? nonEmpty : [state.panes[0]]
    }
    const totalWeight = state.panes.reduce((sum, pane) => sum + pane.weight, 0)
    if (totalWeight > 0) {
      for (const pane of state.panes) pane.weight /= totalWeight
    }

    if (!state.panes.some((pane) => pane.id === state.focusedPaneId)) {
      state.focusedPaneId = state.panes[0].id
    }
    const seq = nextSeqValue(state.panes, state.nextPaneSeq)
    if (seq > state.nextPaneSeq) state.nextPaneSeq = seq
  }

  /** v2 数据校验；返回 false 表示结构不可用，应由调用方回退到旧数据/默认值 */
  function restoreV2(raw: string, enabled: Set<string>): boolean {
    const parsed = JSON.parse(raw) as Partial<ToolWorkspaceState>
    if (!Array.isArray(parsed.panes)) return false
    const seqRef = { value: nextSeqValue(parsed.panes, parsed.nextPaneSeq) }
    const used = new Set<string>()
    const panes: ToolPaneState[] = []
    for (const rawPane of parsed.panes) {
      if (!rawPane || typeof rawPane !== 'object') continue
      const pane = rawPane as Partial<ToolPaneState>
      let id = typeof pane.id === 'string' ? pane.id : ''
      if (!id || used.has(id)) id = allocatePaneId(used, seqRef)
      used.add(id)
      const tabs = validTabs(pane.tabs, enabled)
      const active =
        typeof pane.activeToolId === 'string' && tabs.includes(pane.activeToolId)
          ? pane.activeToolId
          : (tabs[0] ?? null)
      panes.push({
        id,
        tabs,
        activeToolId: active,
        weight: positiveWeight(pane.weight, 1)
      })
    }
    state.panes = panes.length ? panes : defaultState().panes
    state.focusedPaneId =
      typeof parsed.focusedPaneId === 'string' && panes.some((p) => p.id === parsed.focusedPaneId)
        ? parsed.focusedPaneId
        : state.panes[0].id
    state.nextPaneSeq = Math.max(seqRef.value, nextSeqValue(state.panes, state.nextPaneSeq))
    return true
  }

  /** 旧版 v1（mode + left/right + splitRatio）一次性迁移到通用 pane 模型 */
  function restoreLegacy(raw: string, enabled: Set<string>): boolean {
    const old = JSON.parse(raw) as LegacyWorkspaceState
    const left = old.left && typeof old.left === 'object' ? old.left : {}
    const right = old.right && typeof old.right === 'object' ? old.right : {}
    const leftTabs = validTabs(left.tabs, enabled)
    const rightTabs = validTabs(right.tabs, enabled)
    const leftActive =
      typeof left.activeToolId === 'string' && leftTabs.includes(left.activeToolId)
        ? left.activeToolId
        : (leftTabs[0] ?? null)
    const rightActive =
      typeof right.activeToolId === 'string' && rightTabs.includes(right.activeToolId)
        ? right.activeToolId
        : (rightTabs[0] ?? null)
    const seqRef = { value: nextSeqValue([], undefined) }
    const used = new Set<string>()

    if (old.mode === 'split') {
      const ratio =
        typeof old.splitRatio === 'number' && Number.isFinite(old.splitRatio)
          ? Math.min(0.72, Math.max(0.28, old.splitRatio))
          : 0.5
      const panes: ToolPaneState[] = []
      let leftId = ''
      let rightId = ''
      if (leftTabs.length) {
        leftId = allocatePaneId(used, seqRef)
        used.add(leftId)
        panes.push({ id: leftId, tabs: leftTabs, activeToolId: leftActive, weight: ratio })
      }
      if (rightTabs.length) {
        rightId = allocatePaneId(used, seqRef)
        used.add(rightId)
        panes.push({
          id: rightId,
          tabs: rightTabs,
          activeToolId: rightActive,
          weight: 1 - ratio
        })
      }
      if (!panes.length) {
        Object.assign(state, defaultState())
      } else {
        state.panes = panes
        state.focusedPaneId =
          old.focusedPane === 'right' && rightId
            ? rightId
            : old.focusedPane === 'left' && leftId
              ? leftId
              : panes[0].id
        state.nextPaneSeq = seqRef.value
      }
    } else {
      const tabs = [...new Set([...leftTabs, ...rightTabs])]
      if (!tabs.length) {
        Object.assign(state, defaultState())
      } else {
        const id = allocatePaneId(used, seqRef)
        const active =
          old.focusedPane === 'right' && rightActive && tabs.includes(rightActive)
            ? rightActive
            : old.focusedPane === 'left' && leftActive && tabs.includes(leftActive)
              ? leftActive
              : (leftActive ?? rightActive ?? tabs[0])
        state.panes = [
          { id, tabs, activeToolId: tabs.includes(active) ? active : tabs[0], weight: 1 }
        ]
        state.focusedPaneId = id
        state.nextPaneSeq = seqRef.value
      }
    }
    return true
  }

  /** 从 localStorage 恢复并按当前启用工具清单校验；只执行一次 */
  function restore(enabledIds: string[]): void {
    if (ready) return
    const enabled = new Set(enabledIds)
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      let restored = false
      if (raw) restored = restoreV2(raw, enabled)
      if (!restored) {
        const legacy = localStorage.getItem(LEGACY_STORAGE_KEY)
        if (legacy) restored = restoreLegacy(legacy, enabled)
      }
      if (restored) localStorage.removeItem(LEGACY_STORAGE_KEY)
    } catch {
      Object.assign(state, defaultState())
    }
    normalize()
    ready = true
    persist()
  }

  /** 工具禁用/删除后清理所有栏的失效标签 */
  function prune(enabledIds: string[]): void {
    const enabled = new Set(enabledIds)
    for (const pane of state.panes) {
      pane.tabs = pane.tabs.filter((id) => enabled.has(id))
    }
    normalize()
    persist()
  }

  function activeOf(paneId: ToolPaneId): string | null {
    return findPane(paneId)?.activeToolId ?? null
  }

  function activate(paneId: ToolPaneId, toolId: string): void {
    const pane = findPane(paneId)
    if (!pane || !pane.tabs.includes(toolId)) return
    pane.activeToolId = toolId
    state.focusedPaneId = paneId
    persist()
  }

  /**
   * 路由/侧栏分类等“打开工具”入口：优先当前焦点栏，再找其它已打开该工具的栏，
   * 最后才追加到焦点栏。显式点标签栏「新增」走 openInPane，可在目标栏创建独立副本。
   */
  function openTool(toolId: string): ToolPaneId {
    const current = focusedPane.value
    if (current?.tabs.includes(toolId)) {
      activate(current.id, toolId)
      return current.id
    }
    const existing = state.panes.find((pane) => pane.tabs.includes(toolId))
    if (existing) {
      activate(existing.id, toolId)
      return existing.id
    }
    const target = current ?? state.panes[0]
    target.tabs.push(toolId)
    target.activeToolId = toolId
    state.focusedPaneId = target.id
    persist()
    return target.id
  }

  /** 在指定 pane 新增/激活标签（允许同一工具已在其它 pane 中出现） */
  function openInPane(paneId: ToolPaneId, toolId: string): boolean {
    const pane = findPane(paneId)
    if (!pane) return false
    if (!pane.tabs.includes(toolId)) pane.tabs.push(toolId)
    pane.activeToolId = toolId
    state.focusedPaneId = paneId
    persist()
    return true
  }

  function focusPane(paneId: ToolPaneId): void {
    if (!findPane(paneId)) return
    if (state.focusedPaneId === paneId) return
    state.focusedPaneId = paneId
    persist()
  }

  /** 关闭单个标签；返回关闭后的焦点 active（可能为 null） */
  function closeTool(paneId: ToolPaneId, toolId: string): string | null {
    const pane = findPane(paneId)
    if (!pane) return focusedActive.value
    const idx = pane.tabs.indexOf(toolId)
    if (idx < 0) return focusedActive.value

    const paneIndex = state.panes.findIndex((item) => item.id === paneId)
    const wasFocused = state.focusedPaneId === paneId
    pane.tabs.splice(idx, 1)
    if (pane.activeToolId === toolId) {
      pane.activeToolId = pane.tabs[Math.min(idx, pane.tabs.length - 1)] ?? null
    }
    if (!pane.tabs.length && state.panes.length > 1 && wasFocused) {
      const neighbor = state.panes[paneIndex - 1] ?? state.panes[paneIndex + 1]
      if (neighbor && neighbor.id !== paneId) state.focusedPaneId = neighbor.id
    }
    normalize()
    persist()
    return focusedActive.value
  }

  /** 关闭当前 pane 中除 keepToolId 之外的全部标签，并把 keepToolId 设为 active */
  function closeOthers(paneId: ToolPaneId, keepToolId: string): string | null {
    const pane = findPane(paneId)
    if (!pane || !pane.tabs.includes(keepToolId)) return focusedActive.value
    pane.tabs = [keepToolId]
    pane.activeToolId = keepToolId
    state.focusedPaneId = paneId
    persist()
    return keepToolId
  }

  /** 关闭当前 pane 的全部标签；其它 pane 不受影响 */
  function closeAll(paneId: ToolPaneId): string | null {
    const pane = findPane(paneId)
    if (!pane) return focusedActive.value
    const paneIndex = state.panes.findIndex((item) => item.id === paneId)
    const wasFocused = state.focusedPaneId === paneId
    pane.tabs = []
    pane.activeToolId = null
    if (wasFocused && state.panes.length > 1) {
      const neighbor = state.panes[paneIndex - 1] ?? state.panes[paneIndex + 1]
      if (neighbor && neighbor.id !== paneId) state.focusedPaneId = neighbor.id
    }
    normalize()
    persist()
    return focusedActive.value
  }

  /**
   * 把所点标签复制到其所在 pane 紧邻右侧的新 pane。
   * 新 pane 只包含该标签；源/新 pane 平分原权重，其它 pane 宽度不变。
   */
  function splitRight(paneId: ToolPaneId, toolId: string): ToolPaneId | null {
    const index = state.panes.findIndex((pane) => pane.id === paneId)
    if (index < 0) return null
    const source = state.panes[index]
    if (!source.tabs.includes(toolId)) return null

    const newPaneId = allocatePaneIdInState()
    const half = positiveWeight(source.weight, 1) / 2
    source.weight = half
    const nextPane: ToolPaneState = {
      id: newPaneId,
      tabs: [toolId],
      activeToolId: toolId,
      weight: half
    }
    state.panes.splice(index + 1, 0, nextPane)
    state.focusedPaneId = newPaneId
    persist()
    return newPaneId
  }

  /** 更新若干 pane 的 flex 权重（用于拖拽分隔条） */
  function setPaneWeights(weights: Record<ToolPaneId, number>): void {
    let changed = false
    for (const [paneId, weight] of Object.entries(weights)) {
      const pane = findPane(paneId)
      if (!pane || !Number.isFinite(weight) || weight <= 0) continue
      if (pane.weight !== weight) {
        pane.weight = weight
        changed = true
      }
    }
    if (changed) persist()
  }

  return {
    state,
    allToolIds,
    focusedActive,
    focusedPane,
    restore,
    prune,
    activeOf,
    activate,
    openTool,
    openInPane,
    focusPane,
    closeTool,
    closeOthers,
    closeAll,
    splitRight,
    setPaneWeights
  }
}

let instance: ReturnType<typeof useToolWorkspaceStoreInternal> | null = null

export function useToolWorkspaceStore(): ReturnType<typeof useToolWorkspaceStoreInternal> {
  if (!instance) instance = useToolWorkspaceStoreInternal()
  return instance
}
