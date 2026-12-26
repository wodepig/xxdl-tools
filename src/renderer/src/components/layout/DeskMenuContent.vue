<script setup lang="ts">
/**
 * 工作台侧栏 / 顶部横栏共用的导航内容。
 *
 * 数据真源仍是 workbenchStore.visibleMenuItems（menu_items 表）与
 * visibleCategories（menu_categories 表），布局由 app_settings 驱动；
 * 本组件只负责按 DevDesk 风格渲染，不新增任何数据或状态字段。
 */
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useWorkbenchStore } from '../../stores/workbenchStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useProjectStore } from '../../stores/projectStore'
import { WORKBENCH_MENU_GROUP_LABELS } from '../../../../shared/types/workbench-menu'
import type {
  WorkbenchMenuItem,
  WorkbenchMenuDensity
} from '../../../../shared/types/workbench-menu'
import type { WorkbenchTool } from '../../../../shared/types/workbench'
import { projectIconName, projectIconStyle } from '../../utils/projectVisuals'
import { useDensePinnedGrid } from '../../utils/pinnedProjects'
import {
  pinnedAliasFor,
  usePinnedAliases,
  type PinnedAliasKind
} from '../../utils/pinnedAliases'

interface Props {
  orientation?: 'vertical' | 'horizontal'
  density?: WorkbenchMenuDensity
  activeCategory?: string
  pinnedToolIds?: string[]
  /** 已收藏任务 id；任务标题 / 所属项目名从 projectStore 派生，不落菜单表 */
  pinnedTaskIds?: string[]
  pinnedProjectIds?: string[]
  activeToolId?: string
  showPinned?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  orientation: 'vertical',
  density: 'detailed',
  activeCategory: 'all',
  pinnedToolIds: () => [],
  pinnedTaskIds: () => [],
  pinnedProjectIds: () => [],
  activeToolId: '',
  showPinned: true
})

const emit = defineEmits<{
  /** query 供项目二级菜单区分同一 project 路由下的 view / tab */
  navigate: [routeName: string, query?: Record<string, string>, menuId?: string]
  selectCategory: [category: string]
  openTool: [toolId: string]
  unpinTool: [toolId: string]
  /** 侧栏「已收藏任务」：下钻任务详情 / 取消收藏 */
  openTask: [taskId: string]
  unpinTask: [taskId: string]
  openProject: [projectId: string]
  unpinProject: [projectId: string]
}>()

const route = useRoute()
const workbench = useWorkbenchStore()
const settingsStore = useSettingsStore()
const projectStore = useProjectStore()
const { aliases, setAlias } = usePinnedAliases()

const vertical = computed(() => props.orientation === 'vertical')
const iconsOnly = computed(() => props.density === 'icons')
const showLabel = computed(() => props.density !== 'icons')
const showCategoryBlock = computed(() => settingsStore.showToolCategories.value)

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

// ——— 固定项显示别名 / 行内重命名（只影响侧栏，不写业务数据） ———
interface RenameTarget {
  kind: PinnedAliasKind
  id: string
  realName: string
}
const editing = ref<RenameTarget | null>(null)
const renameDraft = ref('')

function isEditing(kind: PinnedAliasKind, id: string): boolean {
  return editing.value?.kind === kind && editing.value.id === id
}
function startRename(kind: PinnedAliasKind, id: string, realName: string, current: string): void {
  editing.value = { kind, id, realName }
  renameDraft.value = current
  void nextTick(() => {
    const input = document.querySelector<HTMLInputElement>('.ds-pinned-input')
    input?.focus()
    input?.select()
  })
}
function commitRename(): void {
  const target = editing.value
  if (!target) return
  editing.value = null
  setAlias(target.kind, target.id, renameDraft.value, target.realName)
}
function cancelRename(): void {
  editing.value = null
}
function onRenameKeydown(event: KeyboardEvent): void {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'Enter') {
    event.preventDefault()
    commitRename()
  } else if (event.key === 'Escape') {
    event.preventDefault()
    cancelRename()
  }
}

