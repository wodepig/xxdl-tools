<script setup lang="ts">
/**
 * 工具工作区：通用多分栏。每个 pane 有独立标签栏、焦点、可拖拽宽度；
 * 「向右分割」由标签右键菜单触发，不设最大分栏数量。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useWorkbenchStore } from '../../../stores/workbenchStore'
import { useToolWorkspaceStore } from '../../../stores/toolWorkspaceStore'
import {
  usePageActive,
  usePageLifecycle
} from '../../../composables/layout/usePageLifecycle'
import type { ToolPaneId } from '../../../stores/toolWorkspaceStore'
import ToolPane from './ToolPane.vue'
import ToolPicker from './ToolPicker.vue'
import ContextMenu from '../../common/ContextMenu.vue'

interface PickerAnchor {
  left: number
  right: number
  top: number
  bottom: number
  width: number
  height: number
}

interface TabMenuState {
  paneId: ToolPaneId
  toolId: string
  x: number
  y: number
}

const SPLITTER_WIDTH = 5

const route = useRoute()
const router = useRouter()
const workbench = useWorkbenchStore()
const workspace = useToolWorkspaceStore()
const pageActive = usePageActive()

const ready = ref(false)
const bodyRef = ref<HTMLElement | null>(null)
/** 侧栏分类点击后打开的右侧工具列表 */
const pickerCategory = ref<string | null>(null)
/** 标签栏「新增」打开的锚定工具弹层 */
const addPicker = ref<{ paneId: ToolPaneId; anchor: PickerAnchor } | null>(null)
/** 标签右键菜单目标 */
const tabMenu = ref<TabMenuState | null>(null)
const activeSplitter = ref<number | null>(null)

const panes = computed(() => workspace.state.panes)
const focusedPaneId = computed(() => workspace.state.focusedPaneId)
const enabledIds = computed(() =>
  workbench.tools.value.filter((t) => t.enabled).map((t) => t.toolId)
)

const tabMenuItems = computed(() => {
  const menu = tabMenu.value
  if (!menu) return []
  const pane = workspace.state.panes.find((item) => item.id === menu.paneId)
  const onlyOne = !pane || pane.tabs.length <= 1
  return [
    { key: 'close-others', label: '关闭其他', icon: 'i-heroicons-x-mark', disabled: onlyOne },
    { key: 'close-all', label: '关闭所有', icon: 'i-heroicons-trash' },
    { key: 'split-right', label: '向右分割', icon: 'i-heroicons-view-columns' }
  ]
})

function refreshPanes(): void {
  void nextTick(() => window.dispatchEvent(new Event('resize')))
}

function routeTo(toolId: string | null): void {
  if (!toolId) {
    void router.push('/')
    return
  }
  if (route.name === 'tool' && String(route.params.id ?? '') === toolId) {
    // 工具未变但可能还带着分类选择器的 query；清理掉，避免面板残留
    if ('category' in route.query) {
      const q = { ...route.query }
      delete q.category
      void router.replace({ name: 'tool', params: route.params, query: q })
    }
    return
  }
  void router.replace({ name: 'tool', params: { id: toolId } })
}

function currentEnabled(toolId: string): boolean {
  return workbench.tools.value.some((t) => t.toolId === toolId && t.enabled)
}

async function syncFromRoute(): Promise<void> {
  const id = typeof route.params.id === 'string' ? route.params.id : ''
  if (!id) return
  await workbench.ensureLoaded()
  if (!currentEnabled(id)) {
    void router.replace('/')
    return
  }
  // 内部点标签/切焦点已同步好状态并回写 URL；路由回声不能再去“打开”而跳到另一个重复分栏
  if (workspace.focusedActive.value === id) return
  workspace.openTool(id)
  refreshPanes()
}

function activateTab(paneId: ToolPaneId, toolId: string): void {
  workspace.activate(paneId, toolId)
  routeTo(toolId)
  refreshPanes()
}

function closeTab(paneId: ToolPaneId, toolId: string): void {
  const next = workspace.closeTool(paneId, toolId)
  routeTo(next)
  refreshPanes()
}

