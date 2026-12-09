<script setup lang="ts">
/**
 * 外观设置：亮/暗/跟随系统 + 预设 + 强调色 + 表面色调 + 实时预览。
 * 所有修改即时保存；自定义颜色用 change/blur 提交，避免取色器高频写库。
 */
import { computed, ref, watch } from 'vue'
import { useSettingsStore } from '../../stores/settingsStore'
import { useToast } from '../../composables/useToast'
import { SURFACE_TONE_LABELS, SURFACE_TONES } from '../../../../shared/types/settings'
import type { SurfaceTone } from '../../../../shared/types/settings'

const settingsStore = useSettingsStore()
const { notify } = useToast()

interface ThemePreset {
  id: string
  label: string
  accent: string | null
  surface: SurfaceTone
  hint: string
}

const PRESETS: ThemePreset[] = [
  { id: 'default', label: '默认靛蓝', accent: null, surface: 'neutral', hint: '工作台原始配色' },
  { id: 'warm', label: '暖阳', accent: '#d97706', surface: 'warm', hint: '暖灰底 + 琥珀' },
  { id: 'forest', label: '森林', accent: '#0d9488', surface: 'cool', hint: '冷蓝底 + 青绿' },
  { id: 'rose', label: '玫瑰', accent: '#e11d48', surface: 'neutral', hint: '中性底 + 玫瑰' },
  { id: 'ocean', label: '深海', accent: '#2563eb', surface: 'cool', hint: '冷蓝底 + 海蓝' }
]

const ACCENTS = [
  { label: '靛蓝', value: '#4f6ef7' },
  { label: '海蓝', value: '#2563eb' },
  { label: '青绿', value: '#0d9488' },
  { label: '森林', value: '#16a34a' },
  { label: '玫瑰', value: '#e11d48' },
  { label: '琥珀', value: '#d97706' },
  { label: '紫罗兰', value: '#7c3aed' }
]

const MODES = [
  { value: 'light', label: '亮色', icon: 'i-heroicons-sun' },
  { value: 'dark', label: '暗色', icon: 'i-heroicons-moon' },
  { value: 'system', label: '跟随系统', icon: 'i-heroicons-computer-desktop' }
] as const

const hexDraft = ref(settingsStore.accentColor.value ?? '#4f6ef7')
watch(
  () => settingsStore.accentColor.value,
  (v) => {
    hexDraft.value = v ?? '#4f6ef7'
  }
)

const activePreset = computed(
  () =>
    PRESETS.find(
      (p) =>
        p.accent === settingsStore.accentColor.value &&
        p.surface === settingsStore.surfaceTone.value
    )?.id ?? 'custom'
)

const effectiveAccent = computed(() => {
  if (settingsStore.accentColor.value) return settingsStore.accentColor.value
  const mode =
    settingsStore.theme.value === 'system'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : settingsStore.theme.value
  return mode === 'dark' ? '#7c92ff' : '#4f6ef7'
})

function setMode(mode: 'light' | 'dark' | 'system'): void {
  void settingsStore.setTheme(mode)
}

async function applyPreset(p: ThemePreset): Promise<void> {
  await settingsStore.setAccentColor(p.accent)
  await settingsStore.setSurfaceTone(p.surface)
}

function setAccent(color: string | null): void {
  void settingsStore.setAccentColor(color === null ? null : color.toLowerCase())
}

function setSurface(tone: SurfaceTone): void {
  void settingsStore.setSurfaceTone(tone)
}

function onPickerChange(event: Event): void {
  const value = (event.target as HTMLInputElement).value
  if (/^#[0-9a-f]{6}$/i.test(value)) setAccent(value)
}

function applyHex(): void {
  const value = hexDraft.value.trim()
  if (!/^#[0-9a-f]{6}$/i.test(value)) {
    notify('请输入 #RRGGBB 格式的颜色', 'error')
    hexDraft.value = effectiveAccent.value
    return
  }
  setAccent(value)
}

async function resetAppearance(): Promise<void> {
  await settingsStore.resetAppearance()
  notify('已恢复默认外观')
}

// ——— 对比度提示（只对自定义强调色） ———
function rgbOf(hex: string): { r: number; g: number; b: number } | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!m) return null
  const n = parseInt(m[1], 16)
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}
function luminance(hex: string): number {
  const rgb = rgbOf(hex)
  if (!rgb) return 0
  const channel = (v: number): number => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b)
}
function contrastWithWhite(hex: string): number {
  const l = luminance(hex)
  return (1.05) / (l + 0.05)
}
const lowContrast = computed(() => {
  const accent = settingsStore.accentColor.value
  return !!accent && contrastWithWhite(accent) < 3
})
</script>

