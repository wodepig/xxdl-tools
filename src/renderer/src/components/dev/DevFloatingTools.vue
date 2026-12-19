<script setup lang="ts">
/**
 * 开发模式专属悬浮工具条：
 *  1. 选择页面元素，选中后读取并复制它的 SFC 源码位置；
 *  2. 快捷复制当前路由页面组件的源文件相对路径。
 *
 * 由 App.vue 仅在 import.meta.env.DEV 时动态加载，不会进入生产界面。
 */
import { onBeforeUnmount, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useToast } from '../../composables/useToast'
import { resolveCurrentPageSource } from '../../dev/pageSource'
import { DEV_ELEMENT_SOURCE_ATTR } from '../../../../shared/dev-source'

interface HighlightBox {
  left: number
  top: number
  width: number
  height: number
}

interface HoverInfo {
  box: HighlightBox
  label: string
}

interface SelectedSource {
  location: string
  label: string
}

type CopiedTarget = 'page' | 'element'

const OWN_UI_SELECTOR = '[data-dev-tools-ui]'

const route = useRoute()
const { notify } = useToast()

const picking = ref(false)
const hovered = ref<HoverInfo | null>(null)
const copying = ref(false)
const copiedTarget = ref<CopiedTarget | null>(null)
const selectedSource = ref<SelectedSource | null>(null)

let listenersAttached = false
let rafId = 0
let pointerX = 0
let pointerY = 0
let copiedTimer: number | null = null

function isOwnUi(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(OWN_UI_SELECTOR) !== null
}

function elementUnderPointer(x: number, y: number): Element | null {
  // 高亮层和提示层都是 pointer-events:none，elementFromPoint 会穿透到真实页面元素
  return document.elementFromPoint(x, y)
}

function describeElement(element: Element): string {
  let label = element.tagName.toLowerCase()
  if (element.id) label += `#${element.id}`
  const classes =
    typeof element.className === 'string'
      ? element.className.trim().split(/\s+/).filter(Boolean)
      : []
  if (classes.length) label += `.${classes.slice(0, 2).join('.')}`
  return label
}

/** 读取模板编译时注入的 `文件:行:列`；没有标记时向前找最近的已标记祖先。 */
function sourceLocationForElement(element: Element | null): string | null {
  const host = element?.closest(`[${DEV_ELEMENT_SOURCE_ATTR}]`)
  const location = host?.getAttribute(DEV_ELEMENT_SOURCE_ATTR)
  return location && location.trim() ? location : null
}

function flashCopied(target: CopiedTarget): void {
  copiedTarget.value = target
  if (copiedTimer !== null) window.clearTimeout(copiedTimer)
  copiedTimer = window.setTimeout(() => {
    copiedTarget.value = null
    copiedTimer = null
  }, 1800)
}

function updateHover(element: Element | null): void {
  if (!picking.value || !element || isOwnUi(element)) {
    hovered.value = null
    return
  }
  const rect = element.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) {
    hovered.value = null
    return
  }
  hovered.value = {
    box: {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height
    },
    label: describeElement(element)
  }
}

function scheduleHoverRefresh(): void {
  if (!picking.value || rafId) return
  rafId = window.requestAnimationFrame(() => {
    rafId = 0
    if (!picking.value) return
    updateHover(elementUnderPointer(pointerX, pointerY))
  })
}

function onPointerMove(event: PointerEvent): void {
  if (!picking.value) return
  pointerX = event.clientX
  pointerY = event.clientY
  updateHover(
    event.target instanceof Element ? event.target : elementUnderPointer(pointerX, pointerY)
  )
}

function swallowEvent(event: Event): void {
  event.stopImmediatePropagation()
}

function onPointerDown(event: PointerEvent): void {
  if (!picking.value || isOwnUi(event.target)) return
  swallowEvent(event)
  if (event.button === 1) event.preventDefault()
}

function onMouseDown(event: MouseEvent): void {
  if (!picking.value || isOwnUi(event.target)) return
  // 阻止焦点转移和文本选区；不会阻止随后的 click，click 由 onClick 处理
  event.preventDefault()
  swallowEvent(event)
}

function onPointerUp(event: PointerEvent): void {
  if (!picking.value || isOwnUi(event.target)) return
  swallowEvent(event)
}

