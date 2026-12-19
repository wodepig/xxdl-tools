<script setup lang="ts">
/**
 * 工具选择器：侧栏分类点击后的右侧面板，以及标签栏「新增」的锚定弹层共用同一份
 * 启用工具清单、搜索、排序和“已开”提示。本组件只发出 select，不自行决定目标栏。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useWorkbenchStore } from '../../../stores/workbenchStore'
import { safeHeroicon } from '../../../utils/heroicons'

interface PickerAnchor {
  left: number
  right: number
  top: number
  bottom: number
  width: number
  height: number
}

const props = withDefaults(
  defineProps<{
    category?: string | null
    placement?: 'panel' | 'popover'
    anchorRect?: PickerAnchor | null
    openToolIds: string[]
  }>(),
  {
    category: null,
    placement: 'panel',
    anchorRect: null
  }
)
const emit = defineEmits<{ select: [toolId: string]; close: [] }>()

const workbench = useWorkbenchStore()
const keyword = ref('')
const rootRef = ref<HTMLElement | null>(null)
const popoverStyle = ref<Record<string, string>>({})
const isPopover = computed(() => props.placement === 'popover')

const categoryLabel = computed(() => {
  if (!props.category || props.category === 'all')
    return isPopover.value ? '新增标签页' : '全部工具'
  return workbench.categories.value.find((c) => c.code === props.category)?.label || props.category
})
const openSet = computed(() => new Set(props.openToolIds))
const list = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  const category = props.category
  return workbench.tools.value
    .filter((t) => t.enabled)
    .filter((t) => !category || category === 'all' || t.effectiveCategory === category)
    .filter((t) => {
      if (!kw) return true
      return (
        t.name.toLowerCase().includes(kw) ||
        t.description.toLowerCase().includes(kw) ||
        (t.tags ?? []).some((tag) => tag.toLowerCase().includes(kw))
      )
    })
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
})

function updatePopoverPosition(): void {
  if (!isPopover.value) return
  const anchor = props.anchorRect
  const padding = 8
  const width = Math.min(320, window.innerWidth - padding * 2)
  const rawLeft = anchor ? anchor.right - width : padding
  const left = Math.max(padding, Math.min(rawLeft, window.innerWidth - width - padding))
  const top = Math.max(padding, (anchor?.bottom ?? padding) + 6)
  popoverStyle.value = {
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    maxHeight: `${Math.max(160, window.innerHeight - top - padding)}px`
  }
}

function onDocumentPointerDown(event: PointerEvent): void {
  if (!isPopover.value) return
  if (rootRef.value?.contains(event.target as Node)) return
  emit('close')
}
function onDocumentKeyDown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  emit('close')
}

onMounted(() => {
  updatePopoverPosition()
  window.addEventListener('resize', updatePopoverPosition)
  window.addEventListener('pointerdown', onDocumentPointerDown, true)
  window.addEventListener('keydown', onDocumentKeyDown, true)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', updatePopoverPosition)
  window.removeEventListener('pointerdown', onDocumentPointerDown, true)
  window.removeEventListener('keydown', onDocumentKeyDown, true)
})

watch(
  () => [props.placement, props.anchorRect?.left, props.anchorRect?.top, props.anchorRect?.bottom],
  async () => {
    await nextTick()
    updatePopoverPosition()
  }
)
</script>

<template>
  <aside
    ref="rootRef"
    class="tw-picker"
    :class="isPopover ? 'is-popover' : 'is-panel'"
    :style="isPopover ? popoverStyle : undefined"
    aria-label="工具列表"
  >
    <div class="tw-picker-head">
      <div class="tw-picker-title">
        <span>{{ categoryLabel }}</span>
        <span class="tw-picker-count">{{ list.length }} 个工具</span>
      </div>
      <button class="tw-picker-close" type="button" title="关闭工具列表" @click="emit('close')">
        <UIcon name="i-heroicons-x-mark" :size="15" />
      </button>
    </div>
    <div class="tw-picker-search">
      <UIcon name="i-heroicons-magnifying-glass" :size="14" />
      <input v-model="keyword" placeholder="搜索工具…" aria-label="搜索工具" />
    </div>
    <div class="tw-picker-list">
      <button
        v-for="tool in list"
        :key="tool.toolId"
        class="tw-picker-item"
        type="button"
        :title="tool.description || tool.name"
        @click="emit('select', tool.toolId)"
      >
        <span class="tw-picker-ico"><UIcon :name="safeHeroicon(tool.icon)" :size="16" /></span>
        <span class="tw-picker-main">
          <b>{{ tool.name }}</b>
          <i>{{ tool.description || '暂无描述' }}</i>
        </span>
        <span v-if="openSet.has(tool.toolId)" class="tw-picker-open">已开</span>
        <UIcon name="i-heroicons-arrow-right" :size="13" class="tw-picker-arrow" />
      </button>
      <div v-if="!list.length" class="tw-picker-empty">
        {{ keyword ? '没有匹配的工具' : '这个分类下还没有启用的工具' }}
      </div>
    </div>
  </aside>
</template>
