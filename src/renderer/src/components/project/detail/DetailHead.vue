<script setup lang="ts">
/**
 * 项目详情头部：图标 / 名称 / 状态 / 分类 / 描述 / 可编辑标签 / 元信息。
 * 右侧操作：刷新 + 编辑（复用 ProjectModal）+ 归档 / 恢复（归档后由父级返回列表）。
 */
import { computed, reactive, ref } from 'vue'
import { useProjectStore } from '../../../stores/projectStore'
import { useToast } from '../../../composables/useToast'
import { ipcClient } from '../../../ipc/client'
import {
  formatDate,
  KIND_OPTIONS,
  STATUS_OPTIONS,
  tsToDateInput,
  dateInputToTs
} from '../form-utils'
import { PROJECT_STATUS_LABELS } from '../../../../../shared/types/project'
import type {
  Project,
  ProjectStatus,
  ProjectKind,
  ProjectDraft
} from '../../../../../shared/types/project'
import ProjectModal from '../ProjectModal.vue'

const props = defineProps<{
  project: Project | null
  taskCount: number
  workItemCount: number
  leadCount: number
  tagOptions: string[]
}>()
const emit = defineEmits<{ updated: []; archived: [] }>()
const store = useProjectStore()
const { notify } = useToast()

const addingTag = ref(false)
const tagDraft = ref('')
const saving = ref(false)

const STATUS_CLASS: Record<ProjectStatus, string> = {
  planning: 's-plan',
  active: 's-doing',
  completed: 's-done',
  paused: 's-hold'
}
const initials = computed(() => (props.project?.name ?? '').trim().slice(0, 2).toUpperCase())
const statusClass = computed(() => STATUS_CLASS[props.project?.status ?? 'planning'])
const statusLabel = computed(() => PROJECT_STATUS_LABELS[props.project?.status ?? 'planning'])
const tags = computed(() => props.project?.tags ?? [])

async function saveTags(next: string[]): Promise<void> {
  if (!props.project || saving.value) return
  saving.value = true
  try {
    const res = await ipcClient.project.updateProject(props.project.id, { tags: next.slice(0, 30) })
    if (res.ok) {
      await store.refresh()
      emit('updated')
    } else {
      notify(res.error ?? '标签保存失败', 'error')
    }
  } finally {
    saving.value = false
  }
}

function openTagInput(): void {
  tagDraft.value = ''
  addingTag.value = true
}

async function commitTag(): Promise<void> {
  const v = tagDraft.value.trim()
  if (!v) {
    addingTag.value = false
    return
  }
  if (tags.value.includes(v)) {
    notify('该标签已存在', 'error')
    return
  }
  addingTag.value = false
  await saveTags([...tags.value, v])
}

async function removeTag(tag: string): Promise<void> {
  await saveTags(tags.value.filter((t) => t !== tag))
}

// ——— 编辑项目 ———

interface EditForm {
  name: string
  kind: ProjectKind
  rootPath: string
  category: string
  color: string
  status: ProjectStatus
  description: string
  startAt: string
  endAt: string
  actualStartAt: string
  actualEndAt: string
  sortOrder: number
}

const editOpen = ref(false)
const editSaving = ref(false)
const picking = ref(false)
const editForm = reactive<EditForm>({
  name: '',
  kind: 'default',
  rootPath: '',
  category: '',
  color: '',
  status: 'planning',
  description: '',
  startAt: '',
  endAt: '',
  actualStartAt: '',
  actualEndAt: '',
  sortOrder: 0
})

const canSubmit = computed(
  () => !!editForm.name.trim() && (editForm.kind === 'default' || !!editForm.rootPath.trim())
)

function openEdit(): void {
  const p = props.project
  if (!p) return
  Object.assign(editForm, {
    name: p.name,
    kind: p.kind,
    rootPath: p.rootPath ?? '',
    category: p.category,
    color: p.color ?? '',
    status: p.status,
    description: p.description,
    startAt: tsToDateInput(p.startAt),
    endAt: tsToDateInput(p.endAt),
    actualStartAt: tsToDateInput(p.actualStartAt),
    actualEndAt: tsToDateInput(p.actualEndAt),
    sortOrder: p.sortOrder
  })
  editOpen.value = true
}

