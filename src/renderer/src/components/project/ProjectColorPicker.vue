<script setup lang="ts">
/** 项目标识色选择器：预设色板 + 原生取色器 + HEX 输入；空字符串表示跟随主题默认色 */
import { computed, ref, watch } from 'vue'

const DEFAULT_COLOR = '#6366f1'
const PRESET_COLORS = [
  { value: '#6366f1', label: '靛蓝' },
  { value: '#0ea5e9', label: '天蓝' },
  { value: '#10b981', label: '翠绿' },
  { value: '#f59e0b', label: '琥珀' },
  { value: '#ef4444', label: '珊瑚红' },
  { value: '#ec4899', label: '玫红' },
  { value: '#8b5cf6', label: '紫罗兰' },
  { value: '#64748b', label: '岩灰' }
]

const props = withDefaults(defineProps<{ modelValue?: string | null }>(), {
  modelValue: ''
})
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

function normalizeHex(raw: string | null | undefined, allowShorthand = true): string | null {
  let value = (raw ?? '').trim()
  if (!value) return null
  if (!value.startsWith('#')) value = `#${value}`
  if (allowShorthand && /^#[0-9a-fA-F]{3}$/.test(value)) {
    value = `#${[...value.slice(1)].map((ch) => ch + ch).join('')}`
  }
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : null
}

const validColor = computed(() => normalizeHex(props.modelValue) ?? '')
const defaultColor = (() => {
  if (typeof window === 'undefined') return DEFAULT_COLOR
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--ds-accent').trim()
  return normalizeHex(accent, false) ?? DEFAULT_COLOR
})()
const pickerColor = computed(() => validColor.value || defaultColor)
const hexDraft = ref(props.modelValue ?? '')
const hexFocused = ref(false)
const error = ref('')

watch(
  () => props.modelValue,
  (value) => {
    if (!hexFocused.value) hexDraft.value = value ?? ''
  }
)

function setColor(value: string): void {
  error.value = ''
  hexDraft.value = value
  if ((props.modelValue ?? '').toLowerCase() !== value.toLowerCase()) {
    emit('update:modelValue', value)
  }
}

function onNativeInput(event: Event): void {
  const next = normalizeHex((event.target as HTMLInputElement).value)
  if (next) setColor(next)
}

function onHexInput(event: Event): void {
  hexDraft.value = (event.target as HTMLInputElement).value
  error.value = ''
  // 输入过程中只接受完整 6 位，避免三位简写被提前展开、打断继续输入
  const next = normalizeHex(hexDraft.value, false)
  if (next) setColor(next)
}

function commitHex(): void {
  hexFocused.value = false
  const raw = hexDraft.value.trim()
  if (!raw) {
    setColor('')
    return
  }
  const next = normalizeHex(raw)
  if (!next) {
    error.value = '请输入有效的 HEX 颜色，如 #6366f1'
    hexDraft.value = validColor.value
    return
  }
  setColor(next)
}
</script>

