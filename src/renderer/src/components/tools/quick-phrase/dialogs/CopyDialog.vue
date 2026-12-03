<script setup lang="ts">
import { ref, watch, onBeforeUnmount } from 'vue'
import {
  TEMPLATE_VARS,
  hasClipboardPlaceholder,
  renderTemplate,
  renderWithContext
} from '../../../../composables/quick-phrase/useQuickPhraseTemplates'
import type { TemplateContext } from '../../../../composables/quick-phrase/useQuickPhraseTemplates'

const ACCENT = '#6366f1'

const props = defineProps<{
  open: boolean
  initialContent: string
  initialSaveBack: boolean
}>()

const emit = defineEmits<{
  close: []
  submit: [payload: { content: string; saveBack: boolean }]
}>()

const copyContent = ref('')
const copySaveBack = ref(false)
const copyPreview = ref('')
const copyCtx = ref<TemplateContext | null>(null)

async function refreshCopyContext(): Promise<void> {
  const { text, ctx } = await renderWithContext(copyContent.value)
  copyCtx.value = ctx
  copyPreview.value = text
}

let previewTimer: ReturnType<typeof setTimeout> | null = null
watch(copyContent, () => {
  if (previewTimer) clearTimeout(previewTimer)
  previewTimer = setTimeout(() => {
    if (!copyCtx.value || hasClipboardPlaceholder(copyContent.value)) {
      void refreshCopyContext()
    } else {
      copyPreview.value = renderTemplate(copyContent.value, {
        ...copyCtx.value,
        now: new Date()
      })
    }
  }, 250)
})

watch(
  () => props.open,
  (v) => {
    if (!v) return
    copyContent.value = props.initialContent
    copySaveBack.value = props.initialSaveBack
    void refreshCopyContext()
  }
)

onBeforeUnmount(() => {
  if (previewTimer) clearTimeout(previewTimer)
})

function insertVar(token: string): void {
  copyContent.value += token
}

function confirmCopy(): void {
  emit('submit', { content: copyContent.value, saveBack: copySaveBack.value })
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
        class="w-[600px] max-w-[92vw] rounded-2xl border p-5 shadow-2xl"
        :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
      >
        <h3 class="mb-3 text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">
          编辑后复制
        </h3>

        <label class="qp-label">内容（可直接改）</label>
        <textarea v-model="copyContent" rows="6" class="qp-input resize-none"></textarea>

        <div class="mt-2 flex flex-wrap gap-1.5">
          <button
            v-for="v in TEMPLATE_VARS"
            :key="v.token"
            class="cursor-pointer rounded-md border px-2 py-0.5 text-[11px] transition-all hover:border-[#6366f1]"
            :style="{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }"
            :title="v.label"
            @click="insertVar(v.token)"
          >
            {{ v.token }}
          </button>
        </div>

        <div class="mt-3">
          <div class="mb-1 flex items-center justify-between">
            <span class="qp-label">解析后预览</span>
            <button
              class="cursor-pointer text-[11px] hover:underline"
              :style="{ color: ACCENT }"
              @click="refreshCopyContext"
            >
              刷新
            </button>
          </div>
          <div
            class="select-text max-h-32 overflow-y-auto whitespace-pre-wrap break-all rounded-lg border px-3 py-2 text-[12px] leading-relaxed"
            :style="{
              borderColor: 'var(--border)',
              backgroundColor: 'var(--bg-base)',
              color: 'var(--text-secondary)'
            }"
          >
            {{ copyPreview }}
          </div>
          <p v-if="copyCtx?.clipboardError" class="mt-1 text-[11px]" style="color: #f59e0b">
            {{ copyCtx.clipboardError }}
          </p>
        </div>

        <label class="mt-3 flex cursor-pointer items-center gap-1.5 text-[13px]" :style="{ color: 'var(--text-primary)' }">
          <input v-model="copySaveBack" type="checkbox" class="cursor-pointer" />
          同时保存回原短语
        </label>

        <div class="mt-5 flex justify-end gap-2">
          <UButton variant="ghost" color="neutral" @click="emit('close')">取消</UButton>
          <UButton icon="i-heroicons-clipboard-document" @click="confirmCopy">复制</UButton>
        </div>
      </div>
    </div>
</template>
