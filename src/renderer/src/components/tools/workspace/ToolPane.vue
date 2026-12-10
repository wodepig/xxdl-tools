<script setup lang="ts">
/**
 * 工具工作区的一栏：标签栏 + 工具内容。
 *
 * 关键点：已经访问过的标签用 v-show 隐藏在同一个 pane 内，组件实例不销毁，
 * 因此 Base64 输入、JSON 输入、滚动位置等切换标签后仍然保留。
 */
import { computed, nextTick, reactive, ref, watch } from 'vue'
import type { Component } from 'vue'
import { useWorkbenchStore } from '../../../stores/workbenchStore'
import type { ToolPaneId } from '../../../stores/toolWorkspaceStore'
import { useToast } from '../../../composables/useToast'
import { loadToolComponent } from '../../../utils/toolComponents'
import { safeHeroicon } from '../../../utils/heroicons'
import type { WorkbenchTool } from '../../../../../shared/types/workbench'

const props = defineProps<{
  pane: ToolPaneId
  tabs: string[]
  activeId: string | null
  focused: boolean
}>()
const emit = defineEmits<{
  activate: [toolId: string]
  close: [toolId: string]
  focus: []
}>()

const workbench = useWorkbenchStore()
const { notify } = useToast()

const components = reactive<Record<string, Component>>({})
const mounted = reactive(new Set<string>())
const loading = reactive(new Set<string>())
const tabbarRef = ref<HTMLElement | null>(null)

function metaOf(toolId: string): WorkbenchTool | undefined {
  return workbench.tools.value.find((t) => t.toolId === toolId)
}
function titleOf(toolId: string): string {
  return metaOf(toolId)?.name || toolId
}
function iconOf(toolId: string): string {
  return safeHeroicon(metaOf(toolId)?.icon)
}
const isEmpty = computed(() => props.tabs.length === 0)
const hasActive = computed(() => !!props.activeId && props.tabs.includes(props.activeId))

async function ensureComponent(toolId: string): Promise<void> {
  if (components[toolId] || loading.has(toolId)) return
  loading.add(toolId)
  try {
    const comp = await loadToolComponent(toolId)
    if (!comp) {
      notify(`工具「${titleOf(toolId)}」加载失败`, 'error')
      emit('close', toolId)
      return
    }
    components[toolId] = comp
  } catch {
    notify(`工具「${titleOf(toolId)}」加载失败`, 'error')
    emit('close', toolId)
  } finally {
    loading.delete(toolId)
  }
}

function scrollActiveIntoView(): void {
  void nextTick(() => {
    const active = tabbarRef.value?.querySelector<HTMLElement>('.tw-tab.active')
    active?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  })
}

watch(
  () => [props.activeId, props.tabs.join('|')] as const,
  () => {
    // 关闭的标签释放实例引用
    const live = new Set(props.tabs)
    for (const id of Object.keys(components)) {
      if (!live.has(id)) {
        delete components[id]
        mounted.delete(id)
      }
    }
    if (props.activeId && live.has(props.activeId)) {
      mounted.add(props.activeId)
      void ensureComponent(props.activeId)
      scrollActiveIntoView()
    }
  },
  { immediate: true }
)

function onTabClick(toolId: string): void {
  emit('focus')
  emit('activate', toolId)
}
function onTabClose(toolId: string, ev: Event): void {
  ev.stopPropagation()
  emit('close', toolId)
}
function onTabAuxClick(toolId: string, ev: MouseEvent): void {
  if (ev.button === 1) {
    ev.preventDefault()
    emit('close', toolId)
  }
}
function onTabKeydown(toolId: string, ev: KeyboardEvent): void {
  if (ev.key === 'Enter' || ev.key === ' ') {
    ev.preventDefault()
    onTabClick(toolId)
  }
}

/** 切换分栏/激活工具后，越窄的工具需要重新测量响应式布局 */
defineExpose({ refresh: () => window.dispatchEvent(new Event('resize')) })
</script>

<template>
  <div class="tw-pane" :class="{ 'is-focused': focused }" @pointerdown="emit('focus')">
    <div ref="tabbarRef" class="tw-tabbar" role="tablist" :aria-label="pane === 'left' ? '左栏工具标签' : '右栏工具标签'">
      <div
        v-for="id in tabs"
        :key="id"
        class="tw-tab"
        :class="{ active: id === activeId }"
        role="tab"
        tabindex="0"
        :aria-selected="id === activeId"
        :title="titleOf(id)"
        :data-tab-id="id"
        @click="onTabClick(id)"
        @auxclick="onTabAuxClick(id, $event)"
        @keydown="onTabKeydown(id, $event)"
      >
        <UIcon :name="iconOf(id)" :size="14" class="tw-tab-ico" />
        <span class="tw-tab-name">{{ titleOf(id) }}</span>
        <button class="tw-tab-close" type="button" title="关闭标签" @click="onTabClose(id, $event)">
          <UIcon name="i-heroicons-x-mark" :size="12" />
        </button>
      </div>
      <span v-if="isEmpty" class="tw-tabbar-empty">{{ pane === 'left' ? '左栏' : '右栏' }}</span>
    </div>

    <div class="tw-pane-body">
      <div
        v-for="id in tabs"
        v-show="id === activeId && mounted.has(id) && components[id]"
        :key="id"
        class="tw-tool-host"
      >
        <component :is="components[id]" v-if="components[id]" />
      </div>

      <div v-if="!hasActive" class="tw-empty">
        <UIcon name="i-heroicons-squares-plus" :size="28" />
        <p>{{ pane === 'left' ? '从左侧工具菜单打开一个工具' : '右栏为空' }}</p>
        <p class="tw-empty-sub">
          {{ pane === 'right' ? '在右栏聚焦时从左侧打开工具，即可并排使用' : '打开后会自动形成标签页' }}
        </p>
      </div>
      <div v-else-if="activeId && loading.has(activeId)" class="tw-empty">
        <UIcon name="i-heroicons-arrow-path" :size="22" class="animate-spin" />
        <p>正在加载工具…</p>
      </div>
    </div>
  </div>
</template>
