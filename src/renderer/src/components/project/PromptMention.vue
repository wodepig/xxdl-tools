<script setup lang="ts">
/**
 * 主提示词中的 @ 资料库提及。
 *
 * 行为：textarea 中输入 @ 后，在本项目资料库里按「名称 / 路径 / 类型 / 标签 / 备注」
 * 实时筛选，浮层跟随光标；选中条目后把 `@搜索词` 替换为
 * `资料名称 @位置引用 `，不做自动展开、不读文件内容、不写 project_link。
 *
 * 资料数据由调用方传入（项目模式用 projectAssets，未绑定项目模式用 publicAssets），
 * 因此本组件不新增 IPC、不重复查库。浮层 Teleport 到 body，避免被三栏容器裁切。
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { ASSET_CATEGORY_LABELS } from '../../../../shared/types/project'
import type { ProjectAsset } from '../../../../shared/types/project'
import { assetMentionText, assetRefLabel, scoreProjectAsset } from './form-utils'

const props = withDefaults(
  defineProps<{
    textarea: HTMLTextAreaElement | null
    assets: ProjectAsset[]
    /** 候选资料范围：project = 当前项目私有资料；public = 公共资料库 */
    scope?: 'project' | 'public'
  }>(),
  { scope: 'project' }
)

interface MentionReplacement {
  start: number
  end: number
  text: string
  caret?: number
  focus?: boolean
}
interface MentionResult {
  asset: ProjectAsset
  score: number
}
interface ParsedMention {
  start: number
  end: number
  query: string
}

const emit = defineEmits<{ replace: [payload: MentionReplacement] }>()

const open = ref(false)
const composing = ref(false)
const mentionStart = ref(-1)
const mentionEnd = ref(-1)
const activeQuery = ref('')
const activeIndex = ref(0)
const mirrorText = ref('')
const panelStyle = ref<Record<string, string>>({})
const dismissed = ref<{ start: number; caret: number } | null>(null)
/** 插入后 textarea 会重新聚焦，短暂屏蔽一次同步，避免把已插入的引用误判成新 @ */
let suppressSync = false

const mirrorRef = ref<HTMLDivElement | null>(null)
const markerRef = ref<HTMLSpanElement | null>(null)
const panelRef = ref<HTMLDivElement | null>(null)
const listRef = ref<HTMLDivElement | null>(null)
const searchInputRef = ref<HTMLInputElement | null>(null)

const results = computed<MentionResult[]>(() => {
  const arr = props.assets
    .filter((a) => !a.isArchived && !a.isDeleted)
    .map((a) => ({ asset: a, score: scoreProjectAsset(a, activeQuery.value) }))
    .filter((r) => r.score > 0)
  arr.sort(
    (x, y) =>
      y.score - x.score ||
      x.asset.sortOrder - y.asset.sortOrder ||
      x.asset.id.localeCompare(y.asset.id)
  )
  return arr.slice(0, 60)
})

watch(
  () => results.value.map((r) => r.asset.id).join('|'),
  () => {
    activeIndex.value = 0
    void nextTick(scrollActiveIntoView)
  }
)

function closePanel(): void {
  open.value = false
  mirrorText.value = ''
  activeIndex.value = 0
}

function dismissPanel(): void {
  const el = props.textarea
  dismissed.value = { start: mentionStart.value, caret: el?.selectionStart ?? -1 }
  closePanel()
  el?.focus()
}

