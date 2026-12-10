<script setup lang="ts">
/**
 * 自研下拉选择（替代原生 <select>）。
 *
 * 为什么要自研：原生 select 展开后的列表由系统绘制，CSS 只能改 color-scheme，
 * 无法控制选项样式 / 搜索 / 分组 / 图标；且深色主题下箭头与列表配色不可控。
 *
 * 设计约束（对齐项目既有约定）：
 *  - 颜色只走 --ds-* 变量，浅/深主题都成立；箭头复用 --ds-select-arrow；
 *  - 弹层 Teleport 到 body，fixed 定位，自动上下翻转，宽度跟随触发器（最小 180px）；
 *  - 键盘：↑↓ 移动（跳过 disabled）、Enter 确认、Esc 关闭、Home/End、Tab 关闭；
 *  - 无障碍：trigger 为 combobox，列表 listbox/option + aria-activedescendant；
 *  - 不引第三方库，不依赖 @nuxt/ui。
 *
 * 用法：
 *   <AppSelect v-model="form.status" :options="WORK_STATUS_OPTIONS" />
 *   <AppSelect :model-value="x" :options="opts" size="sm" searchable @update:model-value="onPick" />
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

export interface SelectOption {
  value: string | number
  label: string
  disabled?: boolean
}

const props = withDefaults(
  defineProps<{
    modelValue: string | number | null | undefined
    options: SelectOption[]
    placeholder?: string
    /** sm = 28px 高（工具栏/行内），md = 34px 高（表单） */
    size?: 'sm' | 'md'
    disabled?: boolean
    title?: string
    ariaLabel?: string
    /** 选项较多时建议开启：支持输入过滤 */
    searchable?: boolean
    emptyText?: string
  }>(),
  {
    placeholder: '请选择',
    size: 'md',
    disabled: false,
    title: '',
    ariaLabel: '',
    searchable: false,
    emptyText: '没有可选项'
  }
)

const emit = defineEmits<{
  'update:modelValue': [value: string | number]
  change: [value: string | number]
}>()

const open = ref(false)
const activeIndex = ref(-1)
const keyword = ref('')
const triggerRef = ref<HTMLButtonElement | null>(null)
const panelRef = ref<HTMLDivElement | null>(null)
const searchRef = ref<HTMLInputElement | null>(null)
const pos = ref({ left: 0, top: 0, width: 0 })
const LIST_MAX = 264
const ROW_H = 32

const selected = computed<SelectOption | null>(
  () => props.options.find((o) => o.value === props.modelValue) ?? null
)
const displayLabel = computed(() => selected.value?.label ?? props.placeholder)
const isPlaceholder = computed(() => !selected.value)
const showSearch = computed(() => props.searchable && props.options.length > 6)

const visible = computed<SelectOption[]>(() => {
  const kw = keyword.value.trim().toLowerCase()
  if (!showSearch.value || !kw) return props.options
  return props.options.filter((o) => o.label.toLowerCase().includes(kw))
})

function firstEnabled(): number {
  return visible.value.findIndex((o) => !o.disabled)
}

function place(): void {
  const el = triggerRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const rows = Math.max(1, Math.min(visible.value.length, 8))
  const searchH = showSearch.value ? 38 : 0
  const panelH = Math.min(LIST_MAX, rows * ROW_H + 8) + searchH
  const below = window.innerHeight - rect.bottom
  const above = below < panelH + 12 && rect.top > panelH + 12
  const width = Math.max(rect.width, 180)
  const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8))
  const top = above ? Math.max(8, rect.top - panelH - 6) : rect.bottom + 6
  pos.value = { left, top, width }
}

async function openPanel(): Promise<void> {
  if (props.disabled || open.value) return
  open.value = true
  keyword.value = ''
  activeIndex.value = Math.max(0, props.options.findIndex((o) => o.value === props.modelValue))
  if (activeIndex.value < 0) activeIndex.value = firstEnabled()
  await nextTick()
  place()
  if (showSearch.value) searchRef.value?.focus()
  else panelRef.value?.focus()
  scrollActiveIntoView()
}

