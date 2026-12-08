<script setup lang="ts">
/**
 * 工作台「待办」页（DevDesk `#todos`）。
 *
 * 数据来自独立 todo_item 表，不复用 project_task / project_prompt；
 * 支持常驻快捷创建（回车提交）、优先级 / 截止日期 / 关联项目、勾选完成、
 * 行内编辑、软删除与回收站，以及「转任务」（真实创建 project_task 后归档原待办）。
 */
import { computed, nextTick, onMounted, reactive, ref } from 'vue'
import { useTodoStore } from '../../stores/todoStore'
import { useProjectStore } from '../../stores/projectStore'
import { useToast } from '../../composables/useToast'
import { ipcClient } from '../../ipc/client'
import ProjectModal from '../../components/project/ProjectModal.vue'
import { TODO_PRIORITY_LABELS } from '../../../../shared/types/todo'
import type { TodoItem, TodoPriority, TodoPatch, Project } from '../../../../shared/index'
import type { ProjectTaskDraft, Priority } from '../../../../shared/types/project'
import '../../assets/desk.css'

type FilterKey = 'all' | 'pending' | 'done' | 'high' | 'trash'

const store = useTodoStore()
const projectStore = useProjectStore()
const { notify } = useToast()
const projects = ref<Project[]>([])

/** 待办优先级（快捷创建用完整文案） */
const TODO_PRIORITY_OPTIONS = [
  { value: 'high', label: '高优先级' },
  { value: 'mid', label: '中优先级' },
  { value: 'low', label: '低优先级' }
]
/** 待办优先级（行内编辑用短文案） */
const TODO_PRIORITY_SHORT_OPTIONS = [
  { value: 'high', label: '高' },
  { value: 'mid', label: '中' },
  { value: 'low', label: '低' }
]
/** 关联项目：空值代表独立待办 */
const todoProjectOptions = computed(() => [
  { value: '', label: '独立待办' },
  ...projects.value.map((p) => ({ value: p.id, label: p.name }))
])
/** 行内编辑的关联项目：空值代表不关联 */
const todoProjectOptionsShort = computed(() => [
  { value: '', label: '不关联项目' },
  ...projects.value.map((p) => ({ value: p.id, label: p.name }))
])
const filter = ref<FilterKey>('all')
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
/** 常驻快捷创建表单；提交后重置并保持焦点，可连续录入 */
const quick = reactive<FormState>(blank())
const quickMore = ref(false)
const quickInput = ref<HTMLInputElement | null>(null)
const edit = reactive<FormState>(blank())

/** 列表里的短标签（参考页用「高 / 中 / 低」），完整文案仍走共享常量 */
const PRIO_SHORT: Record<TodoPriority, string> = { high: '高', mid: '中', low: '低' }

const filters: { key: FilterKey; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'pending', label: '未完成' },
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

function pad2(v: number): string {
  return String(v).padStart(2, '0')
}
function dateToInput(ts: number | null): string {
  if (ts === null) return ''
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}
function inputToTs(v: string): number | null {
  if (!v) return null
  const [y, m, d] = v.split('-').map(Number)
  if (!y || !m || !d) return null
  return new Date(y, m - 1, d).getTime()
}
function shortDate(ts: number): string {
  const d = new Date(ts)
  return `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}`
}
function fullDate(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}
function createdLabel(t: TodoItem): string {
  return shortDate(t.createdAt)
}
function dueLabel(t: TodoItem): string {
  return t.dueAt === null ? '待定' : shortDate(t.dueAt)
}
function isOverdue(t: TodoItem): boolean {
  return t.status === 'pending' && t.dueAt !== null && t.dueAt < todayStart.value
}

async function setFilter(key: FilterKey): Promise<void> {
  filter.value = key
  editingId.value = null
  await store.setView(key === 'trash' ? 'trash' : 'active')
  if (key === 'pending') await store.setStatus('pending')
  else if (key === 'done') await store.setStatus('done')
  else await store.setStatus(null)
}

/** 页头按钮：展开完整字段并把光标放进快捷输入框；回收站视图先切回清单 */
async function focusQuick(): Promise<void> {
  if (filter.value === 'trash') await setFilter('all')
  quickMore.value = true
  await nextTick()
  quickInput.value?.focus()
}

async function submitQuick(): Promise<void> {
  if (!quick.title.trim() || saving.value) return
  saving.value = true
  const createdPriority = quick.priority
  const res = await store.create({
    title: quick.title.trim(),
    note: quick.note,
    priority: quick.priority,
    dueAt: inputToTs(quick.due),
    projectId: quick.projectId || null
  })
  saving.value = false
  if (!res.ok) {
    notify(res.error ?? '添加失败', 'error')
    return
  }
  notify('待办已添加')
  // 当前筛选若会隐藏这条新待办，切回「全部」，避免被误认为添加失败
  if (filter.value === 'done' || (filter.value === 'high' && createdPriority !== 'high')) {
    await setFilter('all')
  }
  Object.assign(quick, blank())
  void nextTick(() => quickInput.value?.focus())
}

