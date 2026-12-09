<script setup lang="ts">
/**
 * 待办卡片：列表（list）与看板（board）共用。
 * 只负责展示和抛事件，不持有业务状态；拖拽手柄只在看板出现。
 */
import { computed } from 'vue'
import { TODO_PRIORITY_LABELS } from '../../../../shared/types/todo'
import type { TodoItem } from '../../../../shared/types/todo'
import {
  formatTodoDue,
  formatTodoDueFull,
  isTodoOverdue
} from '../../../../shared/todo-time'

const props = withDefaults(
  defineProps<{
    todo: TodoItem
    variant?: 'list' | 'board'
    mode?: 'active' | 'trash'
    focused?: boolean
  }>(),
  {
    variant: 'list',
    mode: 'active',
    focused: false
  }
)

const emit = defineEmits<{
  toggle: [todo: TodoItem]
  edit: [todo: TodoItem]
  convert: [todo: TodoItem]
  remove: [todo: TodoItem]
  restore: [todo: TodoItem]
  purge: [todo: TodoItem]
  dragstart: [todo: TodoItem, event: DragEvent]
}>()

const overdue = computed(() => isTodoOverdue(props.todo))
const dueText = computed(() => formatTodoDue(props.todo))
const dueTitle = computed(() => formatTodoDueFull(props.todo))
const priorityLabel = computed(() => TODO_PRIORITY_LABELS[props.todo.priority])
const priorityShort = computed(() => priorityLabel.value.replace('优先级', ''))
const createdLabel = computed(() => {
  const d = new Date(props.todo.createdAt)
  return `${d.getMonth() + 1}/${d.getDate()}`
})

function onDragStart(event: DragEvent): void {
  emit('dragstart', props.todo, event)
}
</script>

<template>
  <div
    class="todo-card"
    :class="[`is-${variant}`, { done: todo.status === 'done', focused, overdue }]"
    :data-todo="todo.id"
    @dblclick="emit('edit', todo)"
  >
    <button
      v-if="mode === 'active'"
      class="todo-check"
      :class="{ done: todo.status === 'done' }"
      :title="todo.status === 'done' ? '标记为待办' : '标记为已完成'"
      @click.stop="emit('toggle', todo)"
    >
      <UIcon v-if="todo.status === 'done'" name="i-heroicons-check" :size="11" />
    </button>
    <span v-else class="todo-check is-static" />

    <div class="todo-card-main">
      <div class="todo-card-title-row">
        <span class="todo-prio-dot" :class="todo.priority" :title="priorityLabel" />
        <span class="todo-card-title">{{ todo.title }}</span>
        <span v-if="variant === 'board'" class="todo-prio-tag" :class="todo.priority">
          {{ priorityShort }}
        </span>
      </div>
      <div v-if="todo.note" class="todo-card-note" :title="todo.note">{{ todo.note }}</div>
      <div class="todo-card-meta">
        <span v-if="variant === 'list'" class="todo-prio-text" :class="todo.priority">
          {{ priorityShort }}
        </span>
        <span class="todo-due" :class="{ overdue }" :title="dueTitle">
          <UIcon name="i-heroicons-clock" :size="12" />{{ dueText }}
          <template v-if="overdue"> · 逾期</template>
        </span>
        <span v-if="todo.projectName" class="todo-project" :title="`关联项目：${todo.projectName}`">
          <UIcon name="i-heroicons-folder" :size="12" />{{ todo.projectName }}
        </span>
        <span v-else class="todo-project is-none">独立待办</span>
        <span v-if="variant === 'list'" class="todo-created">创建 {{ createdLabel }}</span>
      </div>
    </div>

    <div class="todo-card-actions">
      <template v-if="mode === 'active'">
        <button
          v-if="todo.status !== 'done'"
          class="todo-act convert"
          title="转为项目任务"
          @click.stop="emit('convert', todo)"
        >
          <UIcon name="i-heroicons-arrow-right-circle" :size="14" /><span class="label">转任务</span>
        </button>
        <button class="todo-act" title="编辑" @click.stop="emit('edit', todo)">
          <UIcon name="i-heroicons-pencil-square" :size="14" /><span class="label">编辑</span>
        </button>
        <button class="todo-act danger" title="移入回收站" @click.stop="emit('remove', todo)">
          <UIcon name="i-heroicons-trash" :size="14" /><span class="label">删除</span>
        </button>
      </template>
      <template v-else>
        <button class="todo-act" title="恢复" @click.stop="emit('restore', todo)">
          <UIcon name="i-heroicons-arrow-uturn-left" :size="14" /><span class="label">恢复</span>
        </button>
        <button class="todo-act danger" title="彻底删除" @click.stop="emit('purge', todo)">
          <UIcon name="i-heroicons-x-circle" :size="14" /><span class="label">删除</span>
        </button>
      </template>
    </div>

    <span
      v-if="variant === 'board'"
      class="todo-drag"
      draggable="true"
      title="拖动改期 / 完成"
      role="button"
      tabindex="0"
      @dragstart.stop="onDragStart"
      @click.stop
    >
      <UIcon name="i-heroicons-bars-2" :size="13" />
    </span>
  </div>
</template>