function focusPane(paneId: ToolPaneId): void {
  workspace.focusPane(paneId)
  // 切换焦点栏时 URL 跟随该栏 active；空栏则保持当前 URL
  const active = workspace.activeOf(paneId)
  if (active) routeTo(active)
}

function anchorOf(el: HTMLElement): PickerAnchor {
  const rect = el.getBoundingClientRect()
  return {
    left: rect.left,
    right: rect.right,
    top: rect.top,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height
  }
}

function removeCategoryQuery(): void {
  if (route.name !== 'tool' || !('category' in route.query)) return
  const q = { ...route.query }
  delete q.category
  void router.replace({ name: 'tool', params: route.params, query: q })
}

function closeCategoryPicker(): void {
  pickerCategory.value = null
  removeCategoryQuery()
}

function openAddPicker(paneId: ToolPaneId, anchorEl: HTMLElement): void {
  tabMenu.value = null
  focusPane(paneId)
  // 同一时间只保留一个工具选择器
  pickerCategory.value = null
  removeCategoryQuery()
  addPicker.value = { paneId, anchor: anchorOf(anchorEl) }
}

function closeAddPicker(): void {
  addPicker.value = null
}

function selectAddTool(toolId: string): void {
  const target = addPicker.value
  addPicker.value = null
  if (!target) return
  if (!workspace.openInPane(target.paneId, toolId)) return
  routeTo(workspace.activeOf(target.paneId) ?? toolId)
  refreshPanes()
}

function openPicked(toolId: string): void {
  if (!currentEnabled(toolId)) return
  pickerCategory.value = null
  workspace.openTool(toolId)
  routeTo(workspace.focusedActive.value ?? toolId)
  refreshPanes()
}

function openTabMenu(paneId: ToolPaneId, payload: { toolId: string; x: number; y: number }): void {
  addPicker.value = null
  tabMenu.value = { paneId, toolId: payload.toolId, x: payload.x, y: payload.y }
}

function onTabMenuSelect(key: string): void {
  const menu = tabMenu.value
  if (!menu) return
  const { paneId, toolId } = menu
  if (key === 'close-others') {
    const active = workspace.closeOthers(paneId, toolId)
    routeTo(active)
    refreshPanes()
    return
  }
  if (key === 'close-all') {
    const next = workspace.closeAll(paneId)
    routeTo(next)
    refreshPanes()
    return
  }
  if (key === 'split-right') {
    const newPaneId = workspace.splitRight(paneId, toolId)
    if (!newPaneId) return
    routeTo(workspace.activeOf(newPaneId) ?? toolId)
    refreshPanes()
  }
}

let endSplitDrag: (() => void) | null = null

function onSplitterDown(ev: PointerEvent, index: number): void {
  if (ev.button !== 0) return
  const left = panes.value[index]
  const right = panes.value[index + 1]
  if (!left || !right) return
  const rect = bodyRef.value?.getBoundingClientRect()
  if (!rect || rect.width <= 0) return
  ev.preventDefault()
  endSplitDrag?.()

  const availableWidth = Math.max(
    1,
    rect.width - Math.max(0, panes.value.length - 1) * SPLITTER_WIDTH
  )
  const totalWeight = panes.value.reduce((sum, pane) => sum + pane.weight, 0)
  const weightPerPx = totalWeight / availableWidth
  const sum = left.weight + right.weight
  const minWeight = Math.min(24 * weightPerPx, sum / 2)
  const startX = ev.clientX
  const startLeft = left.weight

  activeSplitter.value = index
  document.body.classList.add('tw-resizing')

  const onMove = (event: PointerEvent): void => {
    const nextLeft = Math.max(
      minWeight,
      Math.min(sum - minWeight, startLeft + (event.clientX - startX) * weightPerPx)
    )
    workspace.setPaneWeights({ [left.id]: nextLeft, [right.id]: sum - nextLeft })
  }
  const finish = (): void => {
    document.removeEventListener('pointermove', onMove)
    document.removeEventListener('pointerup', finish)
    document.removeEventListener('pointercancel', finish)
    document.body.classList.remove('tw-resizing')
    activeSplitter.value = null
    endSplitDrag = null
    refreshPanes()
  }
  endSplitDrag = finish
  document.addEventListener('pointermove', onMove)
  document.addEventListener('pointerup', finish)
  document.addEventListener('pointercancel', finish)
}