<template>
  <div class="appearance-settings">
    <div class="appearance-block">
      <div class="appearance-head">
        <div>
          <p class="appearance-title">主题模式</p>
          <p class="appearance-desc">亮色 / 暗色 / 跟随系统；背景和卡片会一起切换。</p>
        </div>
      </div>
      <div class="appearance-modes" role="group" aria-label="主题模式">
        <button
          v-for="m in MODES"
          :key="m.value"
          type="button"
          :class="{ active: settingsStore.theme.value === m.value }"
          @click="setMode(m.value)"
        >
          <UIcon :name="m.icon" :size="15" />{{ m.label }}
        </button>
      </div>
    </div>

    <div class="appearance-block">
      <div class="appearance-head">
        <div>
          <p class="appearance-title">主题预设</p>
          <p class="appearance-desc">一键切换强调色与表面色调，之后仍可单独微调。</p>
        </div>
      </div>
      <div class="appearance-presets">
        <button
          v-for="p in PRESETS"
          :key="p.id"
          type="button"
          class="appearance-preset"
          :class="{ active: activePreset === p.id }"
          @click="applyPreset(p)"
        >
          <span class="appearance-preset-dot" :style="{ background: p.accent ?? '#4f6ef7' }" />
          <span class="appearance-preset-main">
            <b>{{ p.label }}</b>
            <i>{{ p.hint }}</i>
          </span>
          <UIcon v-if="activePreset === p.id" name="i-heroicons-check-circle" :size="15" />
        </button>
      </div>
    </div>

    <div class="appearance-block">
      <div class="appearance-head">
        <div>
          <p class="appearance-title">强调色</p>
          <p class="appearance-desc">影响主按钮、选中态、链接与品牌色；默认跟随亮/暗主题。</p>
        </div>
        <span class="appearance-current" :style="{ color: effectiveAccent }">{{ effectiveAccent }}</span>
      </div>
      <div class="appearance-swatches">
        <button
          v-for="a in ACCENTS"
          :key="a.value"
          type="button"
          class="appearance-swatch"
          :class="{ active: settingsStore.accentColor.value?.toLowerCase() === a.value }"
          :style="{ background: a.value }"
          :title="a.label"
          :aria-label="a.label"
          @click="setAccent(a.value)"
        />
      </div>
      <div class="appearance-custom">
        <label class="appearance-color-picker" title="自定义颜色">
          <input type="color" :value="effectiveAccent" @change="onPickerChange" />
          <span :style="{ background: effectiveAccent }" />
        </label>
        <input
          v-model="hexDraft"
          class="ds-input appearance-hex"
          maxlength="7"
          placeholder="#4f6ef7"
          @keydown.enter.prevent="applyHex"
          @blur="applyHex"
        />
        <button class="ds-btn sm" type="button" @click="applyHex">应用</button>
        <button class="ds-btn ghost sm" type="button" @click="setAccent(null)">
          跟随默认
        </button>
      </div>
      <p v-if="lowContrast" class="appearance-warning">
        <UIcon name="i-heroicons-exclamation-triangle" :size="13" />
        该强调色在白色背景上对比度较低；按钮文字会自动改用深色，但正文链接可能不够醒目。
      </p>
    </div>

    <div class="appearance-block">
      <div class="appearance-head">
        <div>
          <p class="appearance-title">表面色调</p>
          <p class="appearance-desc">只改变背景/卡片/边框，不影响状态色（绿/红/黄/蓝/紫）。</p>
        </div>
      </div>
      <div class="appearance-surfaces">
        <button
          v-for="tone in SURFACE_TONES"
          :key="tone"
          type="button"
          class="appearance-surface"
          :class="[`is-${tone}`, { active: settingsStore.surfaceTone.value === tone }]"
          @click="setSurface(tone)"
        >
          <span class="appearance-surface-swatch" />
          <span>
            <b>{{ SURFACE_TONE_LABELS[tone] }}</b>
            <i>{{ tone === 'neutral' ? '默认灰白' : tone === 'warm' ? '偏暖纸张感' : '偏冷科技感' }}</i>
          </span>
          <UIcon v-if="settingsStore.surfaceTone.value === tone" name="i-heroicons-check-circle" :size="15" />
        </button>
      </div>
    </div>

    <div class="appearance-preview">
      <div class="appearance-preview-head">
        <span>实时预览</span>
        <span class="appearance-preview-note">当前主题 / 表面 / 强调色</span>
      </div>
      <div class="appearance-preview-body">
        <div class="appearance-preview-card">
          <div class="appearance-preview-card-head">
            <span class="appearance-preview-avatar">工</span>
            <span>
              <b>卡片标题</b>
              <i>这是一段辅助说明文字</i>
            </span>
          </div>
          <div class="appearance-preview-actions">
            <button class="ds-btn primary sm" type="button">主按钮</button>
            <span class="appearance-preview-tag">标签</span>
          </div>
        </div>
        <div class="appearance-preview-side">
          <span class="appearance-preview-link">文字链接</span>
          <span class="appearance-preview-progress"><i /></span>
        </div>
      </div>
    </div>

    <div class="appearance-footer">
      <button class="ds-btn sm" type="button" @click="resetAppearance">
        <UIcon name="i-heroicons-arrow-path" :size="14" />恢复默认外观
      </button>
    </div>
  </div>
</template>
