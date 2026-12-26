<script setup lang="ts">
/**
 * 全局唯一的资料引用浮层。由点击引用标签/编辑器内引用触发，
 * 只读展示资料的当前原文，不把原文里的预览内容再次解析成引用。
 */
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { ASSET_CATEGORY_LABELS } from '../../../../shared/types/project'
import { useProjectStore } from '../../stores/projectStore'
import { usePromptAssetPopover } from '../../composables/usePromptAssetPopover'
import { resolvedPromptCopySelection } from '../../composables/promptAssetDom'

const store = useProjectStore()
const { state, close } = usePromptAssetPopover()
const asset = computed(() =>
  state.assetId ? store.assetLookup.value.get(state.assetId) : undefined
)
const stateLabel = computed(() => {
  const item = asset.value
  if (!item) return ''
  if (item.isDeleted) return '已删除'
  if (item.isArchived) return '已归档'
  return ''
})
const popStyle = computed(() => {
  if (!state.assetId) return {}
  const viewportW = window.innerWidth
  const viewportH = window.innerHeight
  const width = Math.min(380, viewportW - 16)
  const left = Math.min(Math.max(8, state.anchor.left), Math.max(8, viewportW - width - 8))
  const estimatedH = 300
  let top = state.anchor.bottom + 8
  if (top + estimatedH > viewportH - 8) {
    top = Math.max(8, state.anchor.top - estimatedH - 8)
  }
  return { left: `${left}px`, top: `${top}px`, width: `${width}px` }
})

function onPointerDown(event: PointerEvent): void {
  const target = event.target as Element | null
  if (target?.closest('[data-asset-ref-trigger], .prompt-asset-popover')) return
  close()
}
function onKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape') close()
}
function onScroll(event: Event): void {
  const target = event.target as Element | null
  if (target?.closest?.('.prompt-asset-popover')) return
  close()
}
function onResize(): void {
  close()
}
/** 提示词内容可能在任务列表或项目详情中；这个常驻组件统一接管带引用的划线复制。 */
function onCopy(event: ClipboardEvent): void {
  const text = resolvedPromptCopySelection(event, store.assetLookup.value)
  if (text === null || !event.clipboardData) return
  event.preventDefault()
  event.clipboardData.setData('text/plain', text)
}

onMounted(() => {
  document.addEventListener('pointerdown', onPointerDown, true)
  document.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('scroll', onScroll, true)
  window.addEventListener('resize', onResize)
  document.addEventListener('copy', onCopy, true)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPointerDown, true)
  document.removeEventListener('keydown', onKeyDown, true)
  window.removeEventListener('scroll', onScroll, true)
  window.removeEventListener('resize', onResize)
  document.removeEventListener('copy', onCopy, true)
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="state.assetId"
      class="prompt-asset-popover"
      :style="popStyle"
      role="dialog"
      aria-label="资料库引用原文"
      @pointerdown.stop
    >
      <template v-if="asset">
        <div class="prompt-asset-popover-head">
          <span class="prompt-asset-popover-icon"
            ><UIcon name="i-heroicons-book-open" :size="15"
          /></span>
          <div class="prompt-asset-popover-title">
            <strong>{{ asset.label || '未命名资料' }}</strong>
            <span>{{ ASSET_CATEGORY_LABELS[asset.category] }}</span>
          </div>
          <span v-if="stateLabel" class="prompt-asset-popover-state">{{ stateLabel }}</span>
        </div>
        <div class="prompt-asset-popover-body">{{ asset.content || '（正文为空）' }}</div>
        <div class="prompt-asset-popover-foot">引用的资料原文，复制提示词时会展开这段内容</div>
      </template>
      <template v-else>
        <div class="prompt-asset-popover-head">
          <span class="prompt-asset-popover-icon is-missing"
            ><UIcon name="i-heroicons-exclamation-triangle" :size="15"
          /></span>
          <div class="prompt-asset-popover-title">
            <strong>资料不存在</strong>
            <span>{{ state.assetId }}</span>
          </div>
        </div>
        <div class="prompt-asset-popover-body is-missing">
          该引用对应的资料已被彻底删除，无法查看或展开原文。复制时会保留原始引用格式。
        </div>
      </template>
    </div>
  </Teleport>
</template>
