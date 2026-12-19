<script setup lang="ts">
/**
 * 工作台侧栏 / 顶部横栏共用的导航内容。
 *
 * 数据真源仍是 workbenchStore.visibleMenuItems（menu_items 表）与
 * visibleCategories（menu_categories 表），布局由 app_settings 驱动；
 * 本组件只负责按 DevDesk 风格渲染，不新增任何数据或状态字段。
 */
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useWorkbenchStore } from '../../stores/workbenchStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useProjectStore } from '../../stores/projectStore'
import { WORKBENCH_MENU_GROUP_LABELS } from '../../../../shared/types/workbench-menu'
import type { WorkbenchMenuItem, WorkbenchMenuDensity } from '../../../../shared/types/workbench-menu'
import type { WorkbenchTool } from '../../../../shared/types/workbench'
import ProfileDialog from './ProfileDialog.vue'
import { initialsOf } from '../../utils/avatar'

interface Props {
  orientation?: 'vertical' | 'horizontal'
  density?: WorkbenchMenuDensity
  activeCategory?: string
  pinnedToolIds?: string[]
  /** 已收藏任务 id；任务标题 / 所属项目名从 projectStore 派生，不落菜单表 */
  pinnedTaskIds?: string[]
  activeToolId?: string
  showPinned?: boolean
  pinned?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  orientation: 'vertical',
  density: 'detailed',
  activeCategory: 'all',
  pinnedToolIds: () => [],
  pinnedTaskIds: () => [],
  activeToolId: '',
  showPinned: true,
  pinned: false
})

const emit = defineEmits<{
  /** query 供项目二级菜单区分同一 project 路由下的 view / tab */
  navigate: [routeName: string, query?: Record<string, string>]
  selectCategory: [category: string]
  openTool: [toolId: string]
  unpinTool: [toolId: string]
  /** 侧栏「已收藏任务」：下钻任务详情 / 取消收藏 */
  openTask: [taskId: string]
  unpinTask: [taskId: string]
  toggleCollapse: []
  togglePin: []
  toggleTheme: []
}>()

const route = useRoute()
const workbench = useWorkbenchStore()
const settingsStore = useSettingsStore()
const projectStore = useProjectStore()

const vertical = computed(() => props.orientation === 'vertical')
const iconsOnly = computed(() => props.density === 'icons')
const showLabel = computed(() => props.density !== 'icons')
const showCategoryBlock = computed(() => settingsStore.showToolCategories.value)

// ——— 左下角个人资料 ———
const profileOpen = ref(false)
const avatarBroken = ref(false)
const profile = computed(() => settingsStore.profile.value)
const avatarText = computed(() => initialsOf(profile.value.displayName))
const themeIcon = computed(() => {
  const mode = settingsStore.theme.value
  if (mode === 'dark') return 'i-heroicons-sun'
  if (mode === 'system') return 'i-heroicons-computer-desktop'
  return 'i-heroicons-moon'
})
watch(
  () => profile.value.avatar,
  () => {
    avatarBroken.value = false
  }
)

const menuItems = computed(() => workbench.visibleMenuItems.value)
const mainItems = computed(() =>
  menuItems.value
    .filter((m) => !m.parentId && m.group !== 'system')
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder)
)
const systemItems = computed(() =>
  menuItems.value
    .filter((m) => !m.parentId && m.group === 'system')
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder)
)
const childrenOf = (id: string): WorkbenchMenuItem[] =>
  menuItems.value.filter((m) => m.parentId === id).sort((a, b) => a.sortOrder - b.sortOrder)
const hasChildren = (m: WorkbenchMenuItem): boolean => childrenOf(m.id).length > 0

const categories = computed(() => [
  { id: 'all', label: '全部工具', icon: 'i-heroicons-squares-2x2' },
  ...workbench.visibleCategories.value.map((c) => ({
    id: c.code,
    label: c.label,
    icon: c.icon || 'i-heroicons-squares-2x2'
  }))
])

const pinnedTools = computed<WorkbenchTool[]>(() =>
  props.pinnedToolIds
    .map((id) => workbench.enabledTools.value.find((t) => t.toolId === id))
    .filter((t): t is WorkbenchTool => Boolean(t))
)

