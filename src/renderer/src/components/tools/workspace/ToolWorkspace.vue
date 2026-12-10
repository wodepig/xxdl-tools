<script setup lang="ts">
/**
 * 工具工作区：标签页模式 / 双栏模式。
 * 两栏都保持挂载（右栏在标签页模式仅 v-show 隐藏），切换布局不销毁工具实例。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useWorkbenchStore } from '../../../stores/workbenchStore'
import { useToolWorkspaceStore } from '../../../stores/toolWorkspaceStore'
import type { ToolPaneId, ToolWorkspaceMode } from '../../../stores/toolWorkspaceStore'
import { useToast } from '../../../composables/useToast'
import ToolPane from './ToolPane.vue'
import ToolPicker from './ToolPicker.vue'

const route = useRoute()
const router = useRouter()
const workbench = useWorkbenchStore()
const workspace = useToolWorkspaceStore()
const { notify } = useToast()

const ready = ref(false)
const bodyRef = ref<HTMLElement | null>(null)
const leftRef = ref<InstanceType<typeof ToolPane> | null>(null)
const rightRef = ref<InstanceType<typeof ToolPane> | null>(null)
const dragRatio = ref<number | null>(null)
/** 侧栏分类点击后打开的右侧工具列表 */
const pickerCategory = ref<string | null>(null)

const split = computed(() => workspace.state.mode === 'split')
const left = computed(() => workspace.state.left)
const right = computed(() => workspace.state.right)
const focusedPane = computed(() => workspace.state.focusedPane)
const rightTabCount = computed(() => workspace.rightTabCount.value)
const enabledIds = computed(() =>
  workbench.tools.value.filter((t) => t.enabled).map((t) => t.toolId)
)
const displayRatio = computed(() => dragRatio.value ?? workspace.state.splitRatio)
const leftStyle = computed(() =>
  split.value ? { flexBasis: `calc(${displayRatio.value * 100}% - 3px)` } : { flexBasis: '100%' }
)

function clampRatio(v: number): number {
  return Math.min(0.72, Math.max(0.28, v))
}

function refreshPanes(): void {
  void nextTick(() => {
    leftRef.value?.refresh()
    rightRef.value?.refresh()
    window.dispatchEvent(new Event('resize'))
  })
}

function routeTo(toolId: string | null): void {
  if (!toolId) {
    void router.push('/')
    return
  }
  if (route.name === 'tool' && String(route.params.id ?? '') === toolId) return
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
  workspace.openTool(id)
  refreshPanes()
}

function activateTab(pane: ToolPaneId, toolId: string): void {
  workspace.activate(pane, toolId)
  routeTo(toolId)
  refreshPanes()
}

function closeTab(pane: ToolPaneId, toolId: string): void {
  const next = workspace.closeTool(pane, toolId)
  routeTo(next)
  refreshPanes()
}

function focusPane(pane: ToolPaneId): void {
  if (pane === 'right' && !split.value) return
  workspace.focusPane(pane)
  // 切换焦点栏时 URL 跟随该栏 active；右栏为空则保持当前 URL
  const active = workspace.activeOf(pane)
  if (active) routeTo(active)
}

function setMode(mode: ToolWorkspaceMode): void {
  if (!workspace.setMode(mode)) {
    notify('左栏没有标签，无法切换到标签页模式', 'info')
    return
  }
  const active = workspace.focusedActive.value ?? workspace.activeOf('left')
  routeTo(active)
  refreshPanes()
}

function onSplitterDown(ev: PointerEvent): void {
  if (!split.value) return
  ev.preventDefault()
  document.body.classList.add('tw-resizing')
  const onMove = (e: PointerEvent): void => {
    const rect = bodyRef.value?.getBoundingClientRect()
    if (!rect || !rect.width) return
    dragRatio.value = clampRatio((e.clientX - rect.left) / rect.width)
  }
  const onUp = (): void => {
    document.body.classList.remove('tw-resizing')
    if (dragRatio.value !== null) workspace.setSplitRatio(dragRatio.value)
    dragRatio.value = null
    document.removeEventListener('pointermove', onMove)
    document.removeEventListener('pointerup', onUp)
    refreshPanes()
  }
  document.addEventListener('pointermove', onMove)
  document.addEventListener('pointerup', onUp, { once: true })
}

function resetSplitter(): void {
  workspace.resetSplitRatio()
  dragRatio.value = null
  refreshPanes()
}

function closePicker(): void {
  const q = { ...route.query }
  delete q.category
  void router.replace({ name: 'tool', params: route.params, query: q })
}

function openPicked(toolId: string): void {
  // 不带 category query：路由参数变化后上面的 watch 自动关闭选择面板
  void router.push({ name: 'tool', params: { id: toolId } })
}

watch(
  () => route.query.category,
  (v) => {
    pickerCategory.value = typeof v === 'string' && v ? v : null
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
      if (ready.value) void syncFromRoute()
    }
  )
  watch(enabledIds, (ids) => {
    if (!ready.value) return
    workspace.prune(ids)
    const next = workspace.focusedActive.value
    if (next) routeTo(next)
    else if (!workspace.allToolIds.value.length) routeTo(null)
    refreshPanes()
  })
})

onBeforeUnmount(() => {
  stopRouteWatch?.()
  stopRouteWatch = null
})
</script>

<template>
  <div class="tw-workspace" :class="{ 'is-split': split }">
    <div class="tw-topbar">
      <span class="tw-topbar-label">
        工具工作区
        <span class="tw-count">{{ workspace.allToolIds.value.length }} 个工具</span>
      </span>
      <div class="tw-modes" role="group" aria-label="工具布局">
        <button type="button" :class="{ active: !split }" title="标签页模式" @click="setMode('tabs')">
          <UIcon name="i-heroicons-rectangle-stack" :size="14" />标签页
        </button>
        <button type="button" :class="{ active: split }" title="左右分栏" @click="setMode('split')">
          <UIcon name="i-heroicons-view-columns" :size="14" />分栏
          <span v-if="!split && rightTabCount" class="tw-badge">{{ rightTabCount }}</span>
        </button>
      </div>
    </div>

    <div ref="bodyRef" class="tw-panes">
      <ToolPane
        ref="leftRef"
        class="tw-pane-left"
        pane="left"
        :tabs="left.tabs"
        :active-id="left.activeToolId"
        :focused="split && focusedPane === 'left'"
        :style="leftStyle"
        @activate="(id) => activateTab('left', id)"
        @close="(id) => closeTab('left', id)"
        @focus="focusPane('left')"
      />
      <div
        v-if="split"
        class="tw-splitter"
        role="separator"
        aria-orientation="vertical"
        title="拖动调整左右宽度，双击恢复 50%"
        @pointerdown="onSplitterDown"
        @dblclick="resetSplitter"
      />
      <ToolPane
        v-show="split"
        ref="rightRef"
        class="tw-pane-right"
        pane="right"
        :tabs="right.tabs"
        :active-id="right.activeToolId"
        :focused="split && focusedPane === 'right'"
        @activate="(id) => activateTab('right', id)"
        @close="(id) => closeTab('right', id)"
        @focus="focusPane('right')"
      />
    </div>

    <ToolPicker
      v-if="pickerCategory"
      :category="pickerCategory"
      :open-tool-ids="workspace.allToolIds.value"
      @open="openPicked"
      @close="closePicker"
    />
  </div>
</template>
