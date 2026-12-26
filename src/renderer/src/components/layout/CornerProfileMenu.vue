<script setup lang="ts">
/**
 * 左下角统一入口：头像点击后向上展开悬浮菜单。
 * 五个固定入口（4 个设置页面 + 个人资料）与最下方主题/固定/收起操作栏。
 */
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useSettingsStore } from '../../stores/settingsStore'
import { initialsOf } from '../../utils/avatar'
import { CORNER_MENU_ITEMS, type CornerMenuItem } from './cornerMenuConfig'
import ProfileDialog from './ProfileDialog.vue'
import { MENU_PAGE_NAVIGATE } from '../../composables/layout/menuPageMemory'

withDefaults(
  defineProps<{
    variant?: 'sidebar' | 'corner'
    compact?: boolean
    collapsed?: boolean
  }>(),
  { variant: 'sidebar', compact: false, collapsed: false }
)
const emit = defineEmits<{ toggleCollapse: [] }>()

const route = useRoute()
const router = useRouter()
const settingsStore = useSettingsStore()
const navigateMenu = inject(MENU_PAGE_NAVIGATE, null)
const open = ref(false)
const profileOpen = ref(false)
const avatarBroken = ref(false)
const triggerRef = ref<HTMLButtonElement | null>(null)
const panelRef = ref<HTMLElement | null>(null)
const anchor = ref({ left: 0, top: 0, right: 0, bottom: 0 })

const profile = computed(() => settingsStore.profile.value)
const avatarText = computed(() => initialsOf(profile.value.displayName))
const themeIcon = computed(() => {
  const mode = settingsStore.theme.value
  if (mode === 'dark') return 'i-heroicons-sun'
  if (mode === 'system') return 'i-heroicons-computer-desktop'
  return 'i-heroicons-moon'
})
const themeLabel = computed(() => {
  const mode = settingsStore.theme.value
  if (mode === 'dark') return '深色'
  if (mode === 'system') return '系统'
  return '浅色'
})
const themeTitle = computed(() => `切换主题（当前：${themeLabel.value}）`)
const pinned = computed(() => settingsStore.sidebarPinned.value)
const pinTitle = computed(() =>
  pinned.value ? '已固定，点击工具不自动收起' : '未固定，点击工具自动收起'
)
watch(
  () => profile.value.avatar,
  () => (avatarBroken.value = false)
)

const panelStyle = computed(() => {
  if (!open.value) return {}
  const width = 252
  const gap = 8
  const viewportW = window.innerWidth
  const viewportH = window.innerHeight
  const left = Math.min(Math.max(8, anchor.value.left), Math.max(8, viewportW - width - 8))
  const bottom = Math.max(8, viewportH - anchor.value.top + gap)
  const maxHeight = Math.max(200, viewportH - bottom - 8)
  return {
    left: `${left}px`,
    bottom: `${bottom}px`,
    width: `${width}px`,
    maxHeight: `${maxHeight}px`
  }
})

function openMenu(): void {
  const trigger = triggerRef.value
  if (!trigger) return
  const rect = trigger.getBoundingClientRect()
  anchor.value = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
  open.value = true
  void nextTick(() => {
    panelRef.value?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
  })
}
function closeMenu(restoreFocus = false): void {
  if (!open.value) return
  open.value = false
  if (restoreFocus) void nextTick(() => triggerRef.value?.focus())
}
function toggleMenu(): void {
  if (open.value) closeMenu(true)
  else openMenu()
}
function onDocumentPointerDown(event: PointerEvent): void {
  if (!open.value) return
  const target = event.target as Node | null
  if (target && (triggerRef.value?.contains(target) || panelRef.value?.contains(target))) return
  closeMenu()
}
function onDocumentKeyDown(event: KeyboardEvent): void {
  if (open.value && event.key === 'Escape') {
    event.preventDefault()
    closeMenu(true)
  }
}
function focusables(): HTMLElement[] {
  return Array.from(panelRef.value?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])
}
function onPanelKeyDown(event: KeyboardEvent): void {
  const items = focusables()
  if (!items.length) return
  const current = items.indexOf(document.activeElement as HTMLElement)
  if (event.key === 'Tab') {
    const next = current + (event.shiftKey ? -1 : 1)
    if (next < 0 || next >= items.length) {
      event.preventDefault()
      items[(next + items.length) % items.length]?.focus()
    }
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const step = event.key === 'ArrowDown' ? 1 : -1
    items[(current + step + items.length) % items.length]?.focus()
  } else if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault()
    items[event.key === 'Home' ? 0 : items.length - 1]?.focus()
  }
}
function activateItem(item: CornerMenuItem): void {
  closeMenu()
  if (item.routeName) {
    if (navigateMenu) navigateMenu(item.id, item.routeName)
    else void router.push({ name: item.routeName })
  } else profileOpen.value = true
}
function toggleTheme(): void {
  void settingsStore.toggleTheme()
}
function togglePin(): void {
  settingsStore.toggleSidebarPin()
}
function toggleCollapse(): void {
  closeMenu()
  emit('toggleCollapse')
}
function isCurrent(item: CornerMenuItem): boolean {
  return !!item.routeName && route.name === item.routeName
}
watch(
  () => route.fullPath,
  () => closeMenu(false)
)
function onWindowBlur(): void {
  closeMenu(false)
}
function onWindowResize(): void {
  closeMenu(false)
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown, true)
  document.addEventListener('keydown', onDocumentKeyDown)
  window.addEventListener('blur', onWindowBlur)
  window.addEventListener('resize', onWindowResize)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown, true)
  document.removeEventListener('keydown', onDocumentKeyDown)
  window.removeEventListener('blur', onWindowBlur)
  window.removeEventListener('resize', onWindowResize)
})
</script>