function onMouseUp(event: MouseEvent): void {
  if (!picking.value || isOwnUi(event.target)) return
  swallowEvent(event)
}

function onDoubleClick(event: MouseEvent): void {
  if (!picking.value || isOwnUi(event.target)) return
  event.preventDefault()
  swallowEvent(event)
}

function onAuxClick(event: MouseEvent): void {
  if (!picking.value || isOwnUi(event.target)) return
  event.preventDefault()
  swallowEvent(event)
}

function onDragStart(event: DragEvent): void {
  if (!picking.value || isOwnUi(event.target)) return
  event.preventDefault()
  swallowEvent(event)
}

function onContextMenu(event: MouseEvent): void {
  if (!picking.value || isOwnUi(event.target)) return
  event.preventDefault()
  swallowEvent(event)
  stopPicking()
}

function onKeyDown(event: KeyboardEvent): void {
  if (!picking.value || event.key !== 'Escape') return
  event.preventDefault()
  swallowEvent(event)
  stopPicking()
}

function onViewportChange(): void {
  if (!picking.value) return
  scheduleHoverRefresh()
}

function attachListeners(): void {
  if (listenersAttached) return
  listenersAttached = true
  window.addEventListener('pointermove', onPointerMove, true)
  window.addEventListener('pointerdown', onPointerDown, true)
  window.addEventListener('mousedown', onMouseDown, true)
  window.addEventListener('pointerup', onPointerUp, true)
  window.addEventListener('mouseup', onMouseUp, true)
  window.addEventListener('click', onClick, true)
  window.addEventListener('dblclick', onDoubleClick, true)
  window.addEventListener('auxclick', onAuxClick, true)
  window.addEventListener('dragstart', onDragStart, true)
  window.addEventListener('contextmenu', onContextMenu, true)
  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('scroll', onViewportChange, true)
  window.addEventListener('resize', onViewportChange, true)
}

function detachListeners(): void {
  if (!listenersAttached) return
  listenersAttached = false
  window.removeEventListener('pointermove', onPointerMove, true)
  window.removeEventListener('pointerdown', onPointerDown, true)
  window.removeEventListener('mousedown', onMouseDown, true)
  window.removeEventListener('pointerup', onPointerUp, true)
  window.removeEventListener('mouseup', onMouseUp, true)
  window.removeEventListener('click', onClick, true)
  window.removeEventListener('dblclick', onDoubleClick, true)
  window.removeEventListener('auxclick', onAuxClick, true)
  window.removeEventListener('dragstart', onDragStart, true)
  window.removeEventListener('contextmenu', onContextMenu, true)
  window.removeEventListener('keydown', onKeyDown, true)
  window.removeEventListener('scroll', onViewportChange, true)
  window.removeEventListener('resize', onViewportChange, true)
}

function stopPicking(): void {
  if (!picking.value) return
  picking.value = false
  hovered.value = null
  detachListeners()
  if (rafId) {
    window.cancelAnimationFrame(rafId)
    rafId = 0
  }
}

function startPicking(): void {
  picking.value = true
  hovered.value = null
  attachListeners()
}

function togglePicking(): void {
  if (picking.value) stopPicking()
  else startPicking()
}

function onClick(event: MouseEvent): void {
  if (!picking.value || isOwnUi(event.target)) return
  event.preventDefault()
  swallowEvent(event)
  if (event.button !== 0) return
  const target = elementUnderPointer(event.clientX, event.clientY)
  if (!target) return
  // 在遮罩移除前读取元素上的开发标记，供选点后的源码位置复制使用
  const location = sourceLocationForElement(target)
  selectedSource.value = location ? { location, label: describeElement(target) } : null
  stopPicking()
  if (location) {
    notify('已选中元素，可复制对应源码位置', 'success', 2400)
  } else {
    notify('已选中元素，但没有找到对应的源码位置', 'info', 3000)
  }
}

function copySelectedSource(): void {
  const source = selectedSource.value
  if (!source) return
  try {
    if (!window.api.copyText(source.location)) {
      throw new Error('clipboard write returned false')
    }
    notify(`已复制元素源码位置：${source.location}`, 'success', 3200)
    flashCopied('element')
  } catch (error) {
    console.warn('[devtools] 复制元素源码位置失败:', error)
    notify('复制元素源码位置失败，请查看控制台', 'error')
  }
}