interface PinnedTaskRow {
  id: string
  title: string
  projectName: string
  /** 任务已不在当前视图（归档/回收站/已删除）：仍展示，供用户取消收藏 */
  missing: boolean
}
/** 已收藏任务只存 id，标题 / 项目名从单例 store 派生，避免与菜单表耦合 */
const pinnedTaskRows = computed<PinnedTaskRow[]>(() =>
  props.pinnedTaskIds.map((id) => {
    const t = projectStore.tasks.value.find((x) => x.id === id)
    if (!t) return { id, title: '任务已移出当前视图', projectName: '', missing: true }
    const p = t.projectId
      ? projectStore.projects.value.find((x) => x.id === t.projectId)
      : null
    return {
      id,
      title: t.title,
      projectName: p?.name ?? (t.projectId ? '未知项目' : '未绑定项目'),
      missing: false
    }
  })
)
/** 任务下钻在 tasks（?task=id）与 project（?project=pid&task=id）两种路由下都要高亮 */
const activeTaskId = computed(() =>
  (route.name === 'tasks' || route.name === 'project') && typeof route.query.task === 'string'
    ? route.query.task
    : ''
)

/** 项目页 URL 真源：view=active|archived|trash，tab=projects|assets */
const currentView = computed(() => String(route.query.view ?? 'active'))
const currentTab = computed(() => String(route.query.tab ?? 'projects'))
const inProjectDetail = computed(() => route.name === 'project' && !!route.query.project)

/**
 * 项目 4 个二级项共用 project 路由，必须按 routeQuery 比对 URL，
 * 否则 4 个会同时点亮；详情页下钻时不点亮任何二级项。
 */
function isActive(m: WorkbenchMenuItem): boolean {
  if (!m.routeName || m.routeName !== route.name) return false
  const q = m.routeQuery
  if (!q || !Object.keys(q).length) return true
  if (inProjectDetail.value) return false
  return Object.entries(q).every(([k, v]) => {
    const cur =
      k === 'view'
        ? currentView.value
        : k === 'tab'
          ? currentTab.value
          : String(route.query[k] ?? '')
    return cur === String(v)
  })
}
function isGroupActive(m: WorkbenchMenuItem): boolean {
  return isActive(m) || childrenOf(m.id).some((c) => isActive(c))
}

/**
 * 竖栏手风琴 / 横栏下拉。
 * 有自己路由的父项（如「项目」）点击只导航，子菜单由右侧箭头按钮显式展开；
 * 只有纯分组父项（如「设置」）才按当前命中的子菜单自动展开。
 */
const expanded = ref<Set<string>>(new Set())
const openDropdown = ref<string | null>(null)
const activeParentIds = computed<Set<string>>(() => {
  const ids = new Set<string>()
  for (const m of menuItems.value) {
    if (!m.parentId || !isActive(m)) continue
    const parent = menuItems.value.find((p) => p.id === m.parentId)
    if (parent && !parent.routeName) ids.add(parent.id)
  }
  return ids
})
watch(
  activeParentIds,
  (ids) => {
    if (!ids.size) return
    const next = new Set(expanded.value)
    let changed = false
    for (const id of ids) {
      if (!next.has(id)) {
        next.add(id)
        changed = true
      }
    }
    if (changed) expanded.value = next
  },
  { immediate: true }
)
watch(
  () => route.fullPath,
  () => {
    openDropdown.value = null
  }
)

function isSubmenuOpen(m: WorkbenchMenuItem): boolean {
  return vertical.value ? expanded.value.has(m.id) : openDropdown.value === m.id
}
function toggleSubmenu(m: WorkbenchMenuItem): void {
  if (m.disabled) return
  if (vertical.value) {
    const next = new Set(expanded.value)
    if (next.has(m.id)) next.delete(m.id)
    else next.add(m.id)
    expanded.value = next
    return
  }
  openDropdown.value = openDropdown.value === m.id ? null : m.id
}
function onMenuClick(m: WorkbenchMenuItem): void {
  if (m.disabled) return
  // 没有自身路由的父项（如设置）仍是分组开关
  if (hasChildren(m) && !m.routeName) {
    toggleSubmenu(m)
    return
  }
  openDropdown.value = null
  if (m.routeName) emit('navigate', m.routeName, m.routeQuery ?? undefined)
}
function onChildClick(child: WorkbenchMenuItem): void {
  if (child.disabled || !child.routeName) return
  openDropdown.value = null
  emit('navigate', child.routeName, child.routeQuery ?? undefined)
}
function itemClass(m: WorkbenchMenuItem): string {
  return isGroupActive(m) ? 'ds-nav-item active' : 'ds-nav-item'
}
</script>