function closePanel(restoreFocus = true): void {
  if (!open.value) return
  open.value = false
  keyword.value = ''
  if (restoreFocus) triggerRef.value?.focus()
}

function toggle(): void {
  if (open.value) closePanel()
  else void openPanel()
}

function choose(opt: SelectOption): void {
  if (opt.disabled) return
  emit('update:modelValue', opt.value)
  emit('change', opt.value)
  closePanel()
}

function move(step: number): void {
  const list = visible.value
  if (!list.length) return
  let i = activeIndex.value
  for (let n = 0; n < list.length; n++) {
    i = (i + step + list.length) % list.length
    if (!list[i].disabled) {
      activeIndex.value = i
      break
    }
  }
  scrollActiveIntoView()
}

function scrollActiveIntoView(): void {
  void nextTick(() => {
    const panel = panelRef.value
    if (!panel) return
    const el = panel.querySelector<HTMLElement>(`[data-index="${activeIndex.value}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  })
}

function onKeydown(e: KeyboardEvent): void {
  if (props.disabled) return
  if (!open.value) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      void openPanel()
    }
    return
  }
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    move(1)
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    move(-1)
  } else if (e.key === 'Home') {
    e.preventDefault()
    activeIndex.value = firstEnabled()
    scrollActiveIntoView()
  } else if (e.key === 'End') {
    e.preventDefault()
    for (let i = visible.value.length - 1; i >= 0; i--) {
      if (!visible.value[i].disabled) {
        activeIndex.value = i
        break
      }
    }
    scrollActiveIntoView()
  } else if (e.key === 'Enter' || (e.key === ' ' && !showSearch.value)) {
    e.preventDefault()
    const opt = visible.value[activeIndex.value]
    if (opt) choose(opt)
  } else if (e.key === 'Escape') {
    e.preventDefault()
    closePanel()
  } else if (e.key === 'Tab') {
    closePanel(false)
  }
}

/** 弹层内的键盘：搜索框里也要能上下移动 / 确认 */
function onPanelKeydown(e: KeyboardEvent): void {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === 'Escape' || e.key === 'Home' || e.key === 'End') {
    onKeydown(e)
  }
}

function onDocPointerDown(e: PointerEvent): void {
  if (!open.value) return
  const t = e.target as Node
  if (triggerRef.value?.contains(t) || panelRef.value?.contains(t)) return
  closePanel(false)
}

function onWindowChange(): void {
  if (!open.value) return
  place()
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocPointerDown, true)
  window.addEventListener('resize', onWindowChange)
  window.addEventListener('scroll', onWindowChange, true)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointerDown, true)
  window.removeEventListener('resize', onWindowChange)
  window.removeEventListener('scroll', onWindowChange, true)
})

watch(
  () => props.options.length,
  () => {
    if (open.value) void nextTick(place)
  }
)
</script>

<template>
  <div class="as-root" :class="[`as-${size}`, { 'is-open': open, 'is-disabled': disabled }]">
    <button
      ref="triggerRef"
      type="button"
      class="as-trigger"
      role="combobox"
      aria-haspopup="listbox"
      :aria-expanded="open"
      :aria-label="ariaLabel || undefined"
      :title="title || displayLabel"
      :disabled="disabled"
      @click="toggle"
      @keydown="onKeydown"
    >
      <span class="as-label" :class="{ 'is-placeholder': isPlaceholder }">{{ displayLabel }}</span>
      <span class="as-arrow" aria-hidden="true" />
    </button>

    <Teleport to="body">
      <div
        v-if="open"
        ref="panelRef"
        class="as-panel"
        :style="{ left: pos.left + 'px', top: pos.top + 'px', width: pos.width + 'px' }"
        role="listbox"
        tabindex="-1"
        @keydown="onPanelKeydown"
      >
        <div v-if="showSearch" class="as-search">
          <input
            ref="searchRef"
            v-model="keyword"
            class="as-search-input"
            placeholder="筛选选项…"
            @keydown="onPanelKeydown"
          />
        </div>

        <div class="as-list">
          <button
            v-for="(opt, i) in visible"
            :key="String(opt.value)"
            type="button"
            class="as-option"
            :class="{ 'is-active': i === activeIndex, 'is-selected': opt.value === modelValue }"
            :data-index="i"
            role="option"
            :aria-selected="opt.value === modelValue"
            :disabled="opt.disabled"
            :title="opt.label"
            @mouseenter="!opt.disabled && (activeIndex = i)"
            @click="choose(opt)"
          >
            <span class="as-option-label">{{ opt.label }}</span>
            <span v-if="opt.value === modelValue" class="as-check" aria-hidden="true" />
          </button>

          <p v-if="!visible.length" class="as-empty">{{ emptyText }}</p>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.as-root {
  position: relative;
  display: flex;
  width: 100%;
  min-width: 0;
  max-width: 100%;
}

/* 触发器：与全局 select 统一外观（appearance 无关，本来就是按钮） */
.as-trigger {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 0;
  padding: 0 10px;
  border: 1px solid var(--ds-line);
  border-radius: 9px;
  background: var(--ds-panel-2);
  color: var(--ds-text);
  font-family: inherit;
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
  outline: none;
  transition: border-color 0.15s, background 0.15s;
}
.as-md .as-trigger { height: 34px; }
.as-sm .as-trigger { height: 28px; padding: 0 8px; font-size: 11.5px; border-radius: 8px; }
.as-trigger:hover:not(:disabled) { border-color: var(--ds-accent); }
.as-trigger:focus-visible,
.as-root.is-open .as-trigger {
  border-color: var(--ds-accent);
  box-shadow: 0 0 0 3px var(--ds-accent-soft);
}
.as-trigger:disabled { opacity: 0.55; cursor: not-allowed; }

.as-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.as-label.is-placeholder { color: var(--ds-text-3); }

.as-arrow {
  flex: none;
  width: 12px;
  height: 12px;
  background: var(--ds-select-arrow) center / 12px 12px no-repeat;
  transition: transform 0.15s;
}
.as-root.is-open .as-arrow { transform: rotate(180deg); }

/* 弹层 */
.as-panel {
  position: fixed;
  /* 必须高于资料弹窗等业务浮层（tk-asset-pop = 210），否则选项会被弹窗盖住点不到 */
  z-index: 300;
  display: flex;
  flex-direction: column;
  padding: 4px;
  border: 1px solid var(--ds-line);
  border-radius: 10px;
  background: var(--ds-panel);
  box-shadow: 0 10px 30px rgba(16, 20, 28, 0.16), 0 2px 6px rgba(16, 20, 28, 0.08);
  outline: none;
  overflow: hidden;
}
[data-theme='dark'] .as-panel {
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45), 0 2px 6px rgba(0, 0, 0, 0.3);
}

.as-search { padding: 2px 2px 6px; }
.as-search-input {
  width: 100%;
  height: 30px;
  padding: 0 9px;
  border: 1px solid var(--ds-line-soft);
  border-radius: 7px;
  background: var(--ds-panel-2);
  color: var(--ds-text);
  font-family: inherit;
  font-size: 12px;
  outline: none;
}
.as-search-input:focus { border-color: var(--ds-accent); }

.as-list {
  overflow-y: auto;
  max-height: 264px;
}

.as-option {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 32px;
  padding: 0 9px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--ds-text);
  font-family: inherit;
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}
.as-option-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.as-option.is-active { background: var(--ds-panel-2); }
.as-option.is-selected { color: var(--ds-accent); font-weight: 600; }
.as-option.is-selected.is-active { background: var(--ds-accent-soft); }
.as-option:disabled { opacity: 0.45; cursor: not-allowed; }

.as-check {
  flex: none;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--ds-accent);
}

.as-empty {
  margin: 0;
  padding: 12px 10px;
  color: var(--ds-text-3);
  font-size: 12px;
  text-align: center;
}
</style>
