<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useWorkbenchStore } from '../../stores/workbenchStore'
import { WORKBENCH_MENU_GROUP_LABELS } from '../../../../shared/types/workbench-menu'
import type { WorkbenchMenuItem, WorkbenchMenuDensity } from '../../../../shared/types/workbench-menu'
import type { WorkbenchTool } from '../../../../shared/types/workbench'

/**
 * 菜单栏内容主体：一级菜单 + 工具分类 + 已固定工具 + 工具页返回区。
 * 与「显示位置」完全解耦，只由 orientation（竖向/横向）与 density（三态密度）驱动，
 * 左侧侧栏 / 顶部横栏 / 悬浮玻璃条三种容器共用同一份渲染逻辑与真源。
 */
interface Props {
  orientation?: 'vertical' | 'horizontal'
  density?: WorkbenchMenuDensity
  isToolPage?: boolean
  activeCategory?: string
  pinnedToolIds?: string[]
  activeToolId?: string
  /** 横向时是否显示已固定工具（顶部横栏空间有限，可关） */
  showPinned?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  orientation: 'vertical',
  density: 'detailed',
  isToolPage: false,
  activeCategory: 'all',
  pinnedToolIds: () => [],
  activeToolId: '',
  showPinned: true
})

const emit = defineEmits<{
  navigate: [routeName: string]
  selectCategory: [category: string]
  openTool: [toolId: string]
  unpinTool: [toolId: string]
  toggleCurrentPin: []
  back: []
}>()

const route = useRoute()
const workbench = useWorkbenchStore()

const vertical = computed(() => props.orientation === 'vertical')
const showIcon = computed(() => props.density !== 'text')
const showLabel = computed(() => props.density !== 'icons')
const compact = computed(() => !vertical.value || props.density === 'icons')

const menuGroups = computed(() => {
  const groups: { group: string; label: string; items: WorkbenchMenuItem[] }[] = []
  for (const m of workbench.visibleMenuItems.value) {
    const last = groups[groups.length - 1]
    if (last && last.group === m.group) last.items.push(m)
    else {
      groups.push({
        group: m.group,
        label: WORKBENCH_MENU_GROUP_LABELS[m.group] ?? m.group,
        items: [m]
      })
    }
  }
  return groups
})

const categories = computed(() => {
  const list = [{ id: 'all', label: '全部工具', icon: 'i-heroicons-squares-2x2' }]
  for (const c of workbench.visibleCategories.value) {
    list.push({ id: c.code, label: c.label, icon: c.icon || 'i-heroicons-squares-2x2' })
  }
  return list
})

const pinnedTools = computed<WorkbenchTool[]>(() =>
  props.pinnedToolIds
    .map((id) => workbench.enabledTools.value.find((t) => t.toolId === id))
    .filter((t): t is WorkbenchTool => Boolean(t))
)

const isCurrentPinned = computed(
  () => Boolean(props.activeToolId) && props.pinnedToolIds.includes(props.activeToolId)
)

function isMenuActive(m: WorkbenchMenuItem): boolean {
  return !!m.routeName && m.routeName === route.name
}

function onMenuClick(m: WorkbenchMenuItem): void {
  if (m.disabled || !m.routeName) return
  emit('navigate', m.routeName)
}

/** 菜单按钮的统一类名；hover/active 变色靠 CSS 类，不用 inline 覆盖 */
function menuBtnClass(m: WorkbenchMenuItem): string {
  if (m.disabled) return 'wb-menu-btn cursor-not-allowed opacity-50'
  if (isMenuActive(m)) return 'wb-menu-btn wb-menu-active'
  return 'wb-menu-btn hover:bg-[var(--bg-card-hover)]'
}
</script>

