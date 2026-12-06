<script setup lang="ts">
/**
 * 项目详情「线索」Tab：潜在需求 / 机会 / 灵感，可评估后真实转为任务。
 * 分类（来源）与标记（状态 / 优先级）来自 project_dict 字典，字典为空时用 TS 常量兜底。
 */
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useLeadStore } from '../../../stores/leadStore'
import { useToast } from '../../../composables/useToast'
import { formatDateTime } from '../form-utils'
import {
  LEAD_SOURCES,
  LEAD_SOURCE_LABELS,
  LEAD_STATUSES,
  LEAD_STATUS_LABELS,
  LEAD_PRIORITIES,
  LEAD_PRIORITY_LABELS
} from '../../../../../shared/types/lead'
import type {
  LeadSource,
  LeadStatus,
  LeadPriority,
  ProjectLead,
  ProjectDictItem
} from '../../../../../shared/types/lead'

const props = defineProps<{
  projectId: string | null
  dicts: ProjectDictItem[]
}>()
const emit = defineEmits<{ changed: []; 'task-created': [] }>()
const store = useLeadStore()
const { notify } = useToast()

const formOpen = ref(false)
const editing = ref<ProjectLead | null>(null)
const saving = ref(false)
const form = reactive({
  title: '',
  note: '',
  source: 'idea' as LeadSource,
  status: 'new' as LeadStatus,
  priority: 'mid' as LeadPriority
})

function options(type: string, fallback: readonly string[], labels: Record<string, string>) {
  const fromDict = props.dicts.filter((d) => d.type === type)
  if (fromDict.length) return fromDict.map((d) => ({ value: d.code, label: d.label }))
  return fallback.map((c) => ({ value: c, label: labels[c] ?? c }))
}
const sourceOptions = computed(() => options('lead_source', LEAD_SOURCES, LEAD_SOURCE_LABELS))
const statusOptions = computed(() => options('lead_status', LEAD_STATUSES, LEAD_STATUS_LABELS))
const priorityOptions = computed(() => options('lead_priority', LEAD_PRIORITIES, LEAD_PRIORITY_LABELS))

const statusFilters = computed(() => [
  { value: 'all' as const, label: '全部' },
  ...LEAD_STATUSES.map((s) => ({ value: s, label: LEAD_STATUS_LABELS[s] }))
])

function labelOf(list: { value: string; label: string }[], code: string): string {
  return list.find((o) => o.value === code)?.label ?? code
}

function resetForm(): void {
  form.title = ''
  form.note = ''
  form.source = 'idea'
  form.status = 'new'
  form.priority = 'mid'
}

function openCreate(): void {
  editing.value = null
  resetForm()
  formOpen.value = true
}

function openEdit(l: ProjectLead): void {
  editing.value = l
  form.title = l.title
  form.note = l.note
  form.source = l.source
  form.status = l.status
  form.priority = l.priority
  formOpen.value = true
}

function closeForm(): void {
  formOpen.value = false
  editing.value = null
}

async function submit(): Promise<void> {
  const title = form.title.trim()
  if (!title || saving.value) return
  saving.value = true
  try {
    const payload = {
      title,
      note: form.note,
      source: form.source,
      status: form.status,
      priority: form.priority
    }
    const res = editing.value
      ? await store.update(editing.value.id, payload)
      : await store.create({ projectId: props.projectId, ...payload, sortOrder: 0 })
    if (res.ok) {
      notify(editing.value ? '线索已更新' : '线索已记录')
      closeForm()
      emit('changed')
    } else {
      notify(res.error ?? '保存失败', 'error')
    }
  } finally {
    saving.value = false
  }
}

async function changeStatus(s: LeadStatus | 'all'): Promise<void> {
  await store.setStatus(s)
  emit('changed')
}

async function changeView(v: 'active' | 'trash'): Promise<void> {
  await store.setView(v)
  emit('changed')
}

async function convert(l: ProjectLead): Promise<void> {
  const res = await store.convert(l.id)
  if (res.ok) {
    notify('已转为任务')
    emit('task-created')
    emit('changed')
  } else {
    notify(res.error ?? '转化失败', 'error')
  }
}

async function remove(l: ProjectLead): Promise<void> {
  const res = await store.remove(l.id)
  if (!res.ok) notify(res.error ?? '删除失败', 'error')
  else emit('changed')
}

async function restore(l: ProjectLead): Promise<void> {
  const res = await store.restore(l.id)
  if (!res.ok) notify(res.error ?? '恢复失败', 'error')
  else emit('changed')
}

async function purge(l: ProjectLead): Promise<void> {
  const res = await store.purge(l.id)
  if (!res.ok) notify(res.error ?? '彻底删除失败', 'error')
  else emit('changed')
}

