<script setup lang="ts">
/**
 * 工作台「待办」页（DevDesk 风格）。
 *
 * 数据来自独立 todo_item 表，不复用 project_task / project_work_item；
 * 支持快速添加、优先级 / 截止日期 / 可选关联项目、勾选完成、行内编辑、软删除与回收站。
 */
import { computed, onMounted, reactive, ref } from 'vue'
import { useTodoStore } from '../../stores/todoStore'
import { useToast } from '../../composables/useToast'
import { ipcClient } from '../../ipc/client'
import { TODO_PRIORITY_LABELS } from '../../../../shared/types/todo'
import type { TodoItem, TodoPriority, TodoPatch, Project } from '../../../../shared/index'

type FilterKey = 'all' | 'pending' | 'done' | 'high' | 'trash'

const store = useTodoStore()
const { notify } = useToast()
const projects = ref<Project[]>([])
const filter = ref<FilterKey>('all')
const showForm = ref(false)
const saving = ref(false)
const editingId = ref<string | null>(null)

interface FormState {
  title: string
  note: string
  priority: TodoPriority
  due: string
  projectId: string
}
function blank(): FormState {
  return { title: '', note: '', priority: 'mid', due: '', projectId: '' }
}
const form = reactive<FormState>(blank())
const edit = reactive<FormState>(blank())

const filters: { key: FilterKey; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'pending', label: '待办' },
  { key: 'done', label: '已完成' },
  { key: 'high', label: '高优先级' },
  { key: 'trash', label: '回收站' }
]

const todayStart = computed(() => {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
})

const rows = computed<TodoItem[]>(() => {
  const list = store.items.value
  if (filter.value === 'high') return list.filter((t) => t.priority === 'high' && t.status === 'pending')
  return list
})

const stats = computed(() => {
  const list = store.items.value
  return {
    total: list.length,
    pending: list.filter((t) => t.status === 'pending').length,
    done: list.filter((t) => t.status === 'done').length,
    dueToday: list.filter(
      (t) =>
        t.status === 'pending' &&
        t.dueAt !== null &&
        t.dueAt >= todayStart.value &&
        t.dueAt < todayStart.value + 86400000
    ).length
  }
})

