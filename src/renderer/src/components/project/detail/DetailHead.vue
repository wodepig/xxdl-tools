<script setup lang="ts">
/**
 * 项目详情头部：图标 / 名称 / 状态 / 分类 / 描述 / 可编辑标签 / 元信息。
 * 右侧操作：编辑 + ⋯（刷新数据 / 归档）；状态徽章可直接点选切换。
 */
import { computed, reactive, ref, onMounted, onBeforeUnmount } from 'vue'
import { useProjectStore } from '../../../stores/projectStore'
import { useSettingsStore } from '../../../stores/settingsStore'
import { useToast } from '../../../composables/useToast'
import { ipcClient } from '../../../ipc/client'
import { KIND_OPTIONS, STATUS_OPTIONS, tsToDateInput, dateInputToTs } from '../form-utils'
import { PROJECT_STATUS_LABELS } from '../../../../../shared/types/project'
import type {
  Project,
  ProjectStatus,
  ProjectKind,
  ProjectDraft
} from '../../../../../shared/types/project'
import ProjectModal from '../ProjectModal.vue'
import ProjectColorPicker from '../ProjectColorPicker.vue'
import IconPickerField from '../../common/IconPickerField.vue'
import { projectIconName, projectIconStyle } from '../../../utils/projectVisuals'

const props = defineProps<{
  project: Project | null
}>()
const emit = defineEmits<{ updated: []; archived: [] }>()

/** 状态点选菜单（点头部状态徽章直接改状态，不用进编辑弹层） */
const statusOpen = ref(false)
/** 右上「⋯」菜单：刷新数据 / 归档 */
const moreOpen = ref(false)
const statusSaving = ref(false)

async function changeStatus(next: ProjectStatus): Promise<void> {
  const p = props.project
  statusOpen.value = false
  if (!p || p.status === next || statusSaving.value) return
  statusSaving.value = true
  try {
    const res = await store.updateProject(p.id, { status: next })
    notify(
      res.ok ? `状态已改为「${PROJECT_STATUS_LABELS[next]}」` : (res.error ?? '状态更新失败'),
      res.ok ? 'success' : 'error'
    )
    if (res.ok) emit('updated')
  } finally {
    statusSaving.value = false
  }
}
const store = useProjectStore()
const settingsStore = useSettingsStore()
async function toggleProjectPin(): Promise<void> {
  const p = props.project
  if (!p) return
  const willPin = !settingsStore.isProjectPinned(p.id)
  await settingsStore.toggleProjectPinned(p.id)
  notify(willPin ? '已固定到左侧项目栏' : '已取消固定项目', willPin ? 'success' : 'info')
}

/** 点击菜单以外的地方关闭状态 / 更多菜单 */
function onDocClick(e: MouseEvent): void {
  const t = e.target as HTMLElement | null
  if (t?.closest('.pd-menu-wrap')) return
  statusOpen.value = false
  moreOpen.value = false
}
onMounted(() => document.addEventListener('click', onDocClick))
onBeforeUnmount(() => document.removeEventListener('click', onDocClick))
const { notify } = useToast()

const STATUS_CLASS: Record<ProjectStatus, string> = {
  planning: 's-plan',
  active: 's-doing',
  completed: 's-done',
  paused: 's-hold'
}
const initials = computed(() => (props.project?.name ?? '').trim().slice(0, 2).toUpperCase())
const statusClass = computed(() => STATUS_CLASS[props.project?.status ?? 'planning'])
const statusLabel = computed(() => PROJECT_STATUS_LABELS[props.project?.status ?? 'planning'])
// ——— 编辑项目 ———