function parseMention(el: HTMLTextAreaElement, caret: number): ParsedMention | null {
  if ((el.selectionEnd ?? caret) !== caret) return null
  const before = el.value.slice(0, caret)
  const at = before.lastIndexOf('@')
  if (at < 0) return null
  const query = before.slice(at + 1)
  // 已插入的完整代码引用不再触发候选；也不在换行、邮箱中间触发
  if (query.length > 80 || /[\r\n@]/.test(query)) return null
  if (/^(?:[/\\]|[A-Za-z]:[\\/])/.test(query) || /#L\d+/.test(query)) return null
  const prev = at > 0 ? before.charAt(at - 1) : ''
  if (prev && /[A-Za-z0-9._-]/.test(prev)) return null
  return { start: at, end: caret, query }
}

function syncFromTextarea(): void {
  const el = props.textarea
  if (!el || composing.value || suppressSync) return
  // 浮层内搜索框正在编辑时，由 onPanelSearchInput 维护文本，避免把旧 query 写回输入框
  if (open.value && document.activeElement === searchInputRef.value) {
    schedulePosition()
    return
  }
  const caret = el.selectionStart ?? 0
  const parsed = parseMention(el, caret)
  const d = dismissed.value
  if (d && parsed && parsed.start === d.start && caret === d.caret) return
  dismissed.value = null
  if (!parsed) {
    closePanel()
    return
  }
  mentionStart.value = parsed.start
  mentionEnd.value = parsed.end
  activeQuery.value = parsed.query
  mirrorText.value = el.value.slice(0, caret)
  open.value = true
  refreshGeometry()
}

function refreshGeometry(): void {
  void nextTick(() => {
    prepareMirror()
    updatePanelPosition()
    schedulePosition()
  })
}

function prepareMirror(): void {
  const el = props.textarea
  const mir = mirrorRef.value
  if (!el || !mir) return
  const cs = getComputedStyle(el)
  const rect = el.getBoundingClientRect()
  const names = [
    'box-sizing',
    'padding-top',
    'padding-right',
    'padding-bottom',
    'padding-left',
    'border-top-width',
    'border-right-width',
    'border-bottom-width',
    'border-left-width',
    'font-family',
    'font-size',
    'font-weight',
    'font-style',
    'line-height',
    'letter-spacing',
    'text-indent',
    'text-transform',
    'text-align',
    'white-space',
    'overflow-wrap',
    'word-break',
    'tab-size',
    'font-variant-ligatures'
  ]
  for (const name of names) {
    const value = cs.getPropertyValue(name)
    if (value) mir.style.setProperty(name, value)
  }
  mir.style.setProperty('position', 'fixed')
  mir.style.setProperty('left', `${rect.left}px`)
  mir.style.setProperty('top', `${rect.top}px`)
  mir.style.setProperty('width', `${rect.width}px`)
  mir.style.setProperty('height', `${rect.height}px`)
  mir.style.setProperty('box-sizing', 'border-box')
  mir.style.setProperty('visibility', 'hidden')
  mir.style.setProperty('pointer-events', 'none')
  mir.style.setProperty('z-index', '-1')
  mir.style.setProperty('overflow', 'hidden')
  mir.style.setProperty('white-space', 'pre-wrap')
  mir.style.setProperty('overflow-wrap', 'break-word')
  mir.style.setProperty('word-break', 'break-word')
  mir.style.setProperty('min-height', '0')
  mir.style.setProperty('resize', 'none')
  mir.scrollTop = el.scrollTop
  mir.scrollLeft = el.scrollLeft
}

let rafId = 0
function schedulePosition(): void {
  if (rafId) cancelAnimationFrame(rafId)
  rafId = requestAnimationFrame(() => {
    rafId = 0
    updatePanelPosition()
  })
}

function updatePanelPosition(): void {
  const el = props.textarea
  if (!el || !open.value) return
  const area = el.getBoundingClientRect()
  const marker = markerRef.value?.getBoundingClientRect()
  const caretLeft = marker?.left ?? area.left + 12
  const caretTop = marker?.top ?? area.top + 12
  const caretBottom = marker?.bottom ?? caretTop + 18
  const width = Math.min(380, Math.max(240, window.innerWidth - 16))
  const maxLeft = Math.max(8, window.innerWidth - width - 8)
  const left = Math.min(Math.max(caretLeft, 8), maxLeft)
  const panelHeight = panelRef.value?.offsetHeight || 280
  let top = caretBottom + 6
  if (top + panelHeight > window.innerHeight - 8) {
    top = Math.max(8, caretTop - panelHeight - 6)
  }
  top = Math.min(top, Math.max(8, window.innerHeight - panelHeight - 8))
  panelStyle.value = {
    left: `${Math.round(left)}px`,
    top: `${Math.round(top)}px`,
    width: `${width}px`
  }
}

function onPanelSearchInput(e: Event): void {
  const input = e.target as HTMLInputElement
  const raw = input.value
  const clean = raw.replace(/[\r\n@]/g, '').slice(0, 80)
  if (clean !== raw) input.value = clean
  const oldEnd = mentionEnd.value
  activeQuery.value = clean
  mentionEnd.value = mentionStart.value + 1 + clean.length
  emit('replace', {
    start: mentionStart.value,
    end: oldEnd,
    text: `@${clean}`,
    caret: mentionEnd.value,
    focus: false
  })
  schedulePosition()
}

function itemTitle(a: ProjectAsset): string {
  return [a.label, assetRefLabel(a), a.note].filter(Boolean).join('\n')
}

function selectAsset(a: ProjectAsset): void {
  suppressSync = true
  emit('replace', {
    start: mentionStart.value,
    end: mentionEnd.value,
    text: `${assetMentionText(a)} `,
    focus: true
  })
  dismissed.value = null
  closePanel()
  void nextTick(() => {
    suppressSync = false
  })
}

function move(delta: number): void {
  const len = results.value.length
  if (!len) return
  activeIndex.value = (activeIndex.value + delta + len) % len
  scrollActiveIntoView()
}

function scrollActiveIntoView(): void {
  void nextTick(() => {
    listRef.value
      ?.querySelector<HTMLElement>(`[data-mention-index="${activeIndex.value}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  })
}

function handleMentionKeydown(e: KeyboardEvent): void {
  if (!open.value) return
  switch (e.key) {
    case 'ArrowDown':
      e.preventDefault()
      e.stopPropagation()
      move(1)
      break
    case 'ArrowUp':
      e.preventDefault()
      e.stopPropagation()
      move(-1)
      break
    case 'Enter':
    case 'Tab':
      if (results.value.length) {
        e.preventDefault()
        e.stopPropagation()
        selectAsset(results.value[activeIndex.value].asset)
      } else if (e.key === 'Tab') {
        dismissed.value = null
        closePanel()
      }
      break
    case 'Escape':
      e.preventDefault()
      e.stopPropagation()
      dismissPanel()
      break
  }
}

function onTextareaKeydown(e: KeyboardEvent): void {
  if (!open.value || composing.value) return
  if (['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(e.key)) {
    handleMentionKeydown(e)
  }
}
function onTextareaKeyup(e: KeyboardEvent): void {
  if (composing.value) return
  if (['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(e.key)) return
  syncFromTextarea()
}
function onTextareaInput(): void {
  if (!composing.value) syncFromTextarea()
}
function onTextareaCompositionStart(): void {
  composing.value = true
}
function onTextareaCompositionEnd(): void {
  composing.value = false
  syncFromTextarea()
}
function onTextareaClick(): void {
  syncFromTextarea()
}
function onTextareaFocus(): void {
  syncFromTextarea()
}
function onTextareaSelect(): void {
  syncFromTextarea()
}
function onTextareaScroll(): void {
  if (open.value) schedulePosition()
}

function onDocumentPointerDown(e: PointerEvent): void {
  if (!open.value) return
  const target = e.target as Node | null
  if (!target) return
  if (props.textarea?.contains(target)) return
  if (panelRef.value?.contains(target)) return
  dismissed.value = null
  closePanel()
}
function onWindowResize(): void {
  if (open.value) schedulePosition()
}
function onWindowScroll(): void {
  if (open.value) schedulePosition()
}

let boundEl: HTMLTextAreaElement | null = null
function unbindTextarea(): void {
  if (!boundEl) return
  boundEl.removeEventListener('input', onTextareaInput)
  boundEl.removeEventListener('keyup', onTextareaKeyup)
  boundEl.removeEventListener('keydown', onTextareaKeydown as EventListener, true)
  boundEl.removeEventListener('compositionstart', onTextareaCompositionStart)
  boundEl.removeEventListener('compositionend', onTextareaCompositionEnd)
  boundEl.removeEventListener('click', onTextareaClick)
  boundEl.removeEventListener('focus', onTextareaFocus)
  boundEl.removeEventListener('select', onTextareaSelect)
  boundEl.removeEventListener('scroll', onTextareaScroll)
  boundEl = null
}
function bindTextarea(el: HTMLTextAreaElement | null): void {
  unbindTextarea()
  if (!el) return
  boundEl = el
  el.addEventListener('input', onTextareaInput)
  el.addEventListener('keyup', onTextareaKeyup)
  el.addEventListener('keydown', onTextareaKeydown as EventListener, true)
  el.addEventListener('compositionstart', onTextareaCompositionStart)
  el.addEventListener('compositionend', onTextareaCompositionEnd)
  el.addEventListener('click', onTextareaClick)
  el.addEventListener('focus', onTextareaFocus)
  el.addEventListener('select', onTextareaSelect)
  el.addEventListener('scroll', onTextareaScroll)
}

watch(() => props.textarea, (el) => bindTextarea(el), { immediate: true })
window.addEventListener('pointerdown', onDocumentPointerDown as EventListener, true)
window.addEventListener('resize', onWindowResize)
window.addEventListener('scroll', onWindowScroll, true)

onBeforeUnmount(() => {
  unbindTextarea()
  window.removeEventListener('pointerdown', onDocumentPointerDown as EventListener, true)
  window.removeEventListener('resize', onWindowResize)
  window.removeEventListener('scroll', onWindowScroll, true)
  if (rafId) cancelAnimationFrame(rafId)
})
</script>

<template>
  <Teleport to="body">
    <div v-if="open" ref="mirrorRef" class="pf-mention-mirror" aria-hidden="true">
      <span>{{ mirrorText }}</span><span ref="markerRef" class="pf-mention-marker">&#8203;</span>
    </div>

    <div
      v-if="open"
      ref="panelRef"
      class="pf-mention-panel"
      :style="panelStyle"
      @keydown="handleMentionKeydown"
      @pointerdown.stop
    >
      <div class="pf-mention-head">
        <UIcon name="i-heroicons-magnifying-glass" :size="14" />
        <input
          ref="searchInputRef"
          class="pf-search pf-mention-search"
          :value="activeQuery"
          type="search"
          maxlength="80"
          placeholder="搜索名称 / 路径 / 标签…"
          @input="onPanelSearchInput"
        />
        <span class="pf-mention-scope">{{ props.scope === 'public' ? '公共资料' : '仅本项目' }}</span>
      </div>

      <div ref="listRef" class="pf-mention-list">
        <div v-if="!assets.length" class="pf-mention-empty">
          {{ props.scope === 'public' ? '公共资料库暂无条目，可先到「资料库」添加。' : '当前项目暂无资料条目，可先到「资料库」添加。' }}
        </div>
        <div v-else-if="!results.length" class="pf-mention-empty">
          没有匹配的资料，换个关键词试试。
        </div>
        <button
          v-for="(r, index) in results"
          :key="r.asset.id"
          type="button"
          class="pf-mention-item"
          :class="{ 'pf-mention-item-active': activeIndex === index }"
          :data-mention-index="index"
          :title="itemTitle(r.asset)"
          @mouseenter="activeIndex = index"
          @click="selectAsset(r.asset)"
        >
          <div class="pf-mention-label">{{ r.asset.label }}</div>
          <div class="pf-mention-ref">{{ assetRefLabel(r.asset) }}</div>
          <div class="pf-mention-meta">
            <span class="pf-chip">{{ ASSET_CATEGORY_LABELS[r.asset.category] }}</span>
            <span v-if="r.asset.note" class="pf-mention-note">{{ r.asset.note }}</span>
          </div>
        </button>
      </div>

      <div class="pf-mention-foot">
        <span>↑↓ 选择</span>
        <span>Enter / Tab 插入</span>
        <span>Esc 关闭</span>
      </div>
    </div>
  </Teleport>
</template>
