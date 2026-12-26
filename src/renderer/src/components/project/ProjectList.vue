<script setup lang="ts">
/** 项目列表 + 新建 / 编辑项目弹层（两种 kind，local 走目录选择） */
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useProjectStore } from '../../stores/projectStore'
import { useToast } from '../../composables/useToast'
import { ipcClient } from '../../ipc/client'
import {
  formatDateTime,
  KIND_OPTIONS,
  STATUS_OPTIONS,
  tsToDateInput,
  dateInputToTs
} from './form-utils'
import ProjectModal from './ProjectModal.vue'
import ProjectConfirmDialog from './ProjectConfirmDialog.vue'
import ProjectColorPicker from './ProjectColorPicker.vue'
import IconPickerField from '../common/IconPickerField.vue'
import { projectIconName, projectIconStyle } from '../../utils/projectVisuals'
import {
  PROJECT_STATUSES,
  PROJECT_STATUS_LABELS,
  PROJECT_KIND_LABELS
} from '../../../../shared/types/project'
import type {
  Project,
  ProjectKind,
  ProjectStatus,
  ProjectDraft
} from '../../../../shared/types/project'

const emit = defineEmits<{ open: [id: string] }>()
const store = useProjectStore()
const { notify } = useToast()

const editing = ref<Project | null>(null)
const open = ref(false)
const saving = ref(false)
const picking = ref(false)

interface FormState {
  name: string
  kind: ProjectKind
  rootPath: string
  category: string
  color: string
  icon: string | null
  status: ProjectStatus
  description: string
  startAt: string
  endAt: string
  actualStartAt: string
  actualEndAt: string
  sortOrder: number
}

function blank(): FormState {
  return {
    name: '',
    kind: 'default',
    rootPath: '',
    category: '',
    color: '',
    icon: null,
    status: 'planning',
    description: '',
    startAt: '',
    endAt: '',
    actualStartAt: '',
    actualEndAt: '',
    sortOrder: 0
  }
}

const form = reactive<FormState>(blank())

const summaries = ref<
  Record<
    string,
    { taskCount: number; promptCount: number; moduleCount: number; completedCount: number }
  >
>({})

function completionOf(p: Project): number {
  const s = summaries.value[p.id]
  if (!s || s.taskCount <= 0) return 0
  return Math.round((s.completedCount / s.taskCount) * 100)
}

// ——— 列表检索 / 筛选 / 排序（本地，状态持久化） ———

const FILTER_KEY = 'xxdl-tools:project-list-filters'
const keyword = ref('')
const statusFilter = ref<'all' | ProjectStatus>('all')
const categoryFilter = ref('')
const sortBy = ref<'updated' | 'name' | 'progress' | 'created'>('updated')

const statusOptions: { value: 'all' | ProjectStatus; label: string }[] = [
  { value: 'all', label: '全部状态' },
  ...PROJECT_STATUSES.map((s) => ({ value: s, label: PROJECT_STATUS_LABELS[s] }))
]
const sortOptions: { value: typeof sortBy.value; label: string }[] = [
  { value: 'updated', label: '最近更新' },
  { value: 'created', label: '创建时间' },
  { value: 'name', label: '名称' },
  { value: 'progress', label: '完成度' }
]
const categoryOptions = computed(() => {
  const seen = new Set<string>()
  for (const p of store.projects.value) {
    const c = p.category.trim()
    if (c) seen.add(c)
  }
  return [
    { value: '', label: '全部类别' },
    ...[...seen].sort().map((c) => ({ value: c, label: c }))
  ]
})

const list = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  const arr = store.projects.value.filter((p) => {
    if (statusFilter.value !== 'all' && p.status !== statusFilter.value) return false
    if (categoryFilter.value && p.category !== categoryFilter.value) return false
    if (!kw) return true
    const hay = `${p.name} ${p.description} ${p.category} ${p.tags.join(' ')}`.toLowerCase()
    return hay.includes(kw)
  })
  const dir = sortBy.value
  return arr.slice().sort((a, b) => {
    if (dir === 'name') return a.name.localeCompare(b.name, 'zh-CN')
    if (dir === 'created') return b.createdAt - a.createdAt
    if (dir === 'progress') return completionOf(b) - completionOf(a)
    return b.updatedAt - a.updatedAt
  })
})

const filtering = computed(
  () => !!keyword.value.trim() || statusFilter.value !== 'all' || !!categoryFilter.value
)

function clearFilters(): void {
  keyword.value = ''
  statusFilter.value = 'all'
  categoryFilter.value = ''
}

function onCategoryChange(v: string | number): void {
  categoryFilter.value = String(v)
}
function onSortChange(v: string | number): void {
  const next = String(v)
  if (next === 'updated' || next === 'created' || next === 'name' || next === 'progress') {
    sortBy.value = next
  }
}

