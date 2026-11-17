<script setup lang="ts">
import { computed } from 'vue'
import { categories as toolCategories, tools } from '../../data/tools'
import type { ToolDefinition } from '../../../../shared/types/tool'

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

// 分类固定取自工具数据源，避免两处维护漂移
const categories = toolCategories.map((c) => ({ id: c.id, label: c.title, icon: c.icon }))

/** id 列表 → 工具定义（过滤掉已下线的 id） */
const pinnedTools = computed<ToolDefinition[]>(() =>
  props.pinnedToolIds
    .map((id) => tools.find((t) => t.id === id))
    .filter((t): t is ToolDefinition => Boolean(t))
)

const isCurrentPinned = computed(
  () => Boolean(props.activeToolId) && props.pinnedToolIds.includes(props.activeToolId)
)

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

    <!-- 分类区域（固定几类，不随固定列表变化） -->
    <div class="flex shrink-0 flex-col gap-1 px-3 pt-4" :class="isToolPage ? 'pt-2' : ''">
      <span
        v-if="!collapsed"
        class="mb-1 px-2 text-xs font-medium uppercase tracking-wider"
        :style="{ color: 'var(--text-muted)' }"
      >
        分类
      </span>
      <button
        v-for="item in categories"
        :key="item.id"
        class="flex h-10 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm transition-colors duration-150"
        :class="
          activeCategory === item.id
            ? 'bg-[rgba(99,102,241,0.15)] text-[#6366f1]'
            : 'hover:bg-[var(--border)]'
        "
        :style="activeCategory !== item.id ? { color: 'var(--text-secondary)' } : {}"
        :title="collapsed ? item.label : undefined"
        @click="handleSelect(item.id)"
      >
        <UIcon :name="item.icon" class="shrink-0" size="18" />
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
          :key="tool.id"
          class="group flex h-9 cursor-pointer items-center gap-2 rounded-lg px-1.5 text-[13px] transition-colors duration-150"
          :class="
            activeToolId === tool.id
              ? 'bg-[rgba(99,102,241,0.12)]'
              : 'hover:bg-[var(--bg-card-hover)]'
          "
          :style="{ color: activeToolId === tool.id ? '#6366f1' : 'var(--text-secondary)' }"
          :title="tool.name"
          @click="emit('openTool', tool.id)"
        >
          <span
            class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md"
            :style="{
              backgroundColor: `${tool.accentColor}1f`,
              color: tool.accentColor
            }"
          >
            <UIcon :name="tool.icon" size="13" />
          </span>
          <span class="truncate whitespace-nowrap">{{ tool.name }}</span>
          <span
            class="ml-auto flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded opacity-0 transition-opacity duration-150 hover:bg-[var(--border)] hover:text-red-400 group-hover:opacity-100"
            :style="{ color: 'var(--text-muted)' }"
            title="取消固定"
            @click.stop="emit('unpinTool', tool.id)"
          >
            <UIcon name="i-heroicons-x-mark" size="12" />
          </span>
        </button>
        <!-- 空态 -->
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
        :key="tool.id"
        class="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors"
        :class="
          activeToolId === tool.id ? 'bg-[rgba(99,102,241,0.15)]' : 'hover:bg-[var(--border)]'
        "
        :style="{
          color: activeToolId === tool.id ? '#6366f1' : 'var(--text-secondary)'
        }"
        :title="tool.name"
        @click="emit('openTool', tool.id)"
      >
        <UIcon :name="tool.icon" size="18" />
      </button>
    </div>

    <!-- 底部：窗口控制（工具页）/ 收起/固定按钮 -->
    <div class="mt-auto border-t px-3 py-3" :style="{ borderColor: 'var(--border)' }">
      <!-- 工具页：窗口最小化/最大化/关闭（替代隐藏的应用工具栏） -->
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
        <!-- 固定/取消固定按钮（仅收起时显示） -->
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
        <!-- 收起/展开按钮 -->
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