onMounted(async () => {
  await store.loadDicts()
  await store.setProject(props.projectId)
})

watch(
  () => props.projectId,
  async (id) => {
    await store.setProject(id)
  }
)
</script>

<template>
  <div>
    <div class="pd-filters">
      <button
        v-for="f in statusFilters"
        :key="f.value"
        class="pd-chip"
        :class="{ active: store.status.value === f.value && store.view.value === 'active' }"
        @click="changeStatus(f.value)"
      >
        {{ f.label }}
      </button>
      <button
        class="pd-chip"
        :class="{ active: store.view.value === 'trash' }"
        @click="changeView(store.view.value === 'trash' ? 'active' : 'trash')"
      >
        回收站
      </button>
      <button class="pd-btn primary" style="margin-left: auto" @click="openCreate">
        <UIcon name="i-heroicons-plus" :size="14" />记录线索
      </button>
    </div>

    <!-- 新建 / 编辑表单 -->
    <div v-if="formOpen" class="pd-card pd-form-card">
      <div class="pd-card-head">
        <h3>{{ editing ? '编辑线索' : '记录线索' }}</h3>
        <button class="pd-btn ghost sm" @click="closeForm">取消</button>
      </div>
      <div class="pd-card-body">
        <div class="pd-field" style="margin-bottom: 12px">
          <label>标题 *</label>
          <input v-model="form.title" class="pd-input" placeholder="线索标题，例如：支持多账号工作台切换" @keydown.enter.prevent="submit" />
        </div>
        <div class="pd-field" style="margin-bottom: 12px">
          <label>备注</label>
          <textarea v-model="form.note" class="pd-textarea" placeholder="记录来源场景、初步判断与后续动作…" />
        </div>
        <div class="pd-form-row">
          <div class="pd-field">
            <label>来源分类</label>
            <select v-model="form.source" class="pd-select">
              <option v-for="o in sourceOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
          </div>
          <div class="pd-field">
            <label>状态标记</label>
            <select v-model="form.status" class="pd-select">
              <option v-for="o in statusOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
          </div>
          <div class="pd-field">
            <label>优先级</label>
            <select v-model="form.priority" class="pd-select">
              <option v-for="o in priorityOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
          </div>
        </div>
        <div class="pd-form-actions">
          <button class="pd-btn" @click="closeForm">取消</button>
          <button class="pd-btn primary" :disabled="saving || !form.title.trim()" @click="submit">
            {{ editing ? '保存修改' : '记录线索' }}
          </button>
        </div>
      </div>
    </div>

    <!-- 线索卡片列表 -->
    <div v-if="store.filtered.value.length" class="pd-lead-grid">
      <div v-for="l in store.filtered.value" :key="l.id" class="pd-lead-card">
        <div class="pd-lead-main">
          <div class="pd-lead-top">
            <span class="pd-lead-title">{{ l.title }}</span>
            <span class="pd-badge sm" :class="'src-' + l.source">{{ labelOf(sourceOptions, l.source) }}</span>
            <span class="pd-badge sm" :class="'t-' + l.status">{{ labelOf(statusOptions, l.status) }}</span>
            <span class="pd-badge sm" :class="'p-' + l.priority">{{ labelOf(priorityOptions, l.priority) }}</span>
          </div>
          <div v-if="l.note" class="pd-lead-note">{{ l.note }}</div>
          <div class="pd-lead-meta">
            <span class="pd-due">🕐 {{ formatDateTime(l.createdAt) }}</span>
            <span v-if="l.convertedTaskId" class="pd-due">→ 任务 {{ l.convertedTaskId }}</span>
          </div>
        </div>
        <div class="pd-lead-actions">
          <template v-if="store.view.value === 'trash'">
            <button class="pd-btn sm" @click="restore(l)">恢复</button>
            <button class="pd-btn sm" @click="purge(l)">彻底删除</button>
          </template>
          <template v-else>
            <button
              v-if="l.status !== 'converted'"
              class="pd-btn sm"
              @click="convert(l)"
            >
              转为任务
            </button>
            <button v-else class="pd-btn sm" disabled>已转为任务</button>
            <button class="pd-btn ghost sm" @click="openEdit(l)">编辑</button>
            <button class="pd-btn ghost sm" @click="remove(l)">删除</button>
          </template>
        </div>
      </div>
    </div>
    <div v-else class="pd-empty">
      {{ store.view.value === 'trash' ? '回收站为空。' : '暂无线索。' }}
      <div class="sub">
        把社媒咨询、用户反馈、产品灵感与竞品观察先记为线索，评估后再转为任务。
      </div>
    </div>
  </div>
</template>