interface PinnedTaskRow {
  id: string
  realName: string
  title: string
  projectName: string
  /** 任务已不在当前视图（归档/回收站/已删除）：仍展示，供用户取消收藏 */
  missing: boolean
}
/** 已收藏任务只存 id，标题 / 项目名从单例 store 派生，避免与菜单表耦合 */
const pinnedTaskRows = computed<PinnedTaskRow[]>(() =>
  props.pinnedTaskIds.map((id) => {
    const t = projectStore.tasks.value.find((x) => x.id === id)
    if (!t) {
      const realName = '任务已移出当前视图'
      return {
        id,
        realName,
        title: pinnedAliasFor(aliases.value, 'task', id, realName),
        projectName: '',
        missing: true
      }
    }
    const p = t.projectId ? projectStore.projects.value.find((x) => x.id === t.projectId) : null
    return {
      id,
      realName: t.title,
      title: pinnedAliasFor(aliases.value, 'task', id, t.title),
      projectName: p?.name ?? (t.projectId ? '未知项目' : '未绑定项目'),
      missing: false
    }
  })
)

interface PinnedProjectRow {
  id: string
  realName: string
  title: string
  icon: string | null
  color: string | null
  archived: boolean
  missing: boolean
}
const pinnedProjectRows = computed<PinnedProjectRow[]>(() =>
  props.pinnedProjectIds.map((id) => {
    const p = projectStore.pinnedProjects.value.find((x) => x.id === id)
    if (!p) {
      const realName = '项目已移出或已删除'
      return {
        id,
        realName,
        title: pinnedAliasFor(aliases.value, 'project', id, realName),
        icon: null,
        color: null,
        archived: false,
        missing: true
      }
    }
    return {
      id,
      realName: p.name,
      title: pinnedAliasFor(aliases.value, 'project', id, p.name),
      icon: p.icon,
      color: p.color,
      archived: p.isArchived,
      missing: p.isDeleted
    }
  })
)
const activePinnedProjectId = computed(() =>
  route.name === 'project' && typeof route.query.project === 'string' ? route.query.project : ''
)
const densePinnedTools = computed(() => useDensePinnedGrid(pinnedTools.value.length))
const densePinnedTasks = computed(() => useDensePinnedGrid(pinnedTaskRows.value.length))
const densePinnedProjects = computed(() => useDensePinnedGrid(pinnedProjectRows.value.length))
function openPinnedProjectRow(row: PinnedProjectRow): void {
  if (editing.value || row.missing) return
  emit('openProject', row.id)
}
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
  if (m.routeName) emit('navigate', m.routeName, m.routeQuery ?? undefined, m.id)
}
function onChildClick(child: WorkbenchMenuItem): void {
  if (child.disabled || !child.routeName) return
  openDropdown.value = null
  emit('navigate', child.routeName, child.routeQuery ?? undefined, child.id)
}
function itemClass(m: WorkbenchMenuItem): string {
  return isGroupActive(m) ? 'ds-nav-item active' : 'ds-nav-item'
}
</script>