function loadFilters(): void {
  try {
    const raw = window.localStorage.getItem(FILTER_KEY)
    if (!raw) return
    const saved = JSON.parse(raw) as Partial<{
      keyword: string
      status: 'all' | ProjectStatus
      category: string
      sort: typeof sortBy.value
    }>
    if (typeof saved.keyword === 'string') keyword.value = saved.keyword
    if (saved.status === 'all' || PROJECT_STATUSES.includes(saved.status as ProjectStatus)) {
      statusFilter.value = saved.status as 'all' | ProjectStatus
    }
    if (typeof saved.category === 'string') categoryFilter.value = saved.category
    if (saved.sort && ['updated', 'created', 'name', 'progress'].includes(saved.sort)) {
      sortBy.value = saved.sort
    }
  } catch {
    // 忽略损坏的本地偏好
  }
}

function saveFilters(): void {
  try {
    window.localStorage.setItem(
      FILTER_KEY,
      JSON.stringify({
        keyword: keyword.value,
        status: statusFilter.value,
        category: categoryFilter.value,
        sort: sortBy.value
      })
    )
  } catch {
    // 忽略
  }
}

watch([keyword, statusFilter, categoryFilter, sortBy], saveFilters)
/** 切到归档 / 回收站时清空筛选，避免“看不到内容”的误解 */
watch(
  () => store.view.value,
  () => {
    clearFilters()
  }
)
onMounted(loadFilters)

/** DevDesk 状态 pill 类名（与首页看板同一套映射） */
const STATUS_CLASS: Record<ProjectStatus, string> = {
  planning: 'plan',
  active: 'doing',
  completed: 'done',
  paused: 'hold'
}
function initials(name: string): string {
  return name.trim().slice(0, 2).toUpperCase()
}

function startCreate(): void {
  editing.value = null
  Object.assign(form, blank())
  open.value = true
}

function startEdit(p: Project): void {
  editing.value = p
  Object.assign(form, {
    name: p.name,
    kind: p.kind,
    rootPath: p.rootPath ?? '',
    category: p.category,
    color: p.color ?? '',
    icon: p.icon ?? null,
    status: p.status,
    description: p.description,
    startAt: tsToDateInput(p.startAt),
    endAt: tsToDateInput(p.endAt),
    actualStartAt: tsToDateInput(p.actualStartAt),
    actualEndAt: tsToDateInput(p.actualEndAt),
    sortOrder: p.sortOrder
  })
  open.value = true
}

async function pickDir(): Promise<void> {
  if (picking.value) return
  picking.value = true
  try {
    const res = await ipcClient.project.pickProjectDir(form.rootPath || undefined)
    if (!res.canceled && res.path) form.rootPath = res.path
  } finally {
    picking.value = false
  }
}

function toDraft(): ProjectDraft {
  return {
    name: form.name.trim(),
    kind: form.kind,
    rootPath: form.kind === 'local' ? form.rootPath.trim() : null,
    category: form.category.trim(),
    // 项目标签由详情页头部标签区维护，列表弹层编辑时保留原值
    tags: editing.value?.tags ?? [],
    color: form.color.trim() || null,
    icon: form.icon?.trim() || null,
    status: form.status,
    description: form.description,
    startAt: dateInputToTs(form.startAt),
    endAt: dateInputToTs(form.endAt),
    actualStartAt: dateInputToTs(form.actualStartAt),
    actualEndAt: dateInputToTs(form.actualEndAt),
    sortOrder: Number(form.sortOrder) || 0
  }
}

const canSubmit = computed(
  () => !!form.name.trim() && (form.kind === 'default' || !!form.rootPath.trim())
)

async function submit(): Promise<void> {
  if (!canSubmit.value || saving.value) return
  saving.value = true
  try {
    const draft = toDraft()
    const res = editing.value
      ? await store.updateProject(editing.value.id, draft)
      : await store.createProject(draft)
    if (res.ok) {
      notify(editing.value ? '项目已更新' : '项目已创建')
      open.value = false
    } else {
      notify(res.error ?? '保存失败', 'error')
    }
  } finally {
    saving.value = false
  }
}

async function loadSummaries(): Promise<void> {
  const entries = await Promise.all(
    list.value.map(async (p) => [p.id, await ipcClient.project.getProjectSummary(p.id)] as const)
  )
  summaries.value = Object.fromEntries(entries)
}

const pendingRemove = ref<Project | null>(null)
const removing = ref(false)

function askRemove(p: Project): void {
  pendingRemove.value = p
}