function clearSelectedSource(): void {
  selectedSource.value = null
  if (copiedTarget.value === 'element') copiedTarget.value = null
}

async function copyPageSource(): Promise<void> {
  if (copying.value) return
  copying.value = true
  // 点击瞬间拍一份路由快照：即使异步导入期间用户切了页，也复制点击当时那一页
  const matched = [...route.matched]
  try {
    const file = await resolveCurrentPageSource(matched)
    if (!file) {
      notify('无法确定当前页面的源文件', 'error')
      return
    }
    if (!window.api.copyText(file)) {
      throw new Error('clipboard write returned false')
    }
    notify(`已复制页面源文件：${file}`, 'success', 3200)
    flashCopied('page')
  } catch (error) {
    console.warn('[devtools] 复制页面源文件失败:', error)
    notify('复制当前页面源文件失败，请查看控制台', 'error')
  } finally {
    copying.value = false
  }
}

watch(
  () => route.fullPath,
  () => {
    stopPicking()
    selectedSource.value = null
    if (copiedTarget.value === 'element') copiedTarget.value = null
  }
)

onBeforeUnmount(() => {
  stopPicking()
  if (copiedTimer !== null) window.clearTimeout(copiedTimer)
  copiedTimer = null
})
</script>

<template>
  <Teleport to="body">
    <div v-if="picking" class="dev-picker-layer" data-dev-tools-ui aria-hidden="true">
      <div
        v-if="hovered"
        class="dev-picker-box"
        :style="{
          left: `${hovered.box.left}px`,
          top: `${hovered.box.top}px`,
          width: `${hovered.box.width}px`,
          height: `${hovered.box.height}px`
        }"
      >
        <div class="dev-picker-tip" :class="{ 'is-top': hovered.box.top < 30 }">
          {{ hovered.label }}
        </div>
      </div>
      <div class="dev-picker-hint">点击元素获取源码位置 · Esc / 右键取消</div>
    </div>

    <div class="dev-dock-layer" data-dev-tools-ui>
      <div v-if="selectedSource && !picking" class="dev-selection">
        <button
          type="button"
          class="dev-selection-copy"
          :title="`复制源码位置：${selectedSource.location}`"
          aria-label="复制所选元素的源码位置"
          @click="copySelectedSource"
        >
          <span class="dev-selection-label">{{ selectedSource.label }}</span>
          <span class="dev-selection-path">{{ selectedSource.location }}</span>
          <UIcon
            :name="
              copiedTarget === 'element' ? 'i-heroicons-check' : 'i-heroicons-clipboard-document'
            "
            :size="15"
            class="shrink-0"
          />
        </button>
        <button
          type="button"
          class="dev-selection-close"
          title="清除所选元素"
          aria-label="清除所选元素"
          @click="clearSelectedSource"
        >
          <UIcon name="i-heroicons-x-mark" :size="14" />
        </button>
      </div>

      <div class="dev-dock" aria-label="开发工具">
        <span class="dev-dock-badge">DEV</span>
        <button
          type="button"
          class="dev-dock-btn"
          :class="{ 'is-active': picking }"
          :aria-pressed="picking"
          :title="picking ? '取消元素选择（Esc）' : '选择页面元素并获取源码位置'"
          aria-label="选择页面元素"
          @click="togglePicking"
        >
          <UIcon name="i-heroicons-cursor-arrow-ripple" :size="18" />
        </button>
        <button
          type="button"
          class="dev-dock-btn"
          :class="{ 'is-done': copiedTarget === 'page' }"
          :disabled="copying"
          title="复制当前页面源文件路径"
          aria-label="复制当前页面源文件"
          @click="copyPageSource"
        >
          <UIcon
            :name="copiedTarget === 'page' ? 'i-heroicons-check' : 'i-heroicons-clipboard-document'"
            :size="18"
          />
        </button>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.dev-dock-layer {
  position: fixed;
  right: 16px;
  bottom: 88px;
  z-index: 9500;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  pointer-events: none;
  user-select: none;
  font-family: ui-sans-serif, system-ui, sans-serif;
}