<template>
  <div
    :class="vertical ? 'flex min-h-0 flex-1 flex-col gap-1.5' : 'flex min-w-0 items-center gap-1'"
  >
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

      <div v-if="showLabel && systemItems.length" class="ds-nav-label">
        {{ WORKBENCH_MENU_GROUP_LABELS.system }}
      </div>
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
            vertical ? (iconsOnly ? '!w-full !justify-center !px-0' : '') : '!w-auto'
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
      <div class="ds-nav-label">已固定工具</div>
      <div class="ds-pinned-grid" :class="{ 'is-dense': densePinnedTools }">
        <div
          v-for="t in pinnedTools"
          :key="t.toolId"
          class="ds-pinned-item"
          :class="{ active: props.activeToolId === t.toolId, editing: isEditing('tool', t.toolId) }"
          :title="pinnedAliasFor(aliases, 'tool', t.toolId, t.name)"
          @click="emit('openTool', t.toolId)"
        >
          <span
            class="ds-pin-tool-ico flex h-6 w-6 shrink-0 items-center justify-center rounded-md"
            :style="{
              backgroundColor: `${t.accentColor || '#4f6ef7'}1f`,
              color: t.accentColor || '#4f6ef7'
            }"
          >
            <UIcon :name="t.icon || 'i-heroicons-squares-2x2'" :size="13" />
          </span>
          <input
            v-if="isEditing('tool', t.toolId)"
            v-model="renameDraft"
            class="ds-pinned-input ds-no-drag"
            maxlength="60"
            aria-label="重命名已固定工具"
            @click.stop
            @dblclick.stop
            @keydown.stop="onRenameKeydown"
            @blur="commitRename"
          />
          <span v-else class="min-w-0 flex-1 truncate">{{
            pinnedAliasFor(aliases, 'tool', t.toolId, t.name)
          }}</span>
          <div v-if="!isEditing('tool', t.toolId)" class="ds-pinned-actions">
            <button
              type="button"
              class="pinned-act ds-no-drag"
              title="重命名"
              :aria-label="`重命名 ${pinnedAliasFor(aliases, 'tool', t.toolId, t.name)}`"
              @click.stop="
                startRename(
                  'tool',
                  t.toolId,
                  t.name,
                  pinnedAliasFor(aliases, 'tool', t.toolId, t.name)
                )
              "
            >
              <UIcon name="i-heroicons-pencil" :size="12" />
            </button>
            <button
              type="button"
              class="pinned-act x ds-no-drag"
              title="取消固定"
              @click.stop="emit('unpinTool', t.toolId)"
            >
              <UIcon name="i-heroicons-x-mark" :size="13" />
            </button>
          </div>
        </div>
        <div v-if="!pinnedTools.length" class="px-2 py-2 text-[11px] leading-relaxed ds-muted">
          还没有固定工具。<br />在工具卡片上点书签即可常驻。
        </div>
      </div>
    </template>
    <template v-else-if="vertical && showPinned && !showLabel">
      <div class="ds-nav-divider" />
      <div class="ds-pinned-compact" :class="{ 'is-dense': densePinnedTools }">
        <button
          v-for="t in pinnedTools"
          :key="t.toolId"
          class="ds-nav-item !w-full !justify-center !px-0"
          :class="{ active: props.activeToolId === t.toolId }"
          :title="pinnedAliasFor(aliases, 'tool', t.toolId, t.name)"
          @click="emit('openTool', t.toolId)"
        >
          <UIcon :name="t.icon || 'i-heroicons-squares-2x2'" class="ds-nav-ico" :size="16" />
        </button>
      </div>
    </template>

    <!-- 已固定项目（仅竖栏）：在已固定工具下方、收藏任务上方 -->
    <template v-if="vertical && showPinned && showLabel">
      <div class="ds-nav-divider" />
      <div class="ds-nav-label">已固定项目</div>
      <div class="ds-pinned-grid" :class="{ 'is-dense': densePinnedProjects }">
        <div
          v-for="r in pinnedProjectRows"
          :key="r.id"
          class="ds-pinned-item"
          :class="{
            active: activePinnedProjectId === r.id,
            missing: r.missing,
            editing: isEditing('project', r.id)
          }"
          :title="r.title"
          @click="openPinnedProjectRow(r)"
        >
          <span
            class="ds-pin-project-ico"
            :style="r.icon ? projectIconStyle(r.color) : { color: r.color || 'var(--ds-accent)' }"
          >
            <UIcon
              v-if="projectIconName(r.icon)"
              :name="projectIconName(r.icon) || 'i-heroicons-folder'"
              :size="13"
            />
            <span
              v-else
              class="ds-pin-project-dot"
              :style="{ backgroundColor: r.color || 'var(--ds-accent)' }"
            />
          </span>
          <input
            v-if="isEditing('project', r.id)"
            v-model="renameDraft"
            class="ds-pinned-input ds-no-drag"
            maxlength="60"
            aria-label="重命名已固定项目"
            @click.stop
            @dblclick.stop
            @keydown.stop="onRenameKeydown"
            @blur="commitRename"
          />
          <span v-else class="min-w-0 flex-1 truncate">
            {{ r.title
            }}<span v-if="r.archived" class="ds-pinned-sub"> · 已归档</span>
          </span>
          <div v-if="!isEditing('project', r.id)" class="ds-pinned-actions">
            <button
              type="button"
              class="pinned-act ds-no-drag"
              title="重命名"
              :aria-label="`重命名 ${r.title}`"
              @click.stop="startRename('project', r.id, r.realName, r.title)"
            >
              <UIcon name="i-heroicons-pencil" :size="12" />
            </button>
            <button
              type="button"
              class="pinned-act x ds-no-drag"
              title="取消固定"
              @click.stop="emit('unpinProject', r.id)"
            >
              <UIcon name="i-heroicons-x-mark" :size="13" />
            </button>
          </div>
        </div>
        <div v-if="!pinnedProjectRows.length" class="px-2 py-2 text-[11px] leading-relaxed ds-muted">
          还没有固定项目。<br />在项目卡片或详情点书签即可固定。
        </div>
      </div>
    </template>
    <template
      v-else-if="vertical && showPinned && !showLabel && pinnedProjectRows.length"
    >
      <div class="ds-nav-divider" />
      <div class="ds-pinned-compact" :class="{ 'is-dense': densePinnedProjects }">
        <button
          v-for="r in pinnedProjectRows"
          :key="r.id"
          type="button"
          class="ds-nav-item !w-full !justify-center !px-0"
          :class="{ active: activePinnedProjectId === r.id, missing: r.missing }"
          :title="r.title"
          @click="openPinnedProjectRow(r)"
        >
          <UIcon
            :name="projectIconName(r.icon) || 'i-heroicons-folder'"
            class="ds-nav-ico"
            :size="16"
            :style="{ color: r.color || undefined }"
          />
        </button>
      </div>
    </template>

    <!-- 已收藏任务（仅竖栏）：与「已固定」工具同构，点击下钻任务详情、x 取消收藏 -->
    <template v-if="vertical && pinnedTaskRows.length && showLabel">
      <div class="ds-nav-divider" />
      <div class="ds-nav-label">收藏任务</div>
      <div class="ds-pinned-grid" :class="{ 'is-dense': densePinnedTasks }">
        <div
          v-for="r in pinnedTaskRows"
          :key="r.id"
          class="ds-pinned-item"
          :class="{
            active: activeTaskId === r.id,
            missing: r.missing,
            editing: isEditing('task', r.id)
          }"
          :title="r.projectName ? `${r.title} · ${r.projectName}` : r.title"
          @click="emit('openTask', r.id)"
        >
          <span class="ds-pin-task-ico">
            <UIcon name="i-heroicons-bookmark" :size="13" />
          </span>
          <input
            v-if="isEditing('task', r.id)"
            v-model="renameDraft"
            class="ds-pinned-input ds-no-drag"
            maxlength="60"
            aria-label="重命名已收藏任务"
            @click.stop
            @dblclick.stop
            @keydown.stop="onRenameKeydown"
            @blur="commitRename"
          />
          <span v-else class="min-w-0 flex-1 truncate">
            {{ r.title
            }}<span v-if="r.projectName" class="ds-pinned-sub"> · {{ r.projectName }}</span>
          </span>
          <div v-if="!isEditing('task', r.id)" class="ds-pinned-actions">
            <button
              type="button"
              class="pinned-act ds-no-drag"
              title="重命名"
              :aria-label="`重命名 ${r.title}`"
              @click.stop="startRename('task', r.id, r.realName, r.title)"
            >
              <UIcon name="i-heroicons-pencil" :size="12" />
            </button>
            <button
              type="button"
              class="pinned-act x ds-no-drag"
              title="取消收藏"
              @click.stop="emit('unpinTask', r.id)"
            >
              <UIcon name="i-heroicons-x-mark" :size="13" />
            </button>
          </div>
        </div>
      </div>
    </template>
    <template v-else-if="vertical && pinnedTaskRows.length && !showLabel">
      <div class="ds-nav-divider" />
      <div class="ds-pinned-compact" :class="{ 'is-dense': densePinnedTasks }">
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
      </div>
    </template>
  </div>
</template>
