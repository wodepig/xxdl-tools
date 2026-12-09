<script setup lang="ts">
import type { QuickPhraseImportMode } from '../../../../../../shared/types/quick-phrase'

const ACCENT = '#6366f1'

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
  pick: [mode: QuickPhraseImportMode]
}>()

/**
 * 导入来源选择。
 *
 * Windows 上 `showOpenDialog` 的 `openFile` 与 `openDirectory` 不能同时生效，
 * 所以先在页内选「文件 / 文件夹」，主进程再按来源弹对应的原生对话框。
 */
const OPTIONS: {
  mode: QuickPhraseImportMode
  icon: string
  title: string
  desc: string
}[] = [
  {
    mode: 'file',
    icon: 'i-heroicons-document-arrow-down',
    title: '选择备份文件',
    desc: '新版扁平 JSON（一行一条短语，含使用次数）；旧版信封备份也能导入'
  },
  {
    mode: 'directory',
    icon: 'i-heroicons-folder-arrow-down',
    title: '选择文件夹',
    desc: '批量导入：新版扁平 JSON，或旧版数据目录（<分组名>.json 与 <分组名>.meta.json 自动配对）'
  }
]
</script>

<template>
  <div
    v-if="props.open"
    class="fixed inset-0 z-[60] flex items-center justify-center"
    style="background-color: rgba(0, 0, 0, 0.5)"
    @click.self="emit('close')"
  >
    <div
      class="w-[480px] max-w-[92vw] rounded-2xl border p-5 shadow-2xl"
      :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
    >
      <h3 class="mb-1 text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">
        导入快捷短语
      </h3>
      <p class="mb-4 text-[11px]" :style="{ color: 'var(--text-muted)' }">
        从单个备份文件导入，或整个旧版数据文件夹导入。
      </p>

      <div class="space-y-2">
        <button
          v-for="opt in OPTIONS"
          :key="opt.mode"
          class="qp-source-option flex w-full cursor-pointer items-start gap-3 rounded-lg px-3 py-2.5 text-left"
          @click="emit('pick', opt.mode)"
        >
          <span
            class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
            :style="{ backgroundColor: '#6366f118', color: ACCENT }"
          >
            <UIcon :name="opt.icon" size="16" />
          </span>
          <span class="min-w-0 flex-1">
            <span class="block text-[13px] font-medium" :style="{ color: 'var(--text-primary)' }">
              {{ opt.title }}
            </span>
            <span
              class="mt-0.5 block text-[11px] leading-relaxed"
              :style="{ color: 'var(--text-muted)' }"
            >
              {{ opt.desc }}
            </span>
          </span>
          <UIcon
            name="i-heroicons-chevron-right"
            size="14"
            class="mt-1.5 shrink-0"
            :style="{ color: 'var(--text-muted)' }"
          />
        </button>
      </div>

      <div class="mt-5 flex justify-end">
        <UButton variant="ghost" color="neutral" @click="emit('close')">取消</UButton>
      </div>
    </div>
  </div>
</template>
