<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{
  open: boolean
  itemDialogMode: 'create' | 'edit'
  initialTitle: string
  initialContent: string
  initialTags: string
  initialPinned: boolean
  initialFavorite: boolean
}>()

const emit = defineEmits<{
  close: []
  submit: [payload: {
    title: string
    content: string
    tags: string
    pinned: boolean
    favorite: boolean
  }]
}>()

const formTitle = ref('')
const formContent = ref('')
const formTags = ref('')
const formPinned = ref(false)
const formFavorite = ref(false)

watch(
  () => props.open,
  (v) => {
    if (!v) return
    formTitle.value = props.initialTitle
    formContent.value = props.initialContent
    formTags.value = props.initialTags
    formPinned.value = props.initialPinned
    formFavorite.value = props.initialFavorite
  }
)

function submitItemDialog(): void {
  emit('submit', {
    title: formTitle.value,
    content: formContent.value,
    tags: formTags.value,
    pinned: formPinned.value,
    favorite: formFavorite.value
  })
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
        class="w-[560px] max-w-[92vw] rounded-2xl border p-5 shadow-2xl"
        :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
      >
        <h3 class="mb-4 text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">
          {{ itemDialogMode === 'create' ? '新建短语' : '编辑短语' }}
        </h3>
        <div class="space-y-3">
          <div>
            <label class="qp-label">标题（可选）</label>
            <input v-model="formTitle" class="qp-input" placeholder="便于识别的简短名称" />
          </div>
          <div>
            <label class="qp-label">内容</label>
            <textarea
              v-model="formContent"
              rows="6"
              class="qp-input resize-none"
              placeholder="支持变量：{date} {time} {datetime} {year} {month} {day} {weekday} {clipboard} {nl}"
            ></textarea>
          </div>
          <div>
            <label class="qp-label">标签（逗号分隔，最多 10 个）</label>
            <input v-model="formTags" class="qp-input" placeholder="客服, 问候" />
          </div>
          <div class="flex items-center gap-4">
            <label class="flex cursor-pointer items-center gap-1.5 text-[13px]" :style="{ color: 'var(--text-primary)' }">
              <input v-model="formPinned" type="checkbox" class="cursor-pointer" /> 置顶
            </label>
            <label class="flex cursor-pointer items-center gap-1.5 text-[13px]" :style="{ color: 'var(--text-primary)' }">
              <input v-model="formFavorite" type="checkbox" class="cursor-pointer" /> 收藏
            </label>
          </div>
        </div>
        <div class="mt-5 flex justify-end gap-2">
          <UButton variant="ghost" color="neutral" @click="emit('close')">取消</UButton>
          <UButton @click="submitItemDialog">保存</UButton>
        </div>
      </div>
    </div>
</template>
