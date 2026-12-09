<script setup lang="ts">
import { ref, watch } from 'vue'
import type {
  QuickPhraseExportScope,
  QuickPhraseExportFormat
} from '../../../../../../shared/types/quick-phrase'

const ACCENT = '#6366f1'

const props = defineProps<{
  open: boolean
  initialScope: QuickPhraseExportScope
  initialFormat: QuickPhraseExportFormat
}>()

const emit = defineEmits<{
  close: []
  submit: [payload: { scope: QuickPhraseExportScope; format: QuickPhraseExportFormat }]
}>()

const exportScope = ref<QuickPhraseExportScope>('group')
const exportFormat = ref<QuickPhraseExportFormat>('json')

watch(
  () => props.open,
  (v) => {
    if (!v) return
    exportScope.value = props.initialScope
    exportFormat.value = props.initialFormat
  }
)

watch(exportScope, (v) => {
  if (v === 'library') exportFormat.value = 'json'
})

function confirmExport(): void {
  emit('submit', { scope: exportScope.value, format: exportFormat.value })
}
</script>

<template>
    <div
      v-if="open"
      class="fixed inset-0 z-[60] flex items-center justify-center"
      style="background-color: rgba(0, 0, 0, 0.5)"
      @click.self="emit('close')"
    >
      <div
        class="w-[420px] max-w-[90vw] rounded-2xl border p-5 shadow-2xl"
        :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
      >
        <h3 class="mb-3 text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">导出</h3>

        <label class="qp-label">范围</label>
        <div class="mb-3 flex gap-2">
          <button
            class="flex-1 cursor-pointer rounded-lg border px-3 py-2 text-[13px] transition-all"
            :style="{
              borderColor: exportScope === 'group' ? ACCENT : 'var(--border)',
              backgroundColor: exportScope === 'group' ? '#6366f118' : 'var(--bg-base)',
              color: exportScope === 'group' ? ACCENT : 'var(--text-primary)'
            }"
            @click="exportScope = 'group'"
          >
            当前分组
          </button>
          <button
            class="flex-1 cursor-pointer rounded-lg border px-3 py-2 text-[13px] transition-all"
            :style="{
              borderColor: exportScope === 'library' ? ACCENT : 'var(--border)',
              backgroundColor: exportScope === 'library' ? '#6366f118' : 'var(--bg-base)',
              color: exportScope === 'library' ? ACCENT : 'var(--text-primary)'
            }"
            @click="exportScope = 'library'"
          >
            整个短语库
          </button>
        </div>

        <label class="qp-label">格式</label>
        <div class="flex gap-2">
          <button
            class="flex-1 cursor-pointer rounded-lg border px-3 py-2 text-[13px] transition-all"
            :style="{
              borderColor: exportFormat === 'json' ? ACCENT : 'var(--border)',
              backgroundColor: exportFormat === 'json' ? '#6366f118' : 'var(--bg-base)',
              color: exportFormat === 'json' ? ACCENT : 'var(--text-primary)'
            }"
            @click="exportFormat = 'json'"
          >
            JSON 备份
          </button>
          <button
            class="flex-1 cursor-pointer rounded-lg border px-3 py-2 text-[13px] transition-all disabled:opacity-40"
            :style="{
              borderColor: exportFormat === 'csv' ? ACCENT : 'var(--border)',
              backgroundColor: exportFormat === 'csv' ? '#6366f118' : 'var(--bg-base)',
              color: exportFormat === 'csv' ? ACCENT : 'var(--text-primary)'
            }"
            :disabled="exportScope === 'library'"
            @click="exportFormat = 'csv'"
          >
            CSV（仅单分组）
          </button>
        </div>
        <p class="mt-1.5 text-[11px]" :style="{ color: 'var(--text-muted)' }">
          JSON 为扁平格式：一行一条短语，使用次数一并导出；CSV 仅供查看，不支持导入。
        </p>

        <div class="mt-5 flex justify-end gap-2">
          <UButton variant="ghost" color="neutral" @click="emit('close')">取消</UButton>
          <UButton icon="i-heroicons-arrow-up-tray" @click="confirmExport">导出</UButton>
        </div>
      </div>
    </div>
</template>