async function pickDir(): Promise<void> {
  if (picking.value) return
  picking.value = true
  try {
    const res = await ipcClient.project.pickProjectDir(editForm.rootPath || undefined)
    if (!res.canceled && res.path) editForm.rootPath = res.path
  } finally {
    picking.value = false
  }
}

async function submitEdit(): Promise<void> {
  const p = props.project
  if (!p || !canSubmit.value || editSaving.value) return
  editSaving.value = true
  try {
    const draft: ProjectDraft = {
      name: editForm.name.trim(),
      kind: editForm.kind,
      rootPath: editForm.kind === 'local' ? editForm.rootPath.trim() : null,
      category: editForm.category.trim(),
      // 标签由头部标签区单独维护，编辑弹层保留原值
      tags: p.tags,
      color: editForm.color.trim() || null,
      status: editForm.status,
      description: editForm.description,
      startAt: dateInputToTs(editForm.startAt),
      endAt: dateInputToTs(editForm.endAt),
      actualStartAt: dateInputToTs(editForm.actualStartAt),
      actualEndAt: dateInputToTs(editForm.actualEndAt),
      sortOrder: Number(editForm.sortOrder) || 0
    }
    const res = await store.updateProject(p.id, draft)
    if (res.ok) {
      notify('项目已更新')
      editOpen.value = false
      emit('updated')
    } else {
      notify(res.error ?? '保存失败', 'error')
    }
  } finally {
    editSaving.value = false
  }
}

// ——— 归档 / 恢复 ———

const archiving = ref(false)
async function toggleArchive(): Promise<void> {
  const p = props.project
  if (!p || archiving.value) return
  const wasArchived = p.isArchived
  archiving.value = true
  try {
    const res = await store.setProjectFlags(p.id, { archived: !wasArchived })
    if (res.ok) {
      notify(wasArchived ? '项目已恢复到日常' : '项目已归档')
      // 归档 / 恢复后项目会从当前视图消失，交由父级返回列表
      emit('archived')
    } else {
      notify(res.error ?? '操作失败', 'error')
    }
  } finally {
    archiving.value = false
  }
}
</script>

