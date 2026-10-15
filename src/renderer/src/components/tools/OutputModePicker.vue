<script setup lang="ts">
import { computed } from 'vue'
import type { OutputConfig, OutputMode, ConflictPolicy } from '../../../../shared/types/output'

const props = defineProps<{
  modelValue: OutputConfig
  /** 主目录，用于提示输出目录是否落在主目录内部 */
  rootDir?: string
  /** 选择输出目录的回调（由父组件提供，走各工具自己的 IPC） */
  onPickOutputDir?: () => void
}>()

const emit = defineEmits<{
  'update:modelValue': [value: OutputConfig]
}>()

const modes: { value: OutputMode; label: string; desc: string; icon: string; color: string }[] = [
  {
    value: 'overwrite',
    label: '覆盖',
    desc: '原地改写，原文件被替换',
    icon: 'i-heroicons-arrow-path',
    color: '#ef4444'
  },
  {
    value: 'copy',
    label: '复制',
    desc: '同目录生成副本，原文件保留',
    icon: 'i-heroicons-document-duplicate',
    color: '#10b981'
  },
  {
    value: 'newDir',
    label: '输出到新目录',
    desc: '结果复制到指定目录，原文件不动',
    icon: 'i-heroicons-folder-plus',
    color: '#6366f1'
  }
]

const conflicts: { value: ConflictPolicy; label: string }[] = [
  { value: 'rename', label: '自动改名（加 _1、_2…）' },
  { value: 'skip', label: '跳过该文件' },
  { value: 'overwrite', label: '直接覆盖（会丢数据）' }
]

const config = computed(() => props.modelValue)

function patch(next: Partial<OutputConfig>): void {
  emit('update:modelValue', { ...props.modelValue, ...next })
}

function setMode(mode: OutputMode): void {
  patch({ mode })
}

/** 输出目录落在主目录内部时给出提示 */
const nestedWarning = computed(() => {
  if (config.value.mode !== 'newDir') return ''
  const out = config.value.outputDir
  if (!out || !props.rootDir) return ''
  const r = props.rootDir.toLowerCase().replace(/[\\/]+$/, '')
  const o = out.toLowerCase().replace(/[\\/]+$/, '')
  return o.startsWith(r + '\\') || o.startsWith(r + '/')
    ? '输出目录位于主目录内部，再次扫描可能会把结果文件也一起扫进来'
    : ''
})
</script>

<template>
  <div class="space-y-4">
    <!-- 三选一 -->
    <div class="grid gap-3 sm:grid-cols-3">
      <button
        v-for="m in modes"
        :key="m.value"
        type="button"
        class="rounded-lg border p-3.5 text-left transition-all"
        :style="{
          borderColor: config.mode === m.value ? m.color : 'var(--border)',
          backgroundColor: config.mode === m.value ? 'var(--bg-card-hover)' : 'var(--bg-base)',
          boxShadow: config.mode === m.value ? `0 0 0 1px ${m.color}` : 'none'
        }"
        @click="setMode(m.value)"
      >
        <div class="mb-1.5 flex items-center gap-2">
          <span
            class="flex h-4 w-4 items-center justify-center rounded-full border-2"
            :style="{ borderColor: config.mode === m.value ? m.color : 'var(--border)' }"
          >
            <span
              v-if="config.mode === m.value"
              class="h-2 w-2 rounded-full"
              :style="{ backgroundColor: m.color }"
            ></span>
          </span>
          <UIcon :name="m.icon" size="16" :style="{ color: m.color }" />
          <span class="text-[13px] font-medium" :style="{ color: 'var(--text-primary)' }">
            {{ m.label }}
          </span>
        </div>
        <p class="text-[11px] leading-snug" :style="{ color: 'var(--text-muted)' }">
          {{ m.desc }}
        </p>
      </button>
    </div>

    <!-- 新目录模式：目录选择 + 平铺开关 -->
    <div
      v-if="config.mode === 'newDir'"
      class="space-y-3 rounded-lg border p-3.5"
      :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-base)' }"
    >
      <div class="flex items-center gap-2">
        <span class="w-[70px] shrink-0 text-xs" :style="{ color: 'var(--text-secondary)' }">
          输出目录
        </span>
        <div
          class="flex min-w-0 flex-1 items-center gap-2 rounded-lg border px-3 py-2"
          :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-card)' }"
        >
          <UIcon name="i-heroicons-folder-open" size="15" :style="{ color: 'var(--text-muted)' }" />
          <span
            class="min-w-0 flex-1 truncate text-xs"
            :style="{ color: config.outputDir ? 'var(--text-primary)' : 'var(--text-muted)' }"
          >
            {{ config.outputDir || '未选择' }}
          </span>
        </div>
        <UButton size="xs" variant="outline" icon="i-heroicons-folder-plus" @click="onPickOutputDir?.()">
          选择
        </UButton>
      </div>

      <label class="flex cursor-pointer items-center gap-2">
        <input
          type="checkbox"
          class="h-3.5 w-3.5 cursor-pointer"
          :checked="!!config.flatten"
          @change="patch({ flatten: ($event.target as HTMLInputElement).checked })"
        />
        <span class="text-xs" :style="{ color: 'var(--text-primary)' }">
          全部平铺到新目录根下
        </span>
        <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
          （不勾选则保持原有子目录结构）
        </span>
      </label>

      <p
        v-if="nestedWarning"
        class="flex items-start gap-1.5 text-[11px] leading-snug"
        style="color: #f59e0b"
      >
        <UIcon name="i-heroicons-exclamation-triangle" size="14" class="mt-px shrink-0" />
        {{ nestedWarning }}
      </p>
    </div>

    <!-- 冲突策略 -->
    <div class="flex items-center gap-2">
      <span class="shrink-0 text-xs" :style="{ color: 'var(--text-secondary)' }">
        目标已存在时
      </span>
      <select
        class="cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs outline-none"
        :style="{
          borderColor: 'var(--border)',
          backgroundColor: 'var(--bg-card)',
          color: 'var(--text-primary)'
        }"
        :value="config.onConflict"
        @change="patch({ onConflict: ($event.target as HTMLSelectElement).value as ConflictPolicy })"
      >
        <option v-for="c in conflicts" :key="c.value" :value="c.value">{{ c.label }}</option>
      </select>
    </div>

    <p
      v-if="config.mode === 'overwrite'"
      class="flex items-start gap-1.5 text-[11px] leading-snug"
      style="color: #ef4444"
    >
      <UIcon name="i-heroicons-exclamation-triangle" size="14" class="mt-px shrink-0" />
      覆盖模式会改写原文件且不可撤销，建议先备份
    </p>
  </div>
</template>
