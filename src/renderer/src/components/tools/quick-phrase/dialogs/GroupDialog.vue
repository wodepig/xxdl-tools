<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{
  open: boolean
  groupDialogMode: 'create' | 'rename'
  initialName: string
}>()

const emit = defineEmits<{
  close: []
  submit: [payload: { name: string }]
}>()

const groupNameInput = ref('')

watch(
  () => props.open,
  (v) => {
    if (!v) return
    groupNameInput.value = props.initialName
  }
)

function submitGroupDialog(): void {
  emit('submit', { name: groupNameInput.value })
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
        class="w-[400px] max-w-[90vw] rounded-2xl border p-5 shadow-2xl"
        :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
      >
        <h3 class="mb-4 text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">
          {{ groupDialogMode === 'create' ? '新建分组' : '重命名分组' }}
        </h3>
        <label class="qp-label">分组名称</label>
        <input
          v-model="groupNameInput"
          class="qp-input"
          placeholder="如：客服话术"
          @keydown.enter="submitGroupDialog"
        />
        <p class="mt-2 text-[11px]" :style="{ color: 'var(--text-muted)' }">
          名称会作为文件名（自动去除 \ / : * ? " &lt; &gt; | 等非法字符）
        </p>
        <div class="mt-5 flex justify-end gap-2">
          <UButton variant="ghost" color="neutral" @click="emit('close')">取消</UButton>
          <UButton @click="submitGroupDialog">确定</UButton>
        </div>
      </div>
    </div>
</template>