function resetSplitter(index: number): void {
  const left = panes.value[index]
  const right = panes.value[index + 1]
  if (!left || !right) return
  const average = (left.weight + right.weight) / 2
  workspace.setPaneWeights({ [left.id]: average, [right.id]: average })
  refreshPanes()
}

watch(
  () => route.query.category,
  (v) => {
    if (!pageActive.value) return
    const category = typeof v === 'string' && v ? v : null
    pickerCategory.value = category
    if (category) {
      addPicker.value = null
      tabMenu.value = null
    }
  },
  { immediate: true }
)

let stopRouteWatch: (() => void) | null = null

onMounted(async () => {
  await workbench.ensureLoaded()
  workspace.restore(enabledIds.value)
  ready.value = true
  await syncFromRoute()
  stopRouteWatch = watch(
    () => route.params.id,
    () => {
    if (ready.value && pageActive.value) void syncFromRoute()
    }
  )
  watch(enabledIds, (ids) => {
    if (!ready.value) return
    workspace.prune(ids)
    const next = workspace.focusedActive.value
    if (pageActive.value) {
      if (next) routeTo(next)
      else if (!workspace.allToolIds.value.length) routeTo(null)
    }
    // 清理后可能移除空 pane，关闭对应工具弹层
    if (addPicker.value && !workspace.state.panes.some((p) => p.id === addPicker.value?.paneId)) {
      addPicker.value = null
    }
    refreshPanes()
  })
})

usePageLifecycle({
  onActivate: () => {
    if (!ready.value) return
    workspace.prune(enabledIds.value)
    void syncFromRoute()
    refreshPanes()
  }
})

onBeforeUnmount(() => {
  stopRouteWatch?.()
  stopRouteWatch = null
  endSplitDrag?.()
})
</script>

<template>
  <div class="tw-workspace" :class="{ 'is-multi': panes.length > 1 }">
    <div ref="bodyRef" class="tw-panes">
      <template v-for="(pane, index) in panes" :key="pane.id">
        <ToolPane
          :pane-id="pane.id"
          :pane-index="index"
          :tabs="pane.tabs"
          :active-id="pane.activeToolId"
          :focused="panes.length > 1 && focusedPaneId === pane.id"
          :style="{ flexGrow: pane.weight, flexShrink: 1, flexBasis: '0%' }"
          @activate="(id) => activateTab(pane.id, id)"
          @close="(id) => closeTab(pane.id, id)"
          @focus="focusPane(pane.id)"
          @add="(anchor) => openAddPicker(pane.id, anchor)"
          @tab-menu="(payload) => openTabMenu(pane.id, payload)"
        />
        <div
          v-if="index < panes.length - 1"
          :key="`splitter-${pane.id}`"
          class="tw-splitter"
          :class="{ 'is-dragging': activeSplitter === index }"
          role="separator"
          aria-orientation="vertical"
          :aria-label="`第 ${index + 1} 与第 ${index + 2} 栏之间的分隔条`"
          title="拖动调整相邻两栏宽度，双击恢复等宽"
          @pointerdown="(ev) => onSplitterDown(ev, index)"
          @dblclick="resetSplitter(index)"
        />
      </template>
    </div>

    <ToolPicker
      v-if="addPicker || pickerCategory"
      :key="addPicker ? `add-${addPicker.paneId}` : `category-${pickerCategory}`"
      :category="addPicker ? null : pickerCategory"
      :placement="addPicker ? 'popover' : 'panel'"
      :anchor-rect="addPicker?.anchor ?? null"
      :open-tool-ids="workspace.allToolIds.value"
      @select="addPicker ? selectAddTool($event) : openPicked($event)"
      @close="addPicker ? closeAddPicker() : closeCategoryPicker()"
    />

    <ContextMenu
      :open="!!tabMenu"
      :x="tabMenu?.x ?? 0"
      :y="tabMenu?.y ?? 0"
      :items="tabMenuItems"
      @select="onTabMenuSelect"
      @close="tabMenu = null"
    />
  </div>
</template>