.dev-dock {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 4px 5px 4px 9px;
  border-radius: 999px;
  color: #f3f4f6;
  background: rgba(17, 24, 39, 0.94);
  box-shadow:
    0 8px 24px rgba(0, 0, 0, 0.24),
    inset 0 0 0 1px rgba(255, 255, 255, 0.08);
  backdrop-filter: blur(8px);
  user-select: none;
  pointer-events: auto;
}

.dev-selection {
  display: flex;
  max-width: min(620px, calc(100vw - 32px));
  overflow: hidden;
  border-radius: 10px;
  color: #e5e7eb;
  background: rgba(17, 24, 39, 0.94);
  box-shadow:
    0 8px 24px rgba(0, 0, 0, 0.24),
    inset 0 0 0 1px rgba(255, 255, 255, 0.08);
  backdrop-filter: blur(8px);
  pointer-events: auto;
}

.dev-selection-copy {
  display: flex;
  min-width: 0;
  max-width: 100%;
  align-items: center;
  gap: 6px;
  padding: 6px 8px 6px 10px;
  border: 0;
  color: inherit;
  background: transparent;
  cursor: pointer;
  font-size: 11px;
  line-height: 1.5;
  text-align: left;
}

.dev-selection-copy:hover {
  background: rgba(255, 255, 255, 0.08);
}

.dev-selection-copy:focus-visible,
.dev-selection-close:focus-visible {
  outline: 2px solid #34d399;
  outline-offset: -2px;
}

.dev-selection-label {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 40%;
  overflow: hidden;
  color: #a7f3d0;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dev-selection-path {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dev-selection-close {
  display: inline-flex;
  flex: none;
  width: 28px;
  align-items: center;
  justify-content: center;
  border: 0;
  border-left: 1px solid rgba(255, 255, 255, 0.12);
  color: #9ca3af;
  background: transparent;
  cursor: pointer;
}

.dev-selection-close:hover {
  color: #ffffff;
  background: rgba(255, 255, 255, 0.08);
}

.dev-dock-badge {
  padding-right: 2px;
  color: #6ee7b7;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
}

.dev-dock-btn {
  display: inline-flex;
  width: 30px;
  height: 30px;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 999px;
  color: #e5e7eb;
  background: transparent;
  cursor: pointer;
  transition:
    background-color 0.15s ease,
    color 0.15s ease;
}

.dev-dock-btn:hover {
  color: #ffffff;
  background: rgba(255, 255, 255, 0.12);
}

.dev-dock-btn:focus-visible {
  outline: 2px solid #34d399;
  outline-offset: 2px;
}

.dev-dock-btn.is-active {
  color: #ffffff;
  background: #059669;
}

.dev-dock-btn.is-done {
  color: #6ee7b7;
}

.dev-dock-btn:disabled {
  opacity: 0.6;
  cursor: wait;
}

.dev-picker-layer {
  position: fixed;
  inset: 0;
  z-index: 9000;
  pointer-events: none;
}

.dev-picker-box {
  position: fixed;
  box-sizing: border-box;
  border: 2px solid #10b981;
  border-radius: 2px;
  background: rgba(16, 185, 129, 0.16);
  box-shadow: 0 0 0 1px rgba(6, 78, 59, 0.55);
  pointer-events: none;
}

.dev-picker-tip {
  position: absolute;
  bottom: 100%;
  left: -2px;
  z-index: 1;
  max-width: min(60vw, 420px);
  margin-bottom: 4px;
  overflow: hidden;
  padding: 2px 7px;
  border-radius: 4px;
  color: #ecfdf5;
  background: #065f46;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  line-height: 1.5;
  text-overflow: ellipsis;
  white-space: nowrap;
  pointer-events: none;
}

.dev-picker-tip.is-top {
  top: 100%;
  bottom: auto;
  margin-top: 4px;
  margin-bottom: 0;
}

.dev-picker-hint {
  position: fixed;
  top: 16px;
  left: 50%;
  transform: translateX(-50%);
  padding: 6px 14px;
  border-radius: 999px;
  color: #f9fafb;
  background: rgba(17, 24, 39, 0.92);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.2);
  font-size: 12px;
  line-height: 1.5;
  white-space: nowrap;
  pointer-events: none;
}
</style>