<template>
  <div
    class="flex min-h-0 min-w-0"
    :class="vertical ? 'flex-1 flex-col' : 'items-center gap-1'"
  >
    <!-- 工具页：返回 + 固定当前工具（该区域可拖拽移动窗口） -->
    <div
      v-if="isToolPage"
      class="flex shrink-0"
      :class="vertical ? 'px-3 pt-4' : 'pr-1'"
      style="-webkit-app-region: drag"
    >
      <button
        class="wb-menu-btn flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-lg px-2 text-[13px] hover:bg-[var(--border)]"
        :class="compact ? 'w-9 justify-center' : ''"
        :style="{ color: 'var(--text-secondary)' }"
        :title="compact ? '返回工具列表' : undefined"
        style="-webkit-app-region: no-drag"
        @click="emit('back')"
      >
        <UIcon name="i-heroicons-arrow-left" class="shrink-0" size="17" />
        <span v-if="showLabel" class="truncate whitespace-nowrap">返回</span>
      </button>
      <button
        v-if="activeToolId"
        class="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors"
        :class="
          isCurrentPinned
            ? 'bg-[rgba(99,102,241,0.15)]'
            : 'hover:bg-[var(--border)]'
        "
        :style="{ color: isCurrentPinned ? '#6366f1' : 'var(--text-muted)' }"
        :title="isCurrentPinned ? '取消固定当前工具' : '把当前工具固定到菜单栏'"
        style="-webkit-app-region: no-drag"
        @click="emit('toggleCurrentPin')"
      >
        <UIcon
          :name="isCurrentPinned ? 'i-heroicons-bookmark-solid' : 'i-heroicons-bookmark'"
          size="16"
        />
      </button>
    </div>

    <!-- 一级菜单：按分组渲染，顺序由 store 排好 -->
    <div
      class="flex min-h-0 shrink-0"
      :class="vertical ? 'flex-col gap-2 px-3 pt-4' : 'items-center gap-1'"
      :style="isToolPage && vertical ? 'padding-top: 0.5rem' : ''"
    >
      <div
        v-for="g in menuGroups"
        :key="g.group"
        class="flex shrink-0"
        :class="vertical ? 'flex-col gap-0.5' : 'items-center gap-0.5'"
      >
        <span
          v-if="vertical && showLabel"
          class="mb-1 px-2 text-[10px] font-medium uppercase tracking-wider"
          :style="{ color: 'var(--text-muted)' }"
        >
          {{ g.label }}
        </span>
        <button
          v-for="m in g.items"
          :key="m.id"
          class="flex h-9 cursor-pointer items-center gap-3 rounded-lg px-2 text-[13px] transition-colors duration-150"
          :class="[menuBtnClass(m), compact ? 'w-9 justify-center' : '']"
          :style="
            !m.disabled && !isMenuActive(m)
              ? { color: 'var(--text-secondary)' }
              : m.disabled
                ? { color: 'var(--text-muted)' }
                : {}
          "
          :title="compact ? m.label : undefined"
          :aria-label="compact ? m.label : undefined"
          @click="onMenuClick(m)"
        >
          <UIcon
            v-if="showIcon"
            :name="m.icon"
            class="shrink-0"
            size="17"
            :style="
              m.accentColor && !isMenuActive(m) && !m.disabled
                ? { color: m.accentColor }
                : undefined
            "
          />
          <span v-if="showLabel" class="truncate whitespace-nowrap">{{ m.label }}</span>
          <span
            v-if="m.badge && showLabel && vertical"
            class="ml-auto shrink-0 rounded-full px-1.5 py-0.5 text-[9px] leading-none"
            :style="{ backgroundColor: 'var(--bg-card-hover)', color: 'var(--text-muted)' }"
          >
            {{ m.badge }}
          </span>
        </button>
        <span
          v-if="!vertical && g.group !== 'system'"
          class="mx-1 h-5 w-px shrink-0"
          :style="{ backgroundColor: 'var(--border)' }"
        />
      </div>
    </div>

    <!-- 工具分类：跳转到工具管理页并带分类筛选 -->
    <div
      class="flex min-h-0 shrink-0"
      :class="
        vertical
          ? 'mt-3 flex-col gap-1 border-t px-3 pt-3'
          : 'items-center gap-0.5 border-l pl-2'
      "
      :style="{ borderColor: 'var(--border)' }"
    >
      <span
        v-if="vertical && showLabel"
        class="mb-1 px-2 text-[10px] font-medium uppercase tracking-wider"
        :style="{ color: 'var(--text-muted)' }"
      >
        工具分类
      </span>
      <button
        v-for="item in categories"
        :key="item.id"
        class="flex h-9 cursor-pointer items-center gap-3 rounded-lg px-2 text-[13px] transition-colors duration-150"
        :class="[
          activeCategory === item.id
            ? 'bg-[rgba(99,102,241,0.15)] text-[#6366f1]'
            : 'hover:bg-[var(--border)]',
          compact ? 'w-9 justify-center' : ''
        ]"
        :style="activeCategory !== item.id ? { color: 'var(--text-secondary)' } : {}"
        :title="compact ? item.label : undefined"
        :aria-label="compact ? item.label : undefined"
        @click="emit('selectCategory', item.id)"
      >
        <UIcon v-if="showIcon" :name="item.icon" class="shrink-0" size="17" />
        <span v-if="showLabel" class="truncate whitespace-nowrap">{{ item.label }}</span>
      </button>
    </div>

    <!-- 已固定工具：竖向 detailed 为可滚动面板；竖向 icons / 横向为紧凑图标行 -->
    <div
      v-if="showPinned"
      class="flex min-h-0"
      :class="
        vertical
          ? showLabel
            ? 'mt-4 flex-1 flex-col px-3 pb-3'
            : 'mt-3 flex-1 flex-col items-center gap-1 overflow-y-auto px-2 pb-2'
          : 'items-center gap-0.5 border-l pl-2'
      "
      :style="vertical && showLabel ? {} : vertical ? { borderColor: 'var(--border)' } : { borderColor: 'var(--border)' }"
    >
      <div
        v-if="vertical && showLabel"
        class="mb-1.5 flex shrink-0 items-center gap-1.5 px-2"
      >
        <UIcon name="i-heroicons-bookmark-solid" size="12" :style="{ color: '#6366f1' }" />
        <span
          class="text-xs font-medium uppercase tracking-wider"
          :style="{ color: 'var(--text-muted)' }"
        >
          已固定
        </span>
        <span
          v-if="pinnedTools.length"
          class="ml-auto rounded-full px-1.5 py-0.5 text-[10px] leading-none"
          :style="{ backgroundColor: 'rgba(99,102,241,0.15)', color: '#6366f1' }"
        >
          {{ pinnedTools.length }}
        </span>
      </div>
      <div
        v-if="vertical && showLabel"
        class="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto rounded-xl border p-1.5"
        :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-base)' }"
      >
        <button
          v-for="tool in pinnedTools"
          :key="tool.toolId"
          class="group flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-lg px-1.5 text-[13px] transition-colors duration-150"
          :class="
            activeToolId === tool.toolId
              ? 'bg-[rgba(99,102,241,0.12)]'
              : 'hover:bg-[var(--bg-card-hover)]'
          "
          :style="{ color: activeToolId === tool.toolId ? '#6366f1' : 'var(--text-secondary)' }"
          :title="tool.name"
          @click="emit('openTool', tool.toolId)"
        >
          <span
            class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md"
            :style="{
              backgroundColor: `${tool.accentColor}1f`,
              color: tool.accentColor
            }"
          >
            <UIcon :name="tool.icon || 'i-heroicons-squares-2x2'" size="13" />
          </span>
          <span class="truncate whitespace-nowrap">{{ tool.name }}</span>
          <span
            class="ml-auto flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded opacity-0 transition-opacity duration-150 hover:bg-[var(--border)] hover:text-red-400 group-hover:opacity-100"
            :style="{ color: 'var(--text-muted)' }"
            title="取消固定"
            @click.stop="emit('unpinTool', tool.toolId)"
          >
            <UIcon name="i-heroicons-x-mark" size="12" />
          </span>
        </button>
        <div
          v-if="!pinnedTools.length"
          class="px-2 py-3 text-[11px] leading-relaxed"
          :style="{ color: 'var(--text-muted)' }"
        >
          还没有固定工具。<br />在工具卡片右上角点书签，常驻到这里。
        </div>
      </div>
      <template v-else>
        <div
          v-if="vertical"
          class="my-1 h-px w-7 shrink-0"
          :style="{ backgroundColor: 'var(--border)' }"
        />
        <button
          v-for="tool in pinnedTools"
          :key="tool.toolId"
          class="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors"
          :class="
            activeToolId === tool.toolId
              ? 'bg-[rgba(99,102,241,0.15)]'
              : 'hover:bg-[var(--border)]'
          "
          :style="{
            color: activeToolId === tool.toolId ? '#6366f1' : 'var(--text-secondary)'
          }"
          :title="tool.name"
          :aria-label="tool.name"
          @click="emit('openTool', tool.toolId)"
        >
          <UIcon :name="tool.icon || 'i-heroicons-squares-2x2'" size="17" />
        </button>
      </template>
    </div>
  </div>
</template>
