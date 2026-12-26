<script setup lang="ts">
/**
 * 提示词只读富文本：普通文字原样显示，资料引用显示为紧凑标签。
 * mode='summary' 在保留引用标签的前提下按可见文字截断，避免截断资料 ID。
 */
import { computed } from 'vue'
import { parsePromptContent, type PromptAssetLookup } from '../../../../shared/promptAssetRefs'
import { openPromptAssetPopover } from '../../composables/usePromptAssetPopover'
import type { PromptAssetPopoverAnchor } from '../../composables/usePromptAssetPopover'

type ReferenceState = '' | 'archived' | 'deleted' | 'missing'

type DisplaySegment =
  | { kind: 'text'; text: string }
  | {
      kind: 'asset'
      id: string
      label: string
      state: ReferenceState
    }

const props = withDefaults(
  defineProps<{
    text: string
    lookup: PromptAssetLookup
    mode?: 'full' | 'summary'
    summaryMax?: number
  }>(),
  { mode: 'full', summaryMax: 30 }
)

function referenceState(id: string): { label: string; state: ReferenceState } {
  const asset = props.lookup.get(id)
  if (!asset) return { label: '资料不存在', state: 'missing' }
  if (asset.isDeleted) return { label: asset.label || '未命名资料', state: 'deleted' }
  if (asset.isArchived) return { label: asset.label || '未命名资料', state: 'archived' }
  return { label: asset.label || '未命名资料', state: '' }
}

const fullSegments = computed<DisplaySegment[]>(() =>
  parsePromptContent(props.text).map((segment) => {
    if (segment.kind === 'text' || segment.kind === 'literalRef') {
      return { kind: 'text', text: segment.text }
    }
    const ref = referenceState(segment.id)
    return { kind: 'asset', id: segment.id, label: ref.label, state: ref.state }
  })
)

function normalizeSummaryText(text: string): string {
  return text
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/\r?\n+/g, ' ⏎ ')
}

const summarySegments = computed<DisplaySegment[]>(() => {
  const normalized: DisplaySegment[] = []
  for (const segment of fullSegments.value) {
    if (segment.kind === 'text') {
      const text = normalizeSummaryText(segment.text)
      if (!text) continue
      const prev = normalized[normalized.length - 1]
      if (prev?.kind === 'text') prev.text += text
      else normalized.push({ kind: 'text', text })
    } else {
      normalized.push(segment)
    }
  }

  const out: DisplaySegment[] = []
  let used = 0
  let cut = false
  const max = props.summaryMax
  for (const segment of normalized) {
    if (segment.kind === 'asset') {
      if (cut) break
      out.push(segment)
      used += segment.label.length + 1
      continue
    }
    let text = segment.text
    if (used === 0) {
      text = text.trimStart()
    }
    const remaining = max - used
    if (remaining <= 0) {
      if (text) cut = true
      break
    }
    const chars = Array.from(text)
    if (chars.length > remaining) {
      out.push({ kind: 'text', text: chars.slice(0, remaining).join('') })
      cut = true
      break
    }
    if (text) {
      out.push({ kind: 'text', text })
      used += chars.length
    }
  }
  if (cut) {
    const last = out[out.length - 1]
    if (last?.kind === 'text') last.text = last.text.trimEnd() + '…'
    else out.push({ kind: 'text', text: '…' })
  } else {
    const first = out[0]
    if (first?.kind === 'text') first.text = first.text.trimStart()
    const last = out[out.length - 1]
    if (last?.kind === 'text') last.text = last.text.trimEnd()
  }
  return out
})

const segments = computed(() =>
  props.mode === 'summary' ? summarySegments.value : fullSegments.value
)

function onAssetClick(event: MouseEvent, id: string): void {
  // 拖选正文经过引用时不打开浮层；普通点击才触发。
  const selection = window.getSelection()
  if (selection && !selection.isCollapsed && selection.toString().trim()) return
  const target = event.currentTarget as HTMLElement
  openPromptAssetPopover(id, target.getBoundingClientRect() as PromptAssetPopoverAnchor)
}
</script>

<template>
  <span class="prompt-content">
    <template v-for="(segment, index) in segments" :key="index">
      <template v-if="segment.kind === 'text'">{{ segment.text }}</template>
      <button
        v-else
        type="button"
        class="prompt-asset-ref"
        :class="{
          'is-missing': segment.state === 'missing',
          'is-deleted': segment.state === 'deleted',
          'is-archived': segment.state === 'archived'
        }"
        :data-prompt-asset-id="segment.id"
        data-asset-ref-trigger
        :disabled="segment.state === 'missing'"
        :title="
          segment.state === 'missing'
            ? `资料已不存在：${segment.id}`
            : `查看资料原文：${segment.label}`
        "
        @click.stop="onAssetClick($event, segment.id)"
      >
        <UIcon
          :name="
            segment.state === 'missing'
              ? 'i-heroicons-exclamation-triangle'
              : 'i-heroicons-bookmark'
          "
          :size="11"
        />
        <span>@{{ segment.label }}</span>
        <span v-if="segment.state === 'deleted'" class="prompt-asset-ref-flag">已删除</span>
        <span v-else-if="segment.state === 'archived'" class="prompt-asset-ref-flag">已归档</span>
      </button>
    </template>
  </span>
</template>
