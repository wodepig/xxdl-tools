<script setup lang="ts">
/**
 * 通用浮层右键菜单：body Teleport + fixed 定位，靠近视口边缘自动回折。
 * 菜单项只描述数据，具体动作由父组件监听 select 处理。
 */
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'

interface ContextMenuItem {
  key: string
  label: string
  icon?: string
  disabled?: boolean
  danger?: boolean
}

const props = defineProps<{
  open: boolean
  x: number
  y: number
  items: ContextMenuItem[]
}>()

const emit = defineEmits<{
  select: [key: string]
  close: []
}>()

const menuRef = ref<HTMLElement | null>(null)
const left = ref(0)
const top = ref(0)
let attached = false
let lastFocused: HTMLElement | null = null

function place(): void {
  const el = menuRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const padding = 8
  left.value = Math.max(padding, Math.min(props.x, window.innerWidth - rect.width - padding))
  top.value = Math.max(padding, Math.min(props.y, window.innerHeight - rect.height - padding))
}

function onPointerDown(event: PointerEvent): void {
  if (menuRef.value?.contains(event.target as Node)) return
  emit('close')
}
function onKeyDown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  event.preventDefault()
  event.stopPropagation()
  emit('close')
}
function onWindowChange(): void {
  emit('close')
}

function attach(): void {
  if (attached) return
  attached = true
  lastFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null
  window.addEventListener('pointerdown', onPointerDown, true)
  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('resize', onWindowChange)
  window.addEventListener('blur', onWindowChange)
  window.addEventListener('scroll', onWindowChange, true)
}
function detach(): void {
  if (!attached) return
  attached = false
  window.removeEventListener('pointerdown', onPointerDown, true)
  window.removeEventListener('keydown', onKeyDown, true)
  window.removeEventListener('resize', onWindowChange)
  window.removeEventListener('blur', onWindowChange)
  window.removeEventListener('scroll', onWindowChange, true)
  if (lastFocused?.isConnected) lastFocused.focus({ preventScroll: true })
  lastFocused = null
}

watch(
  () => props.open,
  async (open) => {
    if (open) {
      left.value = props.x
      top.value = props.y
      attach()
      await nextTick()
      place()
      menuRef.value?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    } else {
      detach()
    }
  },
  { immediate: true }
)

watch(
  () => [props.x, props.y],
  async () => {
    if (!props.open) return
    left.value = props.x
    top.value = props.y
    await nextTick()
    place()
  }
)

onBeforeUnmount(detach)

function onSelect(item: ContextMenuItem): void {
  if (item.disabled) return
  emit('select', item.key)
  emit('close')
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      ref="menuRef"
      class="app-context-menu"
      role="menu"
      :style="{ left: left + 'px', top: top + 'px' }"
      @contextmenu.prevent
    >
      <button
        v-for="item in items"
        :key="item.key"
        type="button"
        class="app-context-menu-item"
        :class="{ 'is-danger': item.danger, 'is-disabled': item.disabled }"
        role="menuitem"
        :disabled="item.disabled"
        @click="onSelect(item)"
      >
        <UIcon v-if="item.icon" :name="item.icon" :size="14" />
        <span>{{ item.label }}</span>
      </button>
    </div>
  </Teleport>
</template>

<style scoped>
.app-context-menu {
  position: fixed;
  z-index: 10000;
  display: flex;
  min-width: 150px;
  flex-direction: column;
  gap: 1px;
  padding: 5px;
  border: 1px solid var(--ds-line);
  border-radius: 10px;
  background: var(--ds-panel);
  box-shadow: 0 12px 32px rgba(16, 20, 28, 0.22);
}

.app-context-menu-item {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 8px;
  padding: 7px 9px;
  border: 0;
  border-radius: 6px;
  color: var(--ds-text-2);
  background: transparent;
  font: inherit;
  font-size: 12px;
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
}

.app-context-menu-item:hover:not(:disabled),
.app-context-menu-item:focus-visible {
  color: var(--ds-text);
  background: var(--ds-panel-2);
  outline: none;
}

.app-context-menu-item.is-danger {
  color: var(--ds-rose);
}

.app-context-menu-item.is-disabled {
  opacity: 0.45;
  cursor: default;
}
</style>
