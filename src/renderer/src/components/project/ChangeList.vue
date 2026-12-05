<script setup lang="ts">
/**
 * 重要变更（P1）：只记录值得长期保留的补充，跟随工作项生命周期。
 * 不做状态与流程编排，仅增删改。
 */
import { computed, reactive, ref, watch } from 'vue'
import { useProjectStore } from '../../stores/projectStore'
import { useToast } from '../../composables/useToast'
import ProjectModal from './ProjectModal.vue'
import ProjectConfirmDialog from './ProjectConfirmDialog.vue'
import { CHANGE_TYPE_OPTIONS, formatDateTime } from './form-utils'
import { CHANGE_TYPE_LABELS } from '../../../../shared/types/project'
import type { WorkItemChange, ChangeType, WorkItemChangeDraft } from '../../../../shared/types/project'

const props = defineProps<{ workItemId: string | null }>()
const store = useProjectStore()
const { notify } = useToast()

const list = computed(() => store.changes.value)
const open = ref(false)
const editing = ref<WorkItemChange | null>(null)
const saving = ref(false)

const form = reactive<{ title: string; content: string; type: ChangeType; sortOrder: number }>({
  title: '',
  content: '',
  type: 'other',
  sortOrder: 0
})

watch(
  () => props.workItemId,
  (id) => {
    if (!id) {
      open.value = false
      return
    }
  }
)

function startCreate(): void {
  if (!props.workItemId) return
  editing.value = null
  Object.assign(form, { title: '', content: '', type: 'other', sortOrder: 0 })
  open.value = true
}
function startEdit(c: WorkItemChange): void {
  editing.value = c
  Object.assign(form, { title: c.title, content: c.content, type: c.type, sortOrder: c.sortOrder })
  open.value = true
}

async function submit(): Promise<void> {
  if (!props.workItemId || !form.title.trim() || saving.value) return
  saving.value = true
  try {
    const draft: WorkItemChangeDraft = {
      title: form.title.trim(),
      content: form.content,
      type: form.type,
      sortOrder: Number(form.sortOrder) || 0
    }
    const res = editing.value
      ? await store.updateChange(editing.value.id, draft)
      : await store.createChange(props.workItemId, draft)
    if (res.ok) {
      notify(editing.value ? '变更已更新' : '变更已添加')
      open.value = false
    } else notify(res.error ?? '保存失败', 'error')
  } finally {
    saving.value = false
  }
}

const pendingRemove = ref<WorkItemChange | null>(null)
const removing = ref(false)

function askRemove(c: WorkItemChange): void {
  pendingRemove.value = c
}

async function confirmRemove(): Promise<void> {
  const c = pendingRemove.value
  if (!c || removing.value) return
  removing.value = true
  try {
    const res = await store.deleteChange(c.id)
    notify(res.ok ? '变更已删除' : res.error ?? '删除失败', res.ok ? 'success' : 'error')
    if (res.ok) pendingRemove.value = null
  } finally {
    removing.value = false
  }
}
</script>

<template>
  <div class="pf-card p-4">
    <div class="flex items-center justify-between">
      <div>
        <h4 class="text-[14px] font-semibold">重要变更</h4>
        <p class="mt-0.5 text-[11px]" :style="{ color: 'var(--text-muted)' }">
          只记录初始方案之外、值得长期保留的补充信息。
        </p>
      </div>
      <UButton icon="i-heroicons-plus" size="xs" :disabled="!workItemId" @click="startCreate">添加</UButton>
    </div>

    <div v-if="!list.length" class="pf-empty mt-3 !py-5 text-[12px]">暂无重要变更</div>
    <div v-else class="mt-3 space-y-2">
      <div v-for="c in list" :key="c.id" class="rounded-lg border p-3" :style="{ borderColor: 'var(--border)' }">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <span class="pf-chip">{{ CHANGE_TYPE_LABELS[c.type] }}</span>
              <span class="truncate text-[13px] font-medium">{{ c.title }}</span>
            </div>
            <p v-if="c.content" class="mt-1.5 whitespace-pre-wrap text-[12px] leading-relaxed" :style="{ color: 'var(--text-secondary)' }">
              {{ c.content }}
            </p>
            <p class="mt-1.5 text-[10px]" :style="{ color: 'var(--text-muted)' }">
              {{ formatDateTime(c.updatedAt) }}
            </p>
          </div>
          <div class="flex shrink-0 items-center gap-1.5">
            <UButton color="neutral" variant="ghost" size="xs" @click="startEdit(c)">编辑</UButton>
            <UButton color="error" variant="ghost" size="xs" @click="askRemove(c)">删除</UButton>
          </div>
        </div>
      </div>
    </div>

    <ProjectModal
      :open="open"
      :title="editing ? '编辑重要变更' : '添加重要变更'"
      subtitle="变更跟随所属工作项，不单独设置归档或删除状态。"
      @close="open = false"
    >
      <div class="space-y-4">
        <div>
          <label class="pf-label">标题 *</label>
          <input v-model="form.title" class="pf-input" placeholder="例如：增加用户状态筛选" maxlength="200" />
        </div>
        <div>
          <label class="pf-label">分类</label>
          <select v-model="form.type" class="pf-select">
            <option v-for="o in CHANGE_TYPE_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
          </select>
        </div>
        <div>
          <label class="pf-label">内容</label>
          <textarea v-model="form.content" class="pf-textarea" rows="5" placeholder="记录结论、原因或最终确认的方案" />
        </div>
        <div>
          <label class="pf-label">排序值</label>
          <input v-model.number="form.sortOrder" type="number" min="0" class="pf-input" />
        </div>
      </div>
      <template #footer>
        <UButton color="neutral" variant="outline" size="sm" @click="open = false">取消</UButton>
        <UButton size="sm" :loading="saving" :disabled="!form.title.trim()" @click="submit">
          {{ editing ? '保存修改' : '添加' }}
        </UButton>
      </template>
    </ProjectModal>

    <ProjectConfirmDialog
      :open="!!pendingRemove"
      title="删除重要变更"
      :message="`确定删除「${pendingRemove?.title ?? ''}」吗？此变更会被永久删除，不可恢复。`"
      confirm-text="删除"
      danger
      :loading="removing"
      @close="pendingRemove = null"
      @confirm="confirmRemove"
    />
  </div>
</template>
