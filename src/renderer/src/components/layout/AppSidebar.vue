<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useWorkbenchStore } from '../../stores/workbenchStore'
import type { WorkbenchTool } from '../../../../shared/types/workbench'
import type { WorkbenchMenuItem } from '../../../../shared/types/workbench-menu'

interface Props {
  activeCategory?: string
  collapsed?: boolean
  pinned?: boolean
  /** 是否处于工具详情页（隐藏应用工具栏时启用） */
  isToolPage?: boolean
  /** 已固定的工具 id 列表（顺序即展示顺序） */
  pinnedToolIds?: string[]
  /** 当前打开的工具 id，用于高亮已固定项 */
  activeToolId?: string
}

const props = withDefaults(defineProps<Props>(), {
  activeCategory: 'all',
  collapsed: false,
  pinned: false,
  isToolPage: false,
  pinnedToolIds: () => [],
  activeToolId: ''
})

const emit = defineEmits<{
  select: [category: string]
  navigate: [routeName: string]
  openTool: [toolId: string]
  unpinTool: [toolId: string]
  toggleCurrentPin: []
  toggleCollapse: []
  togglePin: []
  back: []
  minimize: []
  maximize: []
  close: []
}>()

const route = useRoute()
const workbench = useWorkbenchStore()

const CATEGORY_META: Record<string, { label: string; icon: string }> = {
  all: { label: '全部工具', icon: 'i-heroicons-squares-2x2' },
  development: { label: '开发工具', icon: 'i-heroicons-code-bracket' },
  security: { label: '安全加密', icon: 'i-heroicons-shield-check' },
  data: { label: '数据转换', icon: 'i-heroicons-arrows-right-left' },
  image: { label: '图片处理', icon: 'i-heroicons-photo' },
  text: { label: '文本处理', icon: 'i-heroicons-document-text' },
  design: { label: '设计创作', icon: 'i-heroicons-sparkles' }
}