<template>
  <div class="pcp">
    <div class="pcp-row">
      <label class="pcp-picker" title="打开取色器选择颜色">
        <input
          type="color"
          :value="pickerColor"
          aria-label="打开取色器选择项目标识色"
          @input="onNativeInput"
        />
        <span
          class="pcp-current"
          :class="{ 'is-default': !validColor }"
          :style="{ backgroundColor: validColor || 'var(--ds-accent)' }"
        />
      </label>
      <input
        class="pcp-hex"
        :class="{ 'is-invalid': !!error }"
        :value="hexDraft"
        maxlength="7"
        :placeholder="defaultColor"
        spellcheck="false"
        autocomplete="off"
        aria-label="项目标识色 HEX 值"
        @focus="hexFocused = true"
        @input="onHexInput"
        @blur="commitHex"
        @keydown.enter.prevent="commitHex"
      />
      <button
        type="button"
        class="pcp-reset"
        :disabled="!validColor"
        title="清除自定义颜色，跟随主题默认色"
        @click="setColor('')"
      >
        默认
      </button>
    </div>

    <div class="pcp-swatches" role="group" aria-label="预设标识色">
      <button
        v-for="preset in PRESET_COLORS"
        :key="preset.value"
        type="button"
        class="pcp-swatch"
        :class="{ 'is-active': validColor === preset.value }"
        :style="{ backgroundColor: preset.value }"
        :title="`${preset.label} ${preset.value}`"
        :aria-label="`${preset.label} ${preset.value}`"
        :aria-pressed="validColor === preset.value"
        @click="setColor(preset.value)"
      >
        <UIcon
          v-if="validColor === preset.value"
          name="i-heroicons-check"
          :size="13"
          class="pcp-check"
        />
      </button>
    </div>
    <p v-if="error" class="pcp-error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.pcp {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 8px;
}
.pcp-row {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 7px;
}
.pcp-picker {
  position: relative;
  display: grid;
  width: 38px;
  height: 38px;
  flex: none;
  cursor: pointer;
  place-items: center;
  overflow: hidden;
  border: 1px solid var(--ds-line, var(--border));
  border-radius: 10px;
  background: var(--ds-panel, var(--bg-elevated));
  transition:
    border-color 0.15s,
    box-shadow 0.15s;
}
.pcp-picker:hover {
  border-color: var(--ds-accent, var(--ds-accent-strong));
}
.pcp-picker:focus-within {
  border-color: var(--ds-accent, var(--ds-accent-strong));
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ds-accent, #6366f1) 22%, transparent);
}
.pcp-picker input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  padding: 0;
  border: 0;
  opacity: 0;
  cursor: pointer;
}
.pcp-current {
  width: 28px;
  height: 28px;
  pointer-events: none;
  border-radius: 7px;
  box-shadow:
    inset 0 0 0 1px rgba(0, 0, 0, 0.12),
    0 1px 2px rgba(0, 0, 0, 0.12);
}
.pcp-current.is-default {
  background-image: linear-gradient(
    135deg,
    transparent 46%,
    rgba(255, 255, 255, 0.65) 46% 54%,
    transparent 54%
  );
}
.pcp-hex {
  min-width: 0;
  flex: 1;
  height: 38px;
  padding: 8px 10px;
  border: 1px solid var(--ds-line, var(--border));
  border-radius: 10px;
  outline: none;
  background: var(--ds-panel, var(--bg-elevated));
  color: var(--ds-text, var(--text-primary));
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12.5px;
  line-height: 1.4;
  transition:
    border-color 0.15s,
    box-shadow 0.15s;
}
.pcp-hex::placeholder {
  color: var(--ds-text-3, var(--text-muted));
}
.pcp-hex:focus {
  border-color: var(--ds-accent, var(--ds-accent-strong));
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ds-accent, #6366f1) 16%, transparent);
}
.pcp-hex.is-invalid {
  border-color: var(--ds-rose, #ef4444);
}
.pcp-reset {
  height: 38px;
  flex: none;
  padding: 0 9px;
  border: 1px solid var(--ds-line, var(--border));
  border-radius: 9px;
  background: transparent;
  color: var(--ds-text-2, var(--text-secondary));
  font-size: 12px;
  cursor: pointer;
  transition:
    border-color 0.15s,
    color 0.15s,
    background-color 0.15s;
}
.pcp-reset:hover:not(:disabled) {
  border-color: var(--ds-accent, var(--ds-accent-strong));
  background: var(--ds-accent-soft, rgba(99, 102, 241, 0.08));
  color: var(--ds-accent, var(--ds-accent-strong));
}
.pcp-reset:disabled {
  cursor: default;
  opacity: 0.42;
}
.pcp-swatches {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding-left: 1px;
}
.pcp-swatch {
  display: inline-flex;
  width: 23px;
  height: 23px;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  border-radius: 9999px;
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.12);
  cursor: pointer;
  transition:
    transform 0.15s,
    box-shadow 0.15s;
}
.pcp-swatch:hover {
  transform: translateY(-1px) scale(1.06);
  box-shadow:
    inset 0 0 0 1px rgba(0, 0, 0, 0.12),
    0 2px 5px rgba(0, 0, 0, 0.18);
}
.pcp-swatch:focus-visible {
  outline: 2px solid var(--ds-accent, #6366f1);
  outline-offset: 2px;
}
.pcp-swatch.is-active {
  box-shadow:
    0 0 0 2px var(--ds-panel, var(--bg-card)),
    0 0 0 4px var(--ds-accent, #6366f1);
}
.pcp-check {
  color: #fff;
  filter: drop-shadow(0 1px 1px rgba(0, 0, 0, 0.45));
}
.pcp-error {
  margin: 0;
  color: var(--ds-rose, #ef4444);
  font-size: 11px;
  line-height: 1.45;
}
</style>