function dateToInput(ts: number | null): string {
  if (ts === null) return ''
  const d = new Date(ts)
  const pad = (v: number): string => String(v).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
function inputToTs(v: string): number | null {
  if (!v) return null
  const [y, m, d] = v.split('-').map(Number)
  if (!y || !m || !d) return null
  return new Date(y, m - 1, d).getTime()
}
function dueLabel(t: TodoItem): string {
  if (t.dueAt === null) return '待定'
  const d = new Date(t.dueAt)
  const pad = (v: number): string => String(v).padStart(2, '0')
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
function isOverdue(t: TodoItem): boolean {
  return t.status === 'pending' && t.dueAt !== null && t.dueAt < todayStart.value
}

async function setFilter(key: FilterKey): Promise<void> {
  filter.value = key
  showForm.value = false
  editingId.value = null
  await store.setView(key === 'trash' ? 'trash' : 'active')
  if (key === 'pending') await store.setStatus('pending')
  else if (key === 'done') await store.setStatus('done')
  else await store.setStatus(null)
}

function startCreate(): void {
  editingId.value = null
  Object.assign(form, blank())
  showForm.value = true
}

async function submitCreate(): Promise<void> {
  if (!form.title.trim() || saving.value) return
  saving.value = true
  const res = await store.create({
    title: form.title.trim(),
    note: form.note,
    priority: form.priority,
    dueAt: inputToTs(form.due),
    projectId: form.projectId || null
  })
  saving.value = false
  if (res.ok) {
    notify('待办已添加')
    showForm.value = false
    Object.assign(form, blank())
  } else {
    notify(res.error ?? '添加失败', 'error')
  }
}

function startEdit(t: TodoItem): void {
  showForm.value = false
  editingId.value = t.id
  Object.assign(edit, {
    title: t.title,
    note: t.note,
    priority: t.priority,
    due: dateToInput(t.dueAt),
    projectId: t.projectId ?? ''
  })
}

async function submitEdit(id: string): Promise<void> {
  if (!edit.title.trim() || saving.value) return
  saving.value = true
  const patch: TodoPatch = {
    title: edit.title.trim(),
    note: edit.note,
    priority: edit.priority,
    dueAt: inputToTs(edit.due),
    projectId: edit.projectId || null
  }
  const res = await store.update(id, patch)
  saving.value = false
  if (res.ok) {
    notify('待办已更新')
    editingId.value = null
  } else {
    notify(res.error ?? '保存失败', 'error')
  }
}

async function toggle(t: TodoItem): Promise<void> {
  const res = await store.toggle(t.id, t.status !== 'done')
  if (!res.ok) notify(res.error ?? '操作失败', 'error')
}
async function remove(t: TodoItem): Promise<void> {
  const res = await store.remove(t.id)
  notify(res.ok ? '已移入回收站' : res.error ?? '删除失败', res.ok ? 'success' : 'error')
}
async function restore(t: TodoItem): Promise<void> {
  const res = await store.restore(t.id)
  notify(res.ok ? '已恢复' : res.error ?? '恢复失败', res.ok ? 'success' : 'error')
}
async function purge(t: TodoItem): Promise<void> {
  const res = await store.purge(t.id)
  notify(res.ok ? '已彻底删除' : res.error ?? '删除失败', res.ok ? 'success' : 'error')
}

onMounted(async () => {
  await store.setView('active')
  await store.refresh()
  if (store.error.value) notify(store.error.value, 'error')
  try {
    projects.value = await ipcClient.project.getProjects('active')
  } catch {
    projects.value = []
  }
})
</script>

<template>
  <div class="ds-content">
    <div class="ds-page-head">
      <div>
        <h1 class="ds-page-title">待办</h1>
        <p class="ds-page-desc">
          轻量勾选清单 · 独立存储，不占用项目内的工作项；可设置优先级、截止日期与关联项目。
        </p>
      </div>
      <div class="ds-page-actions">
        <button class="ds-btn primary" @click="startCreate">
          <UIcon name="i-heroicons-plus" :size="15" /> 新建待办
        </button>
      </div>
    </div>

    <div class="ds-chip-row">
      <button
        v-for="f in filters"
        :key="f.key"
        class="ds-chip"
        :class="{ active: filter === f.key, accent: filter === f.key && f.key === 'high' }"
        @click="setFilter(f.key)"
      >
        {{ f.label }}
      </button>
      <span class="ml-auto self-center text-[12px] ds-muted">
        共 {{ stats.total }} 项 · 待办 {{ stats.pending }} · 已完成 {{ stats.done }} · 今天到期 {{ stats.dueToday }}
      </span>
    </div>

    <!-- 快速添加 -->
    <div v-if="showForm && filter !== 'trash'" class="ds-card !mb-4">
      <div class="ds-card-head !mb-3">
        <div class="ds-card-title"><UIcon name="i-heroicons-plus-circle" :size="16" /> 添加待办</div>
        <button class="ds-btn ghost sm" @click="showForm = false">收起</button>
      </div>
      <div class="ds-form-row">
        <input
          v-model="form.title"
          class="ds-input"
          placeholder="要做什么？例如：整理项目周报"
          maxlength="200"
          @keydown.enter="submitCreate"
        />
        <select v-model="form.priority" class="ds-select !w-36">
          <option value="high">高优先级</option>
          <option value="mid">中优先级</option>
          <option value="low">低优先级</option>
        </select>
        <input v-model="form.due" type="date" class="ds-input !w-40" title="截止日期" />
        <select v-model="form.projectId" class="ds-select !w-44" title="关联项目（可选）">
          <option value="">不关联项目</option>
          <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
        <button class="ds-btn primary" :disabled="!form.title.trim() || saving" @click="submitCreate">添加</button>
      </div>
      <textarea
        v-model="form.note"
        class="ds-textarea mt-3"
        rows="2"
        placeholder="备注（可选）"
        maxlength="20000"
      />
    </div>

    <!-- 列表 -->
    <div class="ds-card">
      <div class="ds-card-head">
        <div>
          <div class="ds-card-title">
            <UIcon name="i-heroicons-clipboard-document-list" :size="16" />
            {{ filter === 'trash' ? '回收站' : '待办清单' }}
          </div>
          <div class="ds-card-sub">
            {{ filter === 'trash' ? '可恢复或彻底删除' : '点击左侧方框勾选完成，行内可编辑' }}
          </div>
        </div>
        <span class="ds-section-label">{{ rows.length }} 项</span>
      </div>

      <div v-if="store.loading.value && !rows.length" class="ds-empty">正在读取待办…</div>
      <div v-else-if="!rows.length" class="ds-empty">
        {{ filter === 'trash' ? '回收站是空的。' : '这里还没有待办，点右上角「新建待办」添加一条。' }}
      </div>

      <template v-else>
        <!-- 行内编辑 -->
        <template v-for="t in rows" :key="t.id">
          <div v-if="editingId === t.id" class="ds-card !mb-3 !shadow-none" :style="{ background: 'var(--ds-bg-soft)' }">
            <div class="ds-form-row">
              <input v-model="edit.title" class="ds-input" maxlength="200" @keydown.enter="submitEdit(t.id)" />
              <select v-model="edit.priority" class="ds-select !w-32">
                <option value="high">高</option>
                <option value="mid">中</option>
                <option value="low">低</option>
              </select>
              <input v-model="edit.due" type="date" class="ds-input !w-40" />
              <select v-model="edit.projectId" class="ds-select !w-44">
                <option value="">不关联项目</option>
                <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}</option>
              </select>
            </div>
            <textarea v-model="edit.note" class="ds-textarea mt-3" rows="2" placeholder="备注" />
            <div class="ds-inline-actions mt-3">
              <button class="ds-btn primary sm" :disabled="!edit.title.trim() || saving" @click="submitEdit(t.id)">保存</button>
              <button class="ds-btn sm" @click="editingId = null">取消</button>
            </div>
          </div>

          <div v-else class="ds-task" :class="{ done: t.status === 'done' }">
            <button
              v-if="filter !== 'trash'"
              class="ds-check"
              :class="{ done: t.status === 'done' }"
              :title="t.status === 'done' ? '标记为待办' : '标记为已完成'"
              @click="toggle(t)"
            >
              <UIcon v-if="t.status === 'done'" name="i-heroicons-check" :size="11" />
            </button>
            <span v-else class="ds-check !cursor-default" />

            <div class="ds-task-main">
              <div class="ds-task-title">{{ t.title }}</div>
              <div class="ds-task-sub">
                <span class="ds-prio" :class="t.priority">{{ TODO_PRIORITY_LABELS[t.priority] }}</span>
                <span class="ds-due flex items-center gap-1" :class="{ overdue: isOverdue(t) }">
                  <UIcon name="i-heroicons-clock" :size="12" /> {{ dueLabel(t) }}
                </span>
                <span v-if="t.projectName" class="flex items-center gap-1">
                  <UIcon name="i-heroicons-folder" :size="12" /> {{ t.projectName }}
                </span>
                <span v-if="t.note" class="max-w-[280px] truncate" :title="t.note">{{ t.note }}</span>
              </div>
            </div>

            <div class="ds-task-actions">
              <template v-if="filter !== 'trash'">
                <button title="编辑" @click="startEdit(t)"><UIcon name="i-heroicons-pencil-square" :size="15" /></button>
                <button class="danger" title="移入回收站" @click="remove(t)"><UIcon name="i-heroicons-trash" :size="15" /></button>
              </template>
              <template v-else>
                <button title="恢复" @click="restore(t)"><UIcon name="i-heroicons-arrow-uturn-left" :size="15" /></button>
                <button class="danger" title="彻底删除" @click="purge(t)"><UIcon name="i-heroicons-x-circle" :size="15" /></button>
              </template>
            </div>
          </div>
        </template>
      </template>
    </div>
  </div>
</template>