/** 分类与固定工具都从「已启用工具」派生，保证开关全局生效 */
const categories = computed(() => {
  const ids = new Set(workbench.enabledTools.value.map((t) => t.effectiveCategory))
  const list = [{ id: 'all', label: '全部工具', icon: 'i-heroicons-squares-2x2' }]
  for (const id of Array.from(ids).sort()) {
    const meta = CATEGORY_META[id]
    list.push({
      id,
      label: meta?.label ?? id,
      icon: meta?.icon ?? 'i-heroicons-squares-2x2'
    })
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

// 工作台一级导航菜单：配置驱动，本期由 workbenchStore 喂内置默认值
const GROUP_LABELS: Record<string, string> = {
  main: '工作台',
  future: '后续功能',
  system: '系统'
}
const menuGroups = computed(() => {
  const groups: { group: string; label: string; items: WorkbenchMenuItem[] }[] = []
  for (const m of workbench.visibleMenuItems.value) {
    const last = groups[groups.length - 1]
    if (last && last.group === m.group) last.items.push(m)
    else {
      groups.push({
        group: m.group,
        label: GROUP_LABELS[m.group] ?? m.group,
        items: [m]
      })
    }
  }
  return groups
})

function isMenuActive(m: WorkbenchMenuItem): boolean {
  return !!m.routeName && m.routeName === route.name
}

function onMenuClick(m: WorkbenchMenuItem): void {
  if (m.disabled || !m.routeName) return
  emit('navigate', m.routeName)
}

function handleSelect(category: string): void {
  emit('select', category)
}
</script>

<template>
  <aside
    class="flex shrink-0 flex-col border-r transition-all duration-200"
    :class="collapsed ? 'w-16' : 'w-55'"
    :style="{
      borderColor: 'var(--border)',
      backgroundColor: 'var(--bg-sidebar)'
    }"
  >
    <!-- 工具页：返回 + 固定当前工具（该区域可拖拽移动窗口） -->
    <div
      v-if="isToolPage"
      class="flex px-3 pt-4"
      style="-webkit-app-region: drag"
      :class="collapsed ? 'justify-center' : ''"
    >
      <div
        class="flex w-full"
        :class="collapsed ? 'flex-col items-center gap-1' : 'items-center gap-1'"
      >
        <button
          class="flex h-10 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm transition-colors duration-150 hover:bg-[var(--border)]"
          :class="collapsed ? 'w-10 justify-center' : 'flex-1'"
          :style="{ color: 'var(--text-secondary)' }"
          :title="collapsed ? '返回工具列表' : undefined"
          style="-webkit-app-region: no-drag"
          @click="emit('back')"
        >
          <UIcon name="i-heroicons-arrow-left" class="shrink-0" size="18" />
          <span v-if="!collapsed" class="truncate whitespace-nowrap">返回</span>
        </button>
        <button
          v-if="activeToolId"
          class="flex h-10 cursor-pointer items-center justify-center rounded-lg transition-colors"
          :class="[
            collapsed ? 'w-10' : 'w-9',
            isCurrentPinned ? 'bg-[rgba(99,102,241,0.15)]' : 'hover:bg-[var(--border)]'
          ]"
          :style="{ color: isCurrentPinned ? '#6366f1' : 'var(--text-muted)' }"
          :title="isCurrentPinned ? '取消固定当前工具' : '把当前工具固定到侧边栏'"
          style="-webkit-app-region: no-drag"
          @click="emit('toggleCurrentPin')"
        >
          <UIcon
            :name="isCurrentPinned ? 'i-heroicons-bookmark-solid' : 'i-heroicons-bookmark'"
            size="16"
          />
        </button>
      </div>
    </div>

    <!-- 工作台一级菜单：配置驱动渲染，后续接 DB 无需重写本组件 -->
    <div class="flex shrink-0 flex-col gap-2 px-3 pt-4" :class="isToolPage ? 'pt-2' : ''">
      <div v-for="g in menuGroups" :key="g.group" class="flex flex-col gap-0.5">
        <span
          v-if="!collapsed"
          class="mb-1 px-2 text-[10px] font-medium uppercase tracking-wider"
          :style="{ color: 'var(--text-muted)' }"
        >
          {{ g.label }}
        </span>
        <button
          v-for="m in g.items"
          :key="m.id"
          class="flex h-9 cursor-pointer items-center gap-3 rounded-lg px-2 text-[13px] transition-colors duration-150"
          :class="
            m.disabled
              ? 'cursor-not-allowed opacity-50'
              : isMenuActive(m)
                ? 'bg-[rgba(99,102,241,0.15)] text-[#6366f1]'
                : 'hover:bg-[var(--bg-card-hover)]'
          "
          :style="!m.disabled && !isMenuActive(m) ? { color: 'var(--text-secondary)' } : {}"
          :title="collapsed ? m.label : undefined"
          @click="onMenuClick(m)"
        >
          <UIcon :name="m.icon" class="shrink-0" size="17" />
          <span v-if="!collapsed" class="truncate whitespace-nowrap">{{ m.label }}</span>
          <span
            v-if="m.badge && !collapsed"
            class="ml-auto shrink-0 rounded-full px-1.5 py-0.5 text-[9px] leading-none"
            :style="{ backgroundColor: 'var(--bg-card-hover)', color: 'var(--text-muted)' }"
          >
            {{ m.badge }}
          </span>
        </button>
      </div>
    </div>

    <!-- 工具分类：跳转到工具管理页并带分类筛选 -->
    <div class="mt-3 flex shrink-0 flex-col gap-1 border-t px-3 pt-3" :style="{ borderColor: 'var(--border)' }">
      <span
        v-if="!collapsed"
        class="mb-1 px-2 text-[10px] font-medium uppercase tracking-wider"
        :style="{ color: 'var(--text-muted)' }"
      >
        工具分类
      </span>
      <button
        v-for="item in categories"
        :key="item.id"
        class="flex h-9 cursor-pointer items-center gap-3 rounded-lg px-2 text-[13px] transition-colors duration-150"
        :class="
          activeCategory === item.id
            ? 'bg-[rgba(99,102,241,0.15)] text-[#6366f1]'
            : 'hover:bg-[var(--border)]'
        "
        :style="activeCategory !== item.id ? { color: 'var(--text-secondary)' } : {}"
        :title="collapsed ? item.label : undefined"
        @click="handleSelect(item.id)"
      >
        <UIcon :name="item.icon" class="shrink-0" size="17" />
        <span v-if="!collapsed" class="truncate whitespace-nowrap">
          {{ item.label }}
        </span>
      </button>
    </div>

    <!-- 已固定面板：独立容器，随固定数量向下增长，超出滚动 -->
    <div v-if="!collapsed" class="mt-4 flex min-h-0 flex-1 flex-col px-3 pb-3">
      <div class="mb-1.5 flex items-center gap-1.5 px-2">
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
        class="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto rounded-xl border p-1.5"
        :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-base)' }"
      >
        <button
          v-for="tool in pinnedTools"
          :key="tool.toolId"
          class="group flex h-9 cursor-pointer items-center gap-2 rounded-lg px-1.5 text-[13px] transition-colors duration-150"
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
    </div>

    <!-- 收起态：固定工具以图标形式紧随分类下方 -->
    <div
      v-else
      class="mt-3 flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto px-2 pb-2"
    >
      <div class="my-1 h-px w-7 shrink-0" :style="{ backgroundColor: 'var(--border)' }" />
      <button
        v-for="tool in pinnedTools"
        :key="tool.toolId"
        class="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors"
        :class="
          activeToolId === tool.toolId ? 'bg-[rgba(99,102,241,0.15)]' : 'hover:bg-[var(--border)]'
        "
        :style="{
          color: activeToolId === tool.toolId ? '#6366f1' : 'var(--text-secondary)'
        }"
        :title="tool.name"
        @click="emit('openTool', tool.toolId)"
      >
        <UIcon :name="tool.icon || 'i-heroicons-squares-2x2'" size="18" />
      </button>
    </div>

    <!-- 底部：窗口控制（工具页）/ 收起/固定按钮 -->
    <div class="mt-auto border-t px-3 py-3" :style="{ borderColor: 'var(--border)' }">
      <div v-if="isToolPage" class="mb-2 flex items-center gap-1">
        <button
          class="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--border)]"
          :style="{ color: 'var(--text-muted)' }"
          title="最小化"
          @click="emit('minimize')"
        >
          <UIcon name="i-heroicons-minus" size="16" />
        </button>
        <button
          class="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--border)]"
          :style="{ color: 'var(--text-muted)' }"
          title="最大化"
          @click="emit('maximize')"
        >
          <UIcon name="i-heroicons-arrows-pointing-out" size="16" />
        </button>
        <button
          class="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--border)] hover:text-red-400"
          :style="{ color: 'var(--text-muted)' }"
          title="关闭"
          @click="emit('close')"
        >
          <UIcon name="i-heroicons-x-mark" size="16" />
        </button>
      </div>
      <div class="flex items-center gap-1">
        <button
          v-if="collapsed"
          class="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg transition-colors"
          :class="pinned ? 'bg-[rgba(99,102,241,0.15)] text-[#6366f1]' : 'hover:bg-[var(--border)]'"
          :style="{ color: pinned ? '#6366f1' : 'var(--text-muted)' }"
          :title="pinned ? '已固定，点击工具不自动收起' : '未固定，点击工具自动收起'"
          @click="emit('togglePin')"
        >
          <UIcon :name="pinned ? 'i-heroicons-lock-closed' : 'i-heroicons-lock-open'" size="16" />
        </button>
        <button
          class="flex h-9 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--border)]"
          :class="collapsed ? 'w-9' : 'w-full'"
          :style="{ color: 'var(--text-muted)' }"
          :title="collapsed ? '展开侧边栏' : '收起侧边栏'"
          @click="emit('toggleCollapse')"
        >
          <UIcon
            :name="
              collapsed ? 'i-heroicons-chevron-double-right' : 'i-heroicons-chevron-double-left'
            "
            size="16"
          />
          <span v-if="!collapsed" class="ml-2 text-xs">收起侧边栏</span>
        </button>
      </div>
    </div>
  </aside>
</template>