async function confirmRemove(): Promise<void> {
  const p = pendingRemove.value
  if (!p || removing.value) return
  removing.value = true
  try {
    const res = await store.setProjectFlags(p.id, { deleted: true })
    notify(res.ok ? '项目已移入回收站' : (res.error ?? '操作失败'), res.ok ? 'success' : 'error')
    if (res.ok) {
      pendingRemove.value = null
    }
  } finally {
    removing.value = false
  }
}

async function archive(p: Project): Promise<void> {
  const res = await store.setProjectFlags(p.id, { archived: true })
  notify(res.ok ? '项目已归档' : (res.error ?? '操作失败'), res.ok ? 'success' : 'error')
}

async function restoreArchived(p: Project): Promise<void> {
  const res = await store.setProjectFlags(p.id, { archived: false })
  notify(res.ok ? '项目已恢复到日常' : (res.error ?? '操作失败'), res.ok ? 'success' : 'error')
}

// 汇总跟随 store 数据刷新（含详情页增删改后返回），避免首屏早于 refresh 拿到空列表
watch(
  () => store.dataVersion.value,
  () => {
    void loadSummaries()
  },
  { immediate: true }
)
</script>

<template>
  <div class="space-y-5">
    <div class="ds-inline-actions">
      <span class="text-[13px] ds-muted"
        >共 {{ store.projects.value.length }} 个项目 · 点击卡片进入项目详情</span
      >
      <button class="ds-btn primary ml-auto" @click="startCreate">
        <UIcon name="i-heroicons-plus" :size="15" /> 新建项目
      </button>
    </div>

    <!-- 检索 / 筛选 / 排序：本地过滤，偏好写 localStorage -->
    <div class="ds-inline-actions !mb-1">
      <input
        v-model="keyword"
        class="ds-input !w-64"
        placeholder="搜索名称 / 描述 / 类别 / 标签…"
        maxlength="80"
      />
      <div class="ds-chip-row !mb-0">
        <button
          v-for="o in statusOptions"
          :key="o.value"
          class="ds-chip !py-1.5 !text-[12px]"
          :class="{ active: statusFilter === o.value }"
          @click="statusFilter = o.value"
        >
          {{ o.label }}
        </button>
      </div>
      <AppSelect
        :model-value="categoryFilter"
        :options="categoryOptions"
        size="sm"
        class="!w-36"
        title="按类别筛选"
        @update:model-value="onCategoryChange"
      />
      <AppSelect
        :model-value="sortBy"
        :options="sortOptions"
        size="sm"
        class="!w-36"
        title="排序"
        @update:model-value="onSortChange"
      />
      <span class="text-[12px] ds-muted">{{ list.length }}/{{ store.projects.value.length }}</span>
      <button v-if="filtering" class="ds-btn ghost sm" @click="clearFilters">清空筛选</button>
    </div>

    <div v-if="!store.projects.value.length" class="ds-card ds-empty">
      <div class="!mb-3">暂无项目。默认项目无需选择本地路径。</div>
      <button class="ds-btn primary" @click="startCreate">
        <UIcon name="i-heroicons-plus" :size="15" /> 新建项目
      </button>
    </div>

    <div v-else-if="!list.length" class="ds-card ds-empty">
      <div class="!mb-3">没有符合条件的项目。</div>
      <button class="ds-btn" @click="clearFilters">清空筛选</button>
    </div>

    <div v-else class="ds-proj-grid">
      <div v-for="p in list" :key="p.id" class="ds-proj" @click="emit('open', p.id)">
        <div class="ds-proj-top">
          <div class="ds-proj-name min-w-0">
            <span
              v-if="projectIconName(p.icon)"
              class="ds-proj-icon"
              :style="projectIconStyle(p.color)"
              aria-hidden="true"
            >
              <UIcon :name="projectIconName(p.icon)" :size="16" />
            </span>
            <span
              v-else
              class="ds-dot"
              :style="{ backgroundColor: p.color || 'var(--ds-accent)' }"
            />
            <span class="truncate">{{ p.name }}</span>
          </div>
          <span class="ds-status shrink-0" :class="STATUS_CLASS[p.status]">{{
            PROJECT_STATUS_LABELS[p.status]
          }}</span>
        </div>

        <p class="ds-proj-desc">{{ p.description || '暂无描述' }}</p>

        <div class="ds-tag-row">
          <span class="ds-tag blue">{{ PROJECT_KIND_LABELS[p.kind] }}</span>
          <span v-if="p.category" class="ds-tag purple">{{ p.category }}</span>
          <span v-for="tag in p.tags" :key="tag" class="ds-tag">{{ tag }}</span>
          <span v-if="p.rootPath" class="ds-tag max-w-full truncate" :title="p.rootPath">{{
            p.rootPath
          }}</span>
        </div>

        <div class="ds-proj-foot">
          <div class="ds-progress">
            <div class="ds-progress-bar"><i :style="{ width: completionOf(p) + '%' }" /></div>
            <div class="ds-progress-meta">
              <span
                >任务 {{ summaries[p.id]?.taskCount ?? 0 }} · 提示词
                {{ summaries[p.id]?.promptCount ?? 0 }}</span
              >
              <span>{{ completionOf(p) }}%</span>
            </div>
          </div>
          <div class="ds-mini-avatars">
            <span class="m">{{ initials(p.name) }}</span>
          </div>
        </div>

        <div
          class="ds-inline-actions border-t pt-3"
          :style="{ borderColor: 'var(--ds-line-soft)' }"
          @click.stop
        >
          <button class="ds-btn sm" @click="startEdit(p)">编辑</button>
          <button v-if="store.view.value === 'active'" class="ds-btn ghost sm" @click="archive(p)">
            归档
          </button>
          <button
            v-if="store.view.value === 'archived'"
            class="ds-btn ghost sm"
            @click="restoreArchived(p)"
          >
            恢复
          </button>
          <button
            class="ds-btn ghost sm"
            :style="{ color: 'var(--ds-rose)' }"
            @click="askRemove(p)"
          >
            删除
          </button>
          <span class="ml-auto text-[11px] ds-muted">{{ formatDateTime(p.updatedAt) }}</span>
        </div>
      </div>
    </div>

    <ProjectModal
      :open="open"
      :title="editing ? '编辑项目' : '新建项目'"
      subtitle="默认项目不需要本地路径；本地路径项目可为后续资料引用提供目录基准。"
      @close="open = false"
    >
      <div class="space-y-4">
        <div>
          <label class="ds-label">项目名称 *</label>
          <input
            v-model="form.name"
            class="ds-input"
            placeholder="例如：学生管理系统"
            maxlength="200"
          />
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="ds-label">项目类型</label>
            <AppSelect v-model="form.kind" :options="KIND_OPTIONS" />
          </div>
          <div>
            <label class="ds-label">状态</label>
            <AppSelect v-model="form.status" :options="STATUS_OPTIONS" />
          </div>
        </div>

        <div>
          <label class="ds-label">项目图标</label>
          <IconPickerField
            v-model="form.icon"
            :color="form.color"
            :fallback-text="form.name"
            heading="选择项目图标"
            empty-text="未选择图标，使用项目名称首字"
          />
        </div>

        <div v-if="form.kind === 'local'">
          <label class="ds-label">本地路径 *</label>
          <div class="flex gap-2">
            <input
              v-model="form.rootPath"
              class="ds-input"
              placeholder="选择或填写项目目录"
              maxlength="4000"
            />
            <button class="ds-btn" :disabled="picking" @click="pickDir">选择目录</button>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="ds-label">项目类别</label>
            <input
              v-model="form.category"
              class="ds-input"
              placeholder="如：软件开发"
              maxlength="60"
            />
          </div>
          <div>
            <label class="ds-label">标识色</label>
            <ProjectColorPicker v-model="form.color" />
          </div>
        </div>

        <div>
          <label class="ds-label">项目描述</label>
          <textarea
            v-model="form.description"
            class="ds-textarea"
            rows="2"
            placeholder="项目背景与目标"
          />
        </div>

        <details class="pf-fold">
          <summary>时间与排序（可选）</summary>
          <div class="pf-fold-body space-y-3">
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="ds-label">计划开始</label>
                <input v-model="form.startAt" type="date" class="ds-input" />
              </div>
              <div>
                <label class="ds-label">计划结束</label>
                <input v-model="form.endAt" type="date" class="ds-input" />
              </div>
              <div>
                <label class="ds-label">实际开始</label>
                <input v-model="form.actualStartAt" type="date" class="ds-input" />
              </div>
              <div>
                <label class="ds-label">实际完成</label>
                <input v-model="form.actualEndAt" type="date" class="ds-input" />
              </div>
            </div>
            <div>
              <label class="ds-label">排序值（越小越靠前）</label>
              <input v-model.number="form.sortOrder" type="number" min="0" class="ds-input" />
            </div>
          </div>
        </details>
      </div>

      <template #footer>
        <button class="ds-btn" @click="open = false">取消</button>
        <button class="ds-btn primary" :disabled="!canSubmit || saving" @click="submit">
          {{ editing ? '保存修改' : '创建项目' }}
        </button>
      </template>
    </ProjectModal>

    <ProjectConfirmDialog
      :open="!!pendingRemove"
      title="删除项目"
      :message="`确定删除「${pendingRemove?.name ?? ''}」吗？项目及其下级数据会移入回收站，可在回收站恢复。`"
      confirm-text="移入回收站"
      :loading="removing"
      @close="pendingRemove = null"
      @confirm="confirmRemove"
    />
  </div>
</template>
