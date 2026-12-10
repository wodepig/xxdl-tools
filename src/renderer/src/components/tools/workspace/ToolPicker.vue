<script setup lang="ts">
/** 工具工作区右侧的工具选择面板：按侧栏分类快速打开工具，不离开当前工作区。 */
import { computed, ref } from 'vue'
import { useWorkbenchStore } from '../../../stores/workbenchStore'
import { safeHeroicon } from '../../../utils/heroicons'

const props = defineProps<{
  category: string
  openToolIds: string[]
}>()
const emit = defineEmits<{ open: [toolId: string]; close: [] }>()

const workbench = useWorkbenchStore()
const keyword = ref('')

const categoryLabel = computed(() => {
  if (props.category === 'all') return '全部工具'
  return workbench.categories.value.find((c) => c.code === props.category)?.label || props.category
})
const openSet = computed(() => new Set(props.openToolIds))
const list = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  return workbench.tools.value
    .filter((t) => t.enabled)
    .filter((t) => props.category === 'all' || t.effectiveCategory === props.category)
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
</script>

<template>
  <aside class="tw-picker" aria-label="工具列表">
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
        @click="emit('open', tool.toolId)"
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