function startEdit(t: TodoItem): void {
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

// ——— 转任务：真实创建 project_task，成功后原待办软删除进回收站 ———

const convertOpen = ref(false)
const convertTarget = ref<TodoItem | null>(null)
const convertForm = reactive({ title: '', description: '', projectId: '' })
const converting = ref(false)
const projectOptions = computed(() => [
  { value: '', label: '未绑定项目' },
  ...projects.value.map((p) => ({ value: p.id, label: p.name }))
])

function openConvert(t: TodoItem): void {
  editingId.value = null
  convertTarget.value = t
  // 已归档 / 回收站项目不在 active 下拉里，回退成「未绑定项目」，避免建出看不见的任务
  const boundProjectId =
    t.projectId && projects.value.some((p) => p.id === t.projectId) ? t.projectId : ''
  Object.assign(convertForm, {
    title: t.title,
    description: t.note,
    projectId: boundProjectId
  })
  convertOpen.value = true
}

async function submitConvert(): Promise<void> {
  const t = convertTarget.value
  if (!t || !convertForm.title.trim() || converting.value) return
  converting.value = true
  try {
    const priority: Priority = t.priority === 'high' ? 3 : t.priority === 'mid' ? 2 : 1
    const draft: ProjectTaskDraft = {
      projectId: convertForm.projectId || null,
      moduleId: null,
      title: convertForm.title.trim(),
      description: convertForm.description,
      status: 'pending',
      priority,
      progress: 0,
      startAt: null,
      endAt: t.dueAt,
      actualStartAt: null,
      actualEndAt: null,
      sortOrder: projectStore.tasks.value.length
    }
    const res = await projectStore.createTask(draft)
    if (!res.ok) {
      notify(res.error ?? '转任务失败', 'error')
      return
    }
    const archived = await store.remove(t.id)
    if (!archived.ok) {
      notify('任务已创建，但待办归档失败', 'error')
      return
    }
    notify(`已转为任务「${draft.title}」，原待办已移入回收站`)
    convertOpen.value = false
    convertTarget.value = null
  } finally {
    converting.value = false
  }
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
        <p class="ds-page-desc">随手记录的碎片提醒，可关联到项目，成熟后再转为任务。</p>
      </div>
      <div class="ds-page-actions">
        <button class="ds-btn primary" @click="focusQuick">
          <UIcon name="i-heroicons-plus" :size="15" /> 快速添加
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
        共 {{ stats.total }} 项 · 未完成 {{ stats.pending }} · 已完成 {{ stats.done }} · 今天到期 {{ stats.dueToday }}
      </span>
    </div>

    <!-- 常驻快捷创建：回车提交，可连续录入；「更多」补充截止日期与备注 -->
    <div v-if="filter !== 'trash'" class="ds-quick-add">
      <div class="ds-quick-row">
        <input
          ref="quickInput"
          v-model="quick.title"
          class="ds-input"
          placeholder="要做什么？回车即可快速添加…"
          maxlength="200"
          @keydown.enter="submitQuick"
        />
        <AppSelect v-model="quick.priority" :options="TODO_PRIORITY_OPTIONS" size="sm" class="ds-quick-select" title="优先级" />
        <AppSelect v-model="quick.projectId" :options="todoProjectOptions" size="sm" class="ds-quick-select" title="关联项目（可选）" />
        <button class="ds-btn ghost sm" @click="quickMore = !quickMore">
          <UIcon name="i-heroicons-ellipsis-horizontal" :size="14" />{{ quickMore ? '收起' : '更多' }}
        </button>
        <button class="ds-btn primary" :disabled="!quick.title.trim() || saving" @click="submitQuick">添加</button>
      </div>
      <div v-if="quickMore" class="ds-quick-more">
        <div class="ds-quick-more-top">
          <label class="ds-quick-field">
            截止日期
            <input v-model="quick.due" type="date" class="ds-input" />
          </label>
          <span class="ds-quick-hint">回车即可提交，提交后输入框保持焦点，可连续添加</span>
        </div>
        <textarea
          v-model="quick.note"
          class="ds-textarea"
          rows="2"
          placeholder="备注（可选）"
          maxlength="20000"
        />
      </div>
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
            {{ filter === 'trash' ? '可恢复或彻底删除' : '点击左侧方框勾选完成，行内可编辑；成熟后点「转任务」' }}
          </div>
        </div>
        <span class="ds-section-label">{{ rows.length }} 项</span>
      </div>

      <div v-if="store.loading.value && !rows.length" class="ds-empty">正在读取待办…</div>
      <div v-else-if="!rows.length" class="ds-empty">
        {{ filter === 'trash' ? '回收站是空的。' : '这里还没有待办，在上方输入框敲一行回车即可添加。' }}
      </div>

      <template v-else>
        <template v-for="t in rows" :key="t.id">
          <!-- 行内编辑 -->
          <div v-if="editingId === t.id" class="ds-card !mb-3 !shadow-none" :style="{ background: 'var(--ds-bg-soft)' }">
            <div class="ds-form-row">
              <input v-model="edit.title" class="ds-input" maxlength="200" @keydown.enter="submitEdit(t.id)" />
              <AppSelect v-model="edit.priority" :options="TODO_PRIORITY_SHORT_OPTIONS" size="sm" class="!w-32" />
              <input v-model="edit.due" type="date" class="ds-input !w-40" />
              <AppSelect v-model="edit.projectId" :options="todoProjectOptionsShort" size="sm" class="!w-44" />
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
              <div v-if="t.note" class="ds-task-note" :title="t.note">{{ t.note }}</div>
              <div class="ds-task-sub">
                <span class="ds-prio" :class="t.priority">{{ PRIO_SHORT[t.priority] }}</span>
                <span class="ds-created" :title="`创建于 ${fullDate(t.createdAt)}`">
                  <UIcon name="i-heroicons-calendar-days" :size="12" /> 创建 {{ createdLabel(t) }}
                </span>
                <span class="ds-due" :class="{ overdue: isOverdue(t) }">
                  <UIcon name="i-heroicons-clock" :size="12" /> {{ dueLabel(t) }}<template v-if="isOverdue(t)"> · 逾期</template>
                </span>
                <span v-if="t.projectName" class="ds-project" :title="`关联项目：${t.projectName}`">
                  <UIcon name="i-heroicons-folder" :size="12" /> {{ t.projectName }}
                </span>
                <span v-else class="ds-project none">独立待办</span>
              </div>
            </div>

            <div class="ds-task-actions always">
              <template v-if="filter !== 'trash'">
                <button
                  v-if="t.status !== 'done'"
                  class="ds-text-action convert"
                  title="成熟后转为项目任务"
                  @click="openConvert(t)"
                >
                  <UIcon name="i-heroicons-arrow-right-circle" :size="14" /> 转任务
                </button>
                <button class="ds-text-action" title="编辑" @click="startEdit(t)">
                  <UIcon name="i-heroicons-pencil-square" :size="14" /> 编辑
                </button>
                <button class="ds-text-action danger" title="移入回收站" @click="remove(t)">
                  <UIcon name="i-heroicons-trash" :size="14" /> 删除
                </button>
              </template>
              <template v-else>
                <button class="ds-text-action" title="恢复" @click="restore(t)">
                  <UIcon name="i-heroicons-arrow-uturn-left" :size="14" /> 恢复
                </button>
                <button class="ds-text-action danger" title="彻底删除" @click="purge(t)">
                  <UIcon name="i-heroicons-x-circle" :size="14" /> 删除
                </button>
              </template>
            </div>
          </div>
        </template>
      </template>
    </div>

    <!-- 转任务：选目标项目，确认后真实建任务 + 归档原待办 -->
    <ProjectModal
      :open="convertOpen"
      title="转为任务"
      subtitle="把这条待办转成可跟踪的项目任务；成功后原待办移入回收站，可随时恢复。"
      @close="convertOpen = false"
    >
      <div class="ds-field">
        <label>任务名称 *</label>
        <input v-model="convertForm.title" class="ds-input" maxlength="200" placeholder="任务名称" />
      </div>
      <div class="ds-field">
        <label>任务描述</label>
        <textarea
          v-model="convertForm.description"
          class="ds-textarea"
          rows="3"
          placeholder="由待办备注带入，可继续补充"
          maxlength="20000"
        />
      </div>
      <div class="ds-field">
        <label>目标项目</label>
        <AppSelect v-model="convertForm.projectId" :options="projectOptions" />
      </div>
      <div v-if="convertTarget" class="ds-convert-meta">
        {{ TODO_PRIORITY_LABELS[convertTarget.priority] }}、截止日期 {{ dueLabel(convertTarget) }} 会一并带入任务；
        原待办关联的项目默认作为目标项目，可在此改选或设为未绑定项目。
      </div>
      <template #footer>
        <button class="ds-btn" @click="convertOpen = false">取消</button>
        <button class="ds-btn primary" :disabled="converting || !convertForm.title.trim()" @click="submitConvert">
          确认转为任务
        </button>
      </template>
    </ProjectModal>
  </div>
</template>
