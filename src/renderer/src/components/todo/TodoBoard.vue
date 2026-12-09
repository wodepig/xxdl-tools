<script setup lang="ts">
/**
 * 待办看板：按截止时间六列分组。
 * 拖拽用原生 HTML5 DnD：拖到日期列改期，拖到待定清空，拖到已完成勾选；
 * 具体写库由父页面根据 bucket 计算 patch，本组件只管交互和高亮。
 */
import { ref } from 'vue'
import TodoCard from './TodoCard.vue'
import TodoEditForm from './TodoEditForm.vue'
import type { TodoItem, TodoPatch } from '../../../../shared/types/todo'
import type { Project } from '../../../../shared/types/project'
import type { TodoBucket } from '../../../../shared/todo-time'

interface TodoBoardColumn {
  bucket: TodoBucket
  label: string
  items: TodoItem[]
}

defineProps<{
  columns: TodoBoardColumn[]
  editingId?: string | null
  focusedId?: string | null
  projects?: Project[]
  saving?: boolean
}>()
const emit = defineEmits<{
  toggle: [todo: TodoItem]
  edit: [todo: TodoItem]
  convert: [todo: TodoItem]
  remove: [todo: TodoItem]
  drop: [todo: TodoItem, bucket: TodoBucket]
  add: [bucket: TodoBucket]
  save: [patch: TodoPatch]
  cancel: []
}>()

const dragging = ref<TodoItem | null>(null)
const overBucket = ref<TodoBucket | null>(null)

const ADDABLE: TodoBucket[] = ['today', 'week', 'later', 'undated']

function canAdd(bucket: TodoBucket): boolean {
  return ADDABLE.includes(bucket)
}

function onDragStart(todo: TodoItem, event: DragEvent): void {
  dragging.value = todo
  overBucket.value = null
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', todo.id)
  }
}

function onDragOver(bucket: TodoBucket, event: DragEvent): void {
  if (!dragging.value) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  overBucket.value = bucket
}

function onDragLeave(bucket: TodoBucket, event: DragEvent): void {
  const el = event.currentTarget as HTMLElement | null
  const related = event.relatedTarget as Node | null
  if (el && related && el.contains(related)) return
  if (overBucket.value === bucket) overBucket.value = null
}

function onDrop(bucket: TodoBucket, event: DragEvent): void {
  event.preventDefault()
  const todo = dragging.value
  overBucket.value = null
  dragging.value = null
  if (!todo) return
  emit('drop', todo, bucket)
}

function onDragEnd(): void {
  dragging.value = null
  overBucket.value = null
}
</script>

<template>
  <div class="todo-board">
    <section
      v-for="col in columns"
      :key="col.bucket"
      class="todo-column"
      :class="{
        'is-over': overBucket === col.bucket,
        'is-invalid': col.bucket === 'overdue',
        'is-done': col.bucket === 'done'
      }"
      @dragover="onDragOver(col.bucket, $event)"
      @dragleave="onDragLeave(col.bucket, $event)"
      @drop="onDrop(col.bucket, $event)"
      @dragend="onDragEnd"
    >
      <header class="todo-col-head">
        <span class="todo-col-dot" :class="col.bucket" />
        <span class="todo-col-title">{{ col.label }}</span>
        <span class="todo-col-count">{{ col.items.length }}</span>
        <button
          v-if="canAdd(col.bucket)"
          class="todo-col-add"
          type="button"
          :title="`在「${col.label}」新建待办`"
          @click.stop="emit('add', col.bucket)"
        >
          <UIcon name="i-heroicons-plus" :size="13" />
        </button>
      </header>

      <div class="todo-col-body">
        <template v-for="t in col.items" :key="t.id">
          <TodoEditForm
            v-if="editingId === t.id"
            :todo="t"
            :projects="projects ?? []"
            :saving="saving ?? false"
            @save="emit('save', $event)"
            @cancel="emit('cancel')"
          />
          <TodoCard
            v-else
            :todo="t"
            :focused="focusedId === t.id"
            variant="board"
            @toggle="emit('toggle', $event)"
            @edit="emit('edit', $event)"
            @convert="emit('convert', $event)"
            @remove="emit('remove', $event)"
            @dragstart="onDragStart"
          />
        </template>
        <div v-if="!col.items.length" class="todo-col-empty">
          {{ col.bucket === 'overdue' ? '没有逾期' : '暂无待办' }}
        </div>
      </div>
    </section>
  </div>
</template>