<template>
  <div v-if="project" class="pd-head">
    <div class="pd-icon">{{ initials }}</div>
    <div class="pd-head-main">
      <div class="pd-title-row">
        <div class="pd-title">{{ project.name }}</div>
        <span class="pd-badge" :class="statusClass">{{ statusLabel }}</span>
        <span v-if="project.category" class="pd-badge s-plan">{{ project.category }}</span>
        <span v-if="project.kind === 'local'" class="pd-badge s-maintain">本地路径</span>
      </div>
      <div class="pd-desc">{{ project.description || '暂无项目描述' }}</div>

      <!-- 项目标签：从 project_tag 字典取候选，可直接输入自定义 -->
      <div class="pd-head-tags">
        <span
          v-for="t in tags"
          :key="t"
          class="pd-tag"
          :title="'点击移除标签 ' + t"
          style="cursor: pointer"
          @click="removeTag(t)"
        >
          {{ t }} ×
        </span>
        <input
          v-if="addingTag"
          v-model="tagDraft"
          class="pd-tag-input"
          :list="'pd-tag-options'"
          placeholder="输入标签"
          autofocus
          @keydown.enter.prevent="commitTag"
          @keydown.esc="addingTag = false"
          @blur="commitTag"
        />
        <datalist id="pd-tag-options">
          <option v-for="o in tagOptions" :key="o" :value="o" />
        </datalist>
        <button v-if="!addingTag" class="pd-tag pd-tag-add" @click="openTagInput">+ 标签</button>
      </div>

      <div class="pd-meta">
        <span><UIcon name="i-heroicons-calendar" :size="14" />创建 {{ formatDate(project.createdAt) }}</span>
        <span><UIcon name="i-heroicons-flag" :size="14" />计划 {{ formatDate(project.startAt) }} ~ {{ formatDate(project.endAt) }}</span>
        <span><UIcon name="i-heroicons-rectangle-stack" :size="14" />{{ taskCount }} 个任务</span>
        <span><UIcon name="i-heroicons-squares-2x2" :size="14" />{{ workItemCount }} 个工作项</span>
        <span><UIcon name="i-heroicons-light-bulb" :size="14" />{{ leadCount }} 条线索</span>
        <span v-if="project.rootPath" :title="project.rootPath">
          <UIcon name="i-heroicons-folder" :size="14" />{{ project.rootPath }}
        </span>
      </div>
    </div>
    <div class="pd-head-actions">
      <button class="pd-btn sm" @click="store.refresh()">
        <UIcon name="i-heroicons-arrow-path" :size="14" />刷新
      </button>
      <button class="pd-btn sm" @click="openEdit">
        <UIcon name="i-heroicons-pencil-square" :size="14" />编辑
      </button>
      <button class="pd-btn sm" :disabled="archiving" @click="toggleArchive">
        <UIcon
          :name="project.isArchived ? 'i-heroicons-arrow-uturn-left' : 'i-heroicons-archive-box'"
          :size="14"
        />
        {{ project.isArchived ? '恢复' : '归档' }}
      </button>
    </div>

    <ProjectModal
      :open="editOpen"
      title="编辑项目"
      subtitle="默认项目不需要本地路径；本地路径项目可为资料引用提供目录基准。标签请在详情头部直接增删。"
      @close="editOpen = false"
    >
      <div class="space-y-4">
        <div class="pd-field">
          <label>项目名称 *</label>
          <input v-model="editForm.name" class="pd-input" maxlength="200" placeholder="项目名称" />
        </div>

        <div class="pd-form-row">
          <div class="pd-field">
            <label>项目类型</label>
            <select v-model="editForm.kind" class="pd-select">
              <option v-for="o in KIND_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
          </div>
          <div class="pd-field">
            <label>状态</label>
            <select v-model="editForm.status" class="pd-select">
              <option v-for="o in STATUS_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
          </div>
        </div>

        <div v-if="editForm.kind === 'local'" class="pd-field">
          <label>本地路径 *</label>
          <div style="display: flex; gap: 8px">
            <input v-model="editForm.rootPath" class="pd-input" maxlength="4000" placeholder="选择或填写项目目录" />
            <button class="pd-btn sm" :disabled="picking" @click="pickDir">选择目录</button>
          </div>
        </div>

        <div class="pd-form-row">
          <div class="pd-field">
            <label>项目类别</label>
            <input v-model="editForm.category" class="pd-input" maxlength="60" placeholder="如：软件开发" />
          </div>
          <div class="pd-field">
            <label>标识色</label>
            <input v-model="editForm.color" class="pd-input" maxlength="7" placeholder="#4f6ef7" />
          </div>
        </div>

        <div class="pd-field">
          <label>项目描述</label>
          <textarea v-model="editForm.description" class="pd-textarea" rows="2" placeholder="项目背景与目标" />
        </div>

        <div class="pd-form-row">
          <div class="pd-field">
            <label>计划开始</label>
            <input v-model="editForm.startAt" type="date" class="pd-input" />
          </div>
          <div class="pd-field">
            <label>计划结束</label>
            <input v-model="editForm.endAt" type="date" class="pd-input" />
          </div>
          <div class="pd-field">
            <label>实际开始</label>
            <input v-model="editForm.actualStartAt" type="date" class="pd-input" />
          </div>
          <div class="pd-field">
            <label>实际完成</label>
            <input v-model="editForm.actualEndAt" type="date" class="pd-input" />
          </div>
        </div>

        <div class="pd-field">
          <label>排序值（越小越靠前）</label>
          <input v-model.number="editForm.sortOrder" type="number" min="0" class="pd-input" />
        </div>
      </div>

      <template #footer>
        <button class="pd-btn" @click="editOpen = false">取消</button>
        <button class="pd-btn primary" :disabled="!canSubmit || editSaving" @click="submitEdit">保存修改</button>
      </template>
    </ProjectModal>
  </div>
</template>
