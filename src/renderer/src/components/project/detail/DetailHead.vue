<script setup lang="ts">
/** 项目详情头部：图标 / 名称 / 状态 / 分类 / 描述 / 可编辑标签 / 元信息 */
import { computed, ref } from 'vue'
import { useProjectStore } from '../../../stores/projectStore'
import { useToast } from '../../../composables/useToast'
import { ipcClient } from '../../../ipc/client'
import { formatDate } from '../form-utils'
import { PROJECT_STATUS_LABELS } from '../../../../../shared/types/project'
import type { Project, ProjectStatus } from '../../../../../shared/types/project'

const props = defineProps<{
  project: Project | null
  taskCount: number
  workItemCount: number
  leadCount: number
  tagOptions: string[]
}>()
const emit = defineEmits<{ updated: [] }>()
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
      <button class="pd-btn" @click="store.refresh()"><UIcon name="i-heroicons-arrow-path" :size="14" />刷新</button>
    </div>
  </div>
</template>
