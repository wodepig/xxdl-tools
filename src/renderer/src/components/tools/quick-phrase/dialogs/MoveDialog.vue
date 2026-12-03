<script setup lang="ts">
import { ref, watch } from 'vue'
import type { QuickPhraseGroupSummary } from '../../../../../../shared/types/quick-phrase'

const props = defineProps<{
  open: boolean
  initialTargetId: string
  groups: QuickPhraseGroupSummary[]
  activeGroupId: string
  selectedIds: Set<string>
}>()

const emit = defineEmits<{
  close: []
  submit: [payload: { targetId: string }]
}>()

const moveTargetId = ref('')

watch(
  () => props.open,
  (v) => {
    if (!v) return
    moveTargetId.value = props.initialTargetId
  }
)

function confirmMove(): void {
  emit('submit', { targetId: moveTargetId.value })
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
        <h3 class="mb-3 text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">
          移动 {{ selectedIds.size }} 条短语
        </h3>
        <label class="qp-label">目标分组</label>
        <select v-model="moveTargetId" class="qp-input cursor-pointer">
          <option v-for="g in groups.filter((x) => x.id !== activeGroupId)" :key="g.id" :value="g.id">
            {{ g.name }}（{{ g.itemCount }} 条）
          </option>
        </select>
        <p class="mt-2 text-[11px]" :style="{ color: 'var(--text-muted)' }">复制/编辑次数会一起迁移</p>
        <div class="mt-5 flex justify-end gap-2">
          <UButton variant="ghost" color="neutral" @click="emit('close')">取消</UButton>
          <UButton @click="confirmMove">移动</UButton>
        </div>
      </div>
    </div>
</template>
