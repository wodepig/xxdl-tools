<script setup lang="ts">
/**
 * 待办编辑表单：列表行内编辑与看板编辑抽屉共用。
 * 只维护表单状态，保存时把 patch 抛给父页面；日期/时间解析统一走 shared/todo-time。
 */
import { computed, onMounted, reactive, watch } from 'vue'
import AppSelect from '../common/AppSelect.vue'
import { TODO_PRIORITY_LABELS } from '../../../../shared/types/todo'
import type { TodoItem, TodoPatch, TodoPriority } from '../../../../shared/types/todo'
import type { Project } from '../../../../shared/types/project'
import { todoDueFromParts, todoDueToParts } from '../../../../shared/todo-time'

const props = withDefaults(
  defineProps<{
    todo: TodoItem
    projects: Project[]
    saving?: boolean
  }>(),
  { saving: false }
)

const emit = defineEmits<{
  save: [patch: TodoPatch]
  cancel: []
}>()

const form = reactive({
  title: '',
  note: '',
  priority: 'mid' as TodoPriority,
  date: '',
  time: '',
  projectId: ''
})

const priorityOptions = [
  { value: 'high', label: '高优先级' },
  { value: 'mid', label: '中优先级' },
  { value: 'low', label: '低优先级' }
]

const projectOptions = computed(() => [
  { value: '', label: '独立待办' },
  ...props.projects.map((p) => ({ value: p.id, label: p.name }))
])

function reset(): void {
  const parts = todoDueToParts(props.todo.dueAt, props.todo.dueHasTime)
  Object.assign(form, {
    title: props.todo.title,
    note: props.todo.note,
    priority: props.todo.priority,
    date: parts.date,
    time: parts.time,
    projectId: props.todo.projectId ?? ''
  })
}

function clearDue(): void {
  form.date = ''
  form.time = ''
}

/** 先填时间没填日期：自动补今天，避免“时间被静默丢掉” */
function onTimeChange(): void {
  if (form.time && !form.date) {
    form.date = todoDueToParts(Date.now(), false).date
  }
}

const canSave = computed(() => !!form.title.trim() && !props.saving)

function submit(): void {
  if (!canSave.value) return
  const due = todoDueFromParts(form.date, form.time)
  emit('save', {
    title: form.title.trim(),
    note: form.note,
    priority: form.priority,
    dueAt: due.dueAt,
    dueHasTime: due.dueHasTime,
    projectId: form.projectId || null
  })
}

onMounted(reset)
watch(() => props.todo.id, reset)
</script>

<template>
  <div class="todo-edit-card">
    <input
      v-model="form.title"
      class="ds-input todo-edit-title"
      placeholder="待办标题"
      maxlength="200"
      @keydown.enter.prevent="submit"
    />

    <div class="todo-edit-row">
      <AppSelect v-model="form.priority" :options="priorityOptions" size="sm" class="!w-32" title="优先级" />
      <label class="todo-edit-field">
        <span>截止日期</span>
        <input v-model="form.date" type="date" class="ds-input" />
      </label>
      <label class="todo-edit-field">
        <span>时间</span>
        <input
          v-model="form.time"
          type="time"
          step="60"
          class="ds-input todo-time-input"
          title="可选；不填则只记日期"
          @change="onTimeChange"
        />
      </label>
      <button v-if="form.date || form.time" class="ds-btn ghost sm" type="button" @click="clearDue">
        清空截止
      </button>
      <AppSelect
        v-model="form.projectId"
        :options="projectOptions"
        size="sm"
        class="!w-44"
        title="关联项目"
        searchable
      />
    </div>

    <textarea v-model="form.note" class="ds-textarea mt-3" rows="2" placeholder="备注" maxlength="20000" />

    <div class="todo-edit-actions">
      <span class="todo-edit-prio">{{ TODO_PRIORITY_LABELS[form.priority] }}</span>
      <button class="ds-btn sm" type="button" @click="emit('cancel')">取消</button>
      <button class="ds-btn primary sm" type="button" :disabled="!canSave" @click="submit">保存</button>
    </div>
  </div>
</template>