<template>
  <div :class="vertical ? 'flex min-h-0 flex-1 flex-col gap-1.5' : 'flex min-w-0 items-center gap-1'">
    <!-- 主菜单 -->
    <template v-if="vertical">
      <div v-if="showLabel" class="ds-nav-label">{{ WORKBENCH_MENU_GROUP_LABELS.main }}</div>
      <div v-for="m in mainItems" :key="m.id" class="ds-nav-group">
        <div class="ds-nav-row">
          <button
            :class="[
              itemClass(m),
              iconsOnly ? '!w-full !justify-center !px-0' : '',
              showLabel && hasChildren(m) ? 'has-submenu-toggle' : ''
            ]"
            :title="m.label"
            :aria-label="m.label"
            :disabled="m.disabled"
            @click="onMenuClick(m)"
          >
            <UIcon :name="m.icon" class="ds-nav-ico" :size="17" />
            <span v-if="showLabel" class="ds-nav-text">{{ m.label }}</span>
            <span v-if="m.badge && showLabel" class="ds-nav-badge">{{ m.badge }}</span>
          </button>
          <button
            v-if="showLabel && hasChildren(m)"
            type="button"
            class="ds-nav-toggle"
            :class="{ 'is-open': isSubmenuOpen(m) }"
            :title="isSubmenuOpen(m) ? '收起二级菜单' : '展开二级菜单'"
            :aria-label="`${isSubmenuOpen(m) ? '收起' : '展开'}${m.label}二级菜单`"
            :aria-expanded="isSubmenuOpen(m)"
            @click.stop="toggleSubmenu(m)"
          >
            <UIcon
              :name="isSubmenuOpen(m) ? 'i-heroicons-chevron-down' : 'i-heroicons-chevron-right'"
              :size="13"
            />
          </button>
        </div>
        <div v-if="showLabel && hasChildren(m) && expanded.has(m.id)" class="ds-nav-children">
          <button
            v-for="c in childrenOf(m.id)"
            :key="c.id"
            class="ds-nav-child"
            :class="{ active: isActive(c) }"
            @click="onChildClick(c)"
          >
            <UIcon :name="c.icon" :size="14" />
            <span class="truncate">{{ c.label }}</span>
          </button>
        </div>
      </div>

      <div v-if="showLabel" class="ds-nav-label">{{ WORKBENCH_MENU_GROUP_LABELS.system }}</div>
      <div v-for="m in systemItems" :key="m.id" class="ds-nav-group">
        <div class="ds-nav-row">
          <button
            :class="[
              itemClass(m),
              iconsOnly ? '!w-full !justify-center !px-0' : '',
              showLabel && hasChildren(m) ? 'has-submenu-toggle' : ''
            ]"
            :title="m.label"
            :aria-label="m.label"
            @click="onMenuClick(m)"
          >
            <UIcon :name="m.icon" class="ds-nav-ico" :size="17" />
            <span v-if="showLabel" class="ds-nav-text">{{ m.label }}</span>
          </button>
          <button
            v-if="showLabel && hasChildren(m)"
            type="button"
            class="ds-nav-toggle"
            :class="{ 'is-open': isSubmenuOpen(m) }"
            :title="isSubmenuOpen(m) ? '收起二级菜单' : '展开二级菜单'"
            :aria-label="`${isSubmenuOpen(m) ? '收起' : '展开'}${m.label}二级菜单`"
            :aria-expanded="isSubmenuOpen(m)"
            @click.stop="toggleSubmenu(m)"
          >
            <UIcon
              :name="isSubmenuOpen(m) ? 'i-heroicons-chevron-down' : 'i-heroicons-chevron-right'"
              :size="13"
            />
          </button>
        </div>
        <div v-if="showLabel && hasChildren(m) && expanded.has(m.id)" class="ds-nav-children">
          <button
            v-for="c in childrenOf(m.id)"
            :key="c.id"
            class="ds-nav-child"
            :class="{ active: isActive(c) }"
            @click="onChildClick(c)"
          >
            <UIcon :name="c.icon" :size="14" />
            <span class="truncate">{{ c.label }}</span>
          </button>
        </div>
      </div>
    </template>

    <!-- 顶部横栏 / 悬浮条：一级菜单 + 下拉子菜单 -->
    <template v-else>
      <div v-for="m in [...mainItems, ...systemItems]" :key="m.id" class="ds-nav-row">
        <button
          class="ds-nav-item !w-auto"
          :class="[isGroupActive(m) ? 'active' : '', hasChildren(m) ? 'has-submenu-toggle' : '']"
          :disabled="m.disabled"
          @click="onMenuClick(m)"
        >
          <UIcon :name="m.icon" class="ds-nav-ico" :size="16" />
          <span v-if="showLabel">{{ m.label }}</span>
        </button>
        <button
          v-if="hasChildren(m)"
          type="button"
          class="ds-nav-toggle"
          :class="{ 'is-open': isSubmenuOpen(m) }"
          :title="isSubmenuOpen(m) ? '收起二级菜单' : '展开二级菜单'"
          :aria-label="`${isSubmenuOpen(m) ? '收起' : '展开'}${m.label}二级菜单`"
          :aria-expanded="isSubmenuOpen(m)"
          @click.stop="toggleSubmenu(m)"
        >
          <UIcon
            :name="isSubmenuOpen(m) ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-down'"
            :size="12"
          />
        </button>
        <div
          v-if="hasChildren(m) && openDropdown === m.id"
          class="ds-search-pop !absolute !left-0 !top-full !mt-1 !w-52"
          @mouseleave="openDropdown = null"
        >
          <div class="ds-nav-label !py-1">{{ m.label }}</div>
          <button v-for="c in childrenOf(m.id)" :key="c.id" @click="onChildClick(c)">
            <UIcon :name="c.icon" :size="14" />
            <span class="truncate">{{ c.label }}</span>
          </button>
        </div>
      </div>
    </template>

    <!-- 工具分类 -->
    <template v-if="showCategoryBlock">
      <div v-if="vertical" class="ds-nav-divider" />
      <div v-if="vertical && showLabel" class="ds-nav-label">工具分类</div>
      <div
        :class="
          vertical
            ? showLabel
              ? 'flex flex-col gap-0.5'
              : 'flex flex-col items-center gap-0.5'
            : 'flex items-center gap-1 border-l pl-2'
        "
        :style="!vertical ? { borderColor: 'var(--ds-line)' } : undefined"
      >
        <button
          v-for="c in categories"
          :key="c.id"
          class="ds-nav-item"
          :class="[
            props.activeCategory === c.id ? 'active' : '',
            vertical
              ? iconsOnly
                ? '!w-full !justify-center !px-0'
                : ''
              : '!w-auto'
          ]"
          :title="c.label"
          :aria-label="c.label"
          @click="emit('selectCategory', c.id)"
        >
          <UIcon :name="c.icon" class="ds-nav-ico" :size="16" />
          <span v-if="showLabel && vertical" class="ds-nav-text">{{ c.label }}</span>
        </button>
      </div>
    </template>

    <!-- 已固定工具（仅竖栏） -->
    <template v-if="vertical && showPinned && showLabel">
      <div class="ds-nav-divider" />
      <div class="ds-nav-label">已固定</div>
      <div class="flex flex-col gap-0.5">
        <div
          v-for="t in pinnedTools"
          :key="t.toolId"
          class="ds-pinned-item"
          :class="{ active: props.activeToolId === t.toolId }"
          @click="emit('openTool', t.toolId)"
        >
          <span
            class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md"
            :style="{ backgroundColor: `${t.accentColor || '#4f6ef7'}1f`, color: t.accentColor || '#4f6ef7' }"
          >
            <UIcon :name="t.icon || 'i-heroicons-squares-2x2'" :size="13" />
          </span>
          <span class="min-w-0 flex-1 truncate">{{ t.name }}</span>
          <button class="x ds-no-drag" title="取消固定" @click.stop="emit('unpinTool', t.toolId)">
            <UIcon name="i-heroicons-x-mark" :size="13" />
          </button>
        </div>
        <div v-if="!pinnedTools.length" class="px-2 py-2 text-[11px] leading-relaxed ds-muted">
          还没有固定工具。<br />在工具卡片上点书签即可常驻。
        </div>
      </div>
    </template>
    <template v-else-if="vertical && showPinned && !showLabel">
      <div class="ds-nav-divider" />
      <button
        v-for="t in pinnedTools"
        :key="t.toolId"
        class="ds-nav-item !w-full !justify-center !px-0"
        :class="{ active: props.activeToolId === t.toolId }"
        :title="t.name"
        @click="emit('openTool', t.toolId)"
      >
        <UIcon :name="t.icon || 'i-heroicons-squares-2x2'" class="ds-nav-ico" :size="16" />
      </button>
    </template>

    <!-- 已收藏任务（仅竖栏）：与「已固定」工具同构，点击下钻任务详情、x 取消收藏 -->
    <template v-if="vertical && pinnedTaskRows.length && showLabel">
      <div class="ds-nav-divider" />
      <div class="ds-nav-label">收藏任务</div>
      <div class="flex flex-col gap-0.5">
        <div
          v-for="r in pinnedTaskRows"
          :key="r.id"
          class="ds-pinned-item"
          :class="{ active: activeTaskId === r.id, missing: r.missing }"
          :title="r.projectName ? `${r.title} · ${r.projectName}` : r.title"
          @click="emit('openTask', r.id)"
        >
          <span class="ds-pin-task-ico">
            <UIcon name="i-heroicons-bookmark" :size="13" />
          </span>
          <span class="min-w-0 flex-1 truncate">
            {{ r.title }}<span v-if="r.projectName" class="ds-pinned-sub"> · {{ r.projectName }}</span>
          </span>
          <button class="x ds-no-drag" title="取消收藏" @click.stop="emit('unpinTask', r.id)">
            <UIcon name="i-heroicons-x-mark" :size="13" />
          </button>
        </div>
      </div>
    </template>
    <template v-else-if="vertical && pinnedTaskRows.length && !showLabel">
      <div class="ds-nav-divider" />
      <button
        v-for="r in pinnedTaskRows"
        :key="r.id"
        class="ds-nav-item !w-full !justify-center !px-0"
        :class="{ active: activeTaskId === r.id }"
        :title="r.title"
        @click="emit('openTask', r.id)"
      >
        <UIcon name="i-heroicons-bookmark" class="ds-nav-ico" :size="16" />
      </button>
    </template>

    <!-- 竖栏底部：个人资料 + 收起 / 固定 / 主题 -->
    <div v-if="vertical" class="ds-side-foot" :class="{ 'is-mini': iconsOnly }">
      <button
        class="ds-profile"
        type="button"
        title="编辑个人资料"
        aria-label="编辑个人资料"
        @click="profileOpen = true"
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
        <span v-if="showLabel" class="ds-side-meta min-w-0">
          <span class="n">{{ profile.displayName || '本地工作台' }}</span>
          <span class="e">{{ profile.signature || 'offline · local' }}</span>
        </span>
      </button>
      <div v-if="showLabel" class="ds-side-actions">
        <button :title="settingsStore.theme.value === 'system' ? '跟随系统主题' : '切换主题'" @click="emit('toggleTheme')">
          <UIcon :name="themeIcon" :size="15" />
        </button>
        <button :title="pinned ? '已固定，点击工具不自动收起' : '点击工具自动收起'" @click="emit('togglePin')">
          <UIcon :name="pinned ? 'i-heroicons-lock-closed' : 'i-heroicons-lock-open'" :size="15" />
        </button>
        <button title="收起菜单栏" @click="emit('toggleCollapse')">
          <UIcon name="i-heroicons-chevron-double-left" :size="15" />
        </button>
      </div>
      <button v-else class="ds-side-expand" title="展开菜单栏" @click="emit('toggleCollapse')">
        <UIcon name="i-heroicons-chevron-double-right" :size="16" />
        <span>展开</span>
      </button>
    </div>

    <ProfileDialog :open="profileOpen" @close="profileOpen = false" />
  </div>
</template>