interface EditForm {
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

const editOpen = ref(false)
const editSaving = ref(false)
const picking = ref(false)
const editForm = reactive<EditForm>({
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
    icon: p.icon ?? null,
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
      icon: editForm.icon?.trim() || null,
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
function refreshProject(): void {
  moreOpen.value = false
  void store.refresh()
}
function archiveFromMenu(): void {
  moreOpen.value = false
  void toggleArchive()
}
</script>

<template>
  <div v-if="project" class="pd-head">
    <div
      class="pd-icon"
      :class="{ 'has-icon': !!projectIconName(project.icon) }"
      :style="projectIconName(project.icon) ? projectIconStyle(project.color) : undefined"
    >
      <UIcon
        v-if="projectIconName(project.icon)"
        :name="projectIconName(project.icon)"
        :size="28"
      />
      <template v-else>{{ initials }}</template>
    </div>
    <div class="pd-head-main">
      <div class="pd-title-row">
        <div class="pd-title">{{ project.name }}</div>
        <div class="pd-menu-wrap">
          <button
            class="pd-badge pd-badge-btn"
            :class="statusClass"
            title="点击切换项目状态"
            :disabled="statusSaving"
            @click="statusOpen = !statusOpen"
          >
            {{ statusLabel }}
            <UIcon name="i-heroicons-chevron-down" :size="10" />
          </button>
          <div v-if="statusOpen" class="pd-menu">
            <button
              v-for="o in STATUS_OPTIONS"
              :key="o.value"
              class="pd-menu-item"
              :class="{ active: project.status === o.value }"
              @click="changeStatus(o.value)"
            >
              {{ o.label }}
            </button>
          </div>
        </div>

        <span v-if="project.kind === 'local'" class="pd-badge s-maintain">本地路径</span>
      </div>
      <div v-if="project.description" class="pd-desc">{{ project.description }}</div>
    </div>
    <div class="pd-head-actions">
      <button
        class="pd-btn sm"
        :class="{ primary: settingsStore.isProjectPinned(project.id) }"
        :title="settingsStore.isProjectPinned(project.id) ? '取消固定项目' : '固定到侧栏'"
        :aria-pressed="settingsStore.isProjectPinned(project.id)"
        @click="toggleProjectPin"
      >
        <UIcon
          :name="
            settingsStore.isProjectPinned(project.id)
              ? 'i-heroicons-bookmark-solid'
              : 'i-heroicons-bookmark'
          "
          :size="14"
        />
        {{ settingsStore.isProjectPinned(project.id) ? '已固定' : '固定' }}
      </button>
      <button class="pd-btn sm" @click="openEdit">
        <UIcon name="i-heroicons-pencil-square" :size="14" />编辑
      </button>
      <div class="pd-menu-wrap">
        <button class="pd-icon-btn" title="更多操作" @click="moreOpen = !moreOpen">
          <UIcon name="i-heroicons-ellipsis-horizontal" :size="16" />
        </button>
        <div v-if="moreOpen" class="pd-menu pd-menu-right">
          <button class="pd-menu-item" @click="refreshProject">
            <UIcon name="i-heroicons-arrow-path" :size="13" />刷新数据
          </button>
          <button
            class="pd-menu-item"
            :disabled="archiving"
            @click="archiveFromMenu"
          >
            <UIcon
              :name="
                project.isArchived ? 'i-heroicons-arrow-uturn-left' : 'i-heroicons-archive-box'
              "
              :size="13"
            />
            {{ project.isArchived ? '恢复到日常' : '归档项目' }}
          </button>
        </div>
      </div>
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
            <AppSelect v-model="editForm.kind" :options="KIND_OPTIONS" />
          </div>
          <div class="pd-field">
            <label>状态</label>
            <AppSelect v-model="editForm.status" :options="STATUS_OPTIONS" />
          </div>
        </div>

        <div class="pd-field">
          <label>项目图标</label>
          <IconPickerField
            v-model="editForm.icon"
            :color="editForm.color"
            :fallback-text="editForm.name"
            heading="选择项目图标"
            empty-text="未选择图标，使用项目名称首字"
          />
        </div>

        <div v-if="editForm.kind === 'local'" class="pd-field">
          <label>本地路径 *</label>
          <div style="display: flex; gap: 8px">
            <input
              v-model="editForm.rootPath"
              class="pd-input"
              maxlength="4000"
              placeholder="选择或填写项目目录"
            />
            <button class="pd-btn sm" :disabled="picking" @click="pickDir">选择目录</button>
          </div>
        </div>

        <div class="pd-form-row">
          <div class="pd-field">
            <label>项目类别</label>
            <input
              v-model="editForm.category"
              class="pd-input"
              maxlength="60"
              placeholder="如：软件开发"
            />
          </div>
          <div class="pd-field">
            <label>标识色</label>
            <ProjectColorPicker v-model="editForm.color" />
          </div>
        </div>

        <div class="pd-field">
          <label>项目描述</label>
          <textarea
            v-model="editForm.description"
            class="pd-textarea"
            rows="2"
            placeholder="项目背景与目标"
          />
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
        <button class="pd-btn primary" :disabled="!canSubmit || editSaving" @click="submitEdit">
          保存修改
        </button>
      </template>
    </ProjectModal>
  </div>
</template>