<template>
  <div
    class="ds-corner-entry"
    :class="[`is-${variant}`, { 'is-compact': compact, 'is-open': open }]"
  >
    <button
      ref="triggerRef"
      class="ds-profile ds-corner-trigger"
      type="button"
      :title="open ? '收起个人与设置菜单' : '打开个人与设置菜单'"
      :aria-label="open ? '收起个人与设置菜单' : '打开个人与设置菜单'"
      aria-haspopup="menu"
      :aria-expanded="open"
      aria-controls="ds-corner-menu"
      @click.stop="toggleMenu"
    >
      <span class="ds-avatar" :class="{ 'has-image': !!profile.avatar && !avatarBroken }">
        <img
          v-if="profile.avatar && !avatarBroken"
          :src="profile.avatar"
          alt=""
          @error="avatarBroken = true"
        />
        <span v-else>{{ avatarText }}</span>
      </span>
      <span v-if="!compact" class="ds-side-meta min-w-0">
        <span class="n">{{ profile.displayName || '本地工作台' }}</span>
        <span class="e">{{ profile.signature || 'offline · local' }}</span>
      </span>
      <UIcon
        v-if="!compact"
        :name="open ? 'i-heroicons-chevron-down' : 'i-heroicons-chevron-up'"
        :size="13"
        class="ds-corner-caret"
      />
    </button>

    <Teleport to="body">
      <Transition name="ds-corner-pop">
        <div
          v-if="open"
          id="ds-corner-menu"
          ref="panelRef"
          class="ds-corner-menu"
          :style="panelStyle"
          role="menu"
          aria-label="个人与设置"
          @keydown="onPanelKeyDown"
        >
          <div class="ds-corner-menu-list">
            <button
              v-for="item in CORNER_MENU_ITEMS"
              :key="item.id"
              type="button"
              class="ds-corner-menu-item"
              :class="{ active: isCurrent(item) }"
              role="menuitem"
              :aria-current="isCurrent(item) ? 'page' : undefined"
              @click="activateItem(item)"
            >
              <UIcon :name="item.icon" :size="16" />
              <span>{{ item.label }}</span>
              <UIcon v-if="isCurrent(item)" name="i-heroicons-check" :size="13" class="ml-auto" />
            </button>
          </div>
          <div class="ds-corner-actions" role="group" aria-label="快速操作">
            <button
              type="button"
              class="ds-corner-action"
              :title="themeTitle"
              :aria-label="themeTitle"
              @click="toggleTheme"
            >
              <UIcon :name="themeIcon" :size="15" />
              <span>{{ themeLabel }}</span>
            </button>
            <button
              type="button"
              class="ds-corner-action"
              :class="{ active: pinned }"
              :title="pinTitle"
              :aria-label="pinTitle"
              :aria-pressed="pinned"
              @click="togglePin"
            >
              <UIcon
                :name="pinned ? 'i-heroicons-lock-closed' : 'i-heroicons-lock-open'"
                :size="15"
              />
              <span>{{ pinned ? '已固定' : '固定' }}</span>
            </button>
            <button
              type="button"
              class="ds-corner-action"
              :title="collapsed ? '展开菜单栏' : '收起菜单栏'"
              :aria-label="collapsed ? '展开菜单栏' : '收起菜单栏'"
              @click="toggleCollapse"
            >
              <UIcon
                :name="
                  collapsed ? 'i-heroicons-chevron-double-right' : 'i-heroicons-chevron-double-left'
                "
                :size="15"
              />
              <span>{{ collapsed ? '展开' : '收起' }}</span>
            </button>
          </div>
        </div>
      </Transition>
    </Teleport>
    <ProfileDialog :open="profileOpen" @close="profileOpen = false" />
  </div>
</template>
