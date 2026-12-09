<script setup lang="ts">
import { ref, watch } from 'vue'
import type {
  QuickPhraseImportPreview,
  QuickPhraseConflictStrategy
} from '../../../../../../shared/types/quick-phrase'

const props = defineProps<{
  open: boolean
  importPreview: QuickPhraseImportPreview | null
  initialStrategy: QuickPhraseConflictStrategy
}>()

const emit = defineEmits<{
  close: []
  submit: [payload: { strategy: QuickPhraseConflictStrategy }]
}>()

const importStrategy = ref<QuickPhraseConflictStrategy>('rename')

watch(
  () => props.open,
  (v) => {
    if (!v) return
    importStrategy.value = props.initialStrategy
  }
)

function confirmImport(): void {
  emit('submit', { strategy: importStrategy.value })
}
</script>

<template>
    <div
      v-if="open && importPreview"
      class="fixed inset-0 z-[60] flex items-center justify-center"
      style="background-color: rgba(0, 0, 0, 0.5)"
      @click.self="emit('close')"
    >
      <div
        class="w-[520px] max-w-[92vw] rounded-2xl border p-5 shadow-2xl"
        :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
      >
        <h3 class="mb-1 text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">导入备份</h3>
        <div
          class="mb-3 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px]"
          :style="{ color: 'var(--text-muted)' }"
        >
          <span class="max-w-[240px] truncate" :title="importPreview.sourceName">
            来源：{{ importPreview.sourceName }}
          </span>
          <span
            class="rounded-full px-1.5 py-0.5 text-[10px]"
            style="background-color: #6366f118; color: #6366f1"
          >
            {{
              importPreview.sourceKind === 'directory'
                ? `文件夹 · ${importPreview.fileCount} 个 JSON`
                : '单个文件'
            }}
          </span>
          <span>· {{ importPreview.groups.length }} 个分组</span>
          <span v-if="importPreview.statsItemCount > 0" style="color: #10b981">
            · 可恢复 {{ importPreview.statsItemCount }} 条使用次数
          </span>
        </div>

        <div
          class="mb-3 max-h-48 overflow-y-auto rounded-lg border"
          :style="{ borderColor: 'var(--border)' }"
        >
          <div
            v-for="g in importPreview.groups"
            :key="g.sourceGroupId"
            class="border-b px-3 py-2 last:border-b-0"
            :style="{ borderColor: 'var(--border)', color: 'var(--text-primary)' }"
          >
            <div class="flex items-center gap-2 text-[12px]">
              <span class="min-w-0 flex-1 truncate" :title="g.name">{{ g.name }}</span>
              <span v-if="g.statsCount > 0" class="text-[10px]" style="color: #10b981">
                统计 {{ g.statsCount }}
              </span>
              <span :style="{ color: 'var(--text-muted)' }">{{ g.itemCount }} 条</span>
              <span
                v-if="g.conflict"
                class="rounded-full px-1.5 py-0.5 text-[10px]"
                style="background-color: #f59e0b22; color: #f59e0b"
              >
                冲突
              </span>
            </div>
            <div
              v-if="g.sourceFile"
              class="mt-0.5 truncate text-[10px]"
              :style="{ color: 'var(--text-muted)' }"
              :title="g.sourceFile"
            >
              {{ g.sourceFile }}
            </div>
          </div>
        </div>

        <label class="qp-label">重名时的处理方式</label>
        <div class="space-y-1.5">
          <label class="flex cursor-pointer items-center gap-2 text-[13px]" :style="{ color: 'var(--text-primary)' }">
            <input v-model="importStrategy" type="radio" value="rename" class="cursor-pointer" />
            改名导入（保留两边，新分组自动加序号）
          </label>
          <label class="flex cursor-pointer items-center gap-2 text-[13px]" :style="{ color: 'var(--text-primary)' }">
            <input v-model="importStrategy" type="radio" value="overwrite" class="cursor-pointer" />
            覆盖（用备份内容替换同名分组）
          </label>
          <label class="flex cursor-pointer items-center gap-2 text-[13px]" :style="{ color: 'var(--text-primary)' }">
            <input v-model="importStrategy" type="radio" value="skip" class="cursor-pointer" />
            跳过（保留现有分组）
          </label>
        </div>

        <div v-if="importPreview.warnings.length" class="mt-2 max-h-24 overflow-y-auto">
          <p
            v-for="(w, i) in importPreview.warnings"
            :key="i"
            class="text-[11px] leading-relaxed"
            style="color: #f59e0b"
          >
            {{ w }}
          </p>
        </div>

        <div class="mt-5 flex justify-end gap-2">
          <UButton variant="ghost" color="neutral" @click="emit('close')">取消</UButton>
          <UButton icon="i-heroicons-arrow-down-tray" @click="confirmImport">开始导入</UButton>
        </div>
      </div>
    </div>
</template>
