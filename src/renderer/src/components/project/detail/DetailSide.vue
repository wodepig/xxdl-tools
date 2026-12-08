<script setup lang="ts">
/**
 * 项目详情右侧栏：关键信息 + 数据概览（图表）+ 最近动态 + 快捷入口 + 最近任务。
 *
 * 原来这里只有「项目信息 10 行 kv + 标签」，而标签在头部已有；本版把它改成操作台：
 * 关键信息压到 4 行，腾出的位置放图表、最近动态、快捷入口与最近任务。
 */
import { computed, ref } from 'vue'
import { ipcClient } from '../../../ipc/client'
import { useProjectStore } from '../../../stores/projectStore'
import { useToast } from '../../../composables/useToast'
import { formatDate, formatDateTime } from '../form-utils'
import { PROJECT_KIND_LABELS, PROJECT_STATUS_LABELS } from '../../../../../shared/types/project'
import type { Project, ProjectTask } from '../../../../../shared/types/project'
import type { LeadStatus } from '../../../../../shared/types/lead'
import DetailStats from './DetailStats.vue'
import { ACT_LABELS, ACT_COLORS, type Act } from './activity-utils'

const props = defineProps<{
  project: Project | null
  taskCount: number
  promptCount: number
  moduleCount: number
  assetCount: number
  leadCount: number
  progress: number
  taskBy: { todo: number; doing: number; done: number }
  taskTotal: number
  moduleBars: { label: string; value: number; color: string; id?: string }[]
  leadBy: Record<LeadStatus, number>
  leadTotal: number
  recentActivities: Act[]
  recentTasks: ProjectTask[]
  tagOptions: string[]
}>()

const store = useProjectStore()
const { notify } = useToast()

// ——— 项目标签（从头部移到关键信息里，头部不再单占一行） ———
const tags = computed(() => props.project?.tags ?? [])


const addingTag = ref(false)
const tagDraft = ref('')
const tagSaving = ref(false)

async function saveTags(next: string[]): Promise<void> {
  if (!props.project || tagSaving.value) return
  tagSaving.value = true
  try {
    const res = await ipcClient.project.updateProject(props.project.id, { tags: next.slice(0, 30) })
    if (res.ok) await store.refresh()
    else notify(res.error ?? '标签保存失败', 'error')
  } finally {
    tagSaving.value = false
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
    addingTag.value = false
    return
  }
  addingTag.value = false
  await saveTags([...tags.value, v])
}
async function removeTag(tag: string): Promise<void> {
  await saveTags(tags.value.filter((x) => x !== tag))
}

const emit = defineEmits<{
  'filter-task': [status: 'pending' | 'in_progress' | 'completed']
  'filter-module': [moduleId: string]
  'filter-lead': [status: LeadStatus]
  create: [kind: 'task' | 'module' | 'lead']
  'open-task': [id: string]
  'go-tab': [key: string]
  'create-task': []
  'open-search': []
}>()

const rows = computed(() => {
  const p = props.project
  if (!p) return []
  return [
    { k: '类型', v: PROJECT_KIND_LABELS[p.kind] },
    { k: '状态', v: PROJECT_STATUS_LABELS[p.status] },
    { k: '分类', v: p.category || '未分类' },
    { k: '创建', v: formatDate(p.createdAt) }
  ]
})

const counts = computed(() => [
  { k: '任务', v: `${props.taskCount}` },
  { k: '提示词', v: `${props.promptCount}` },
  { k: '模块', v: `${props.moduleCount}` },
  { k: '资料', v: `${props.assetCount}` }
])
</script>

<template>
  <aside class="pd-side">
    <!-- 数据概览（图表放最前，首屏就有视觉重心） -->
    <DetailStats
      :task-by="taskBy"
      :task-total="taskTotal"
      :module-bars="moduleBars"
      :lead-by="leadBy"
      :lead-total="leadTotal"
      @filter-task="(s) => emit('filter-task', s)"
      @filter-module="(id) => emit('filter-module', id)"
      @filter-lead="(s) => emit('filter-lead', s)"
      @create="(kind) => emit('create', kind)"
    />

    <!-- 关键信息（含标签） -->
    <div class="pd-card">
      <div class="pd-card-head"><h3>关键信息</h3></div>
      <div class="pd-card-body" style="padding-top: 8px">
        <div class="pd-kv-grid">
          <div v-for="r in rows" :key="r.k" class="pd-kv">
            <span class="k">{{ r.k }}</span>
            <span class="v">{{ r.v }}</span>
          </div>
          <div class="pd-kv">
            <span class="k">进度</span>
            <span class="v">{{ progress }}%</span>
          </div>
        </div>
        <div class="pd-side-counts">
          <span v-for="c in counts" :key="c.k">{{ c.k }} <b>{{ c.v }}</b></span>
        </div>
        <div class="pd-side-tags">
          <span
            v-for="tg in tags"
            :key="tg"
            class="pd-tag"
            title="点击移除标签"
            style="cursor: pointer"
            @click="removeTag(tg)"
          >
            {{ tg }} ×
          </span>
          <input
            v-if="addingTag"
            v-model="tagDraft"
            class="pd-tag-input"
            list="pd-side-tag-options"
            placeholder="输入标签"
            autofocus
            @keydown.enter.prevent="commitTag"
            @keydown.esc="addingTag = false"
            @blur="commitTag"
          />
          <datalist id="pd-side-tag-options">
            <option v-for="o in tagOptions" :key="o" :value="o" />
          </datalist>
          <button v-if="!addingTag" class="pd-tag pd-tag-add" @click="openTagInput">+ 标签</button>
        </div>
      </div>
    </div>


    <!-- 最近动态（创建入口已移到右上角与数据概览） -->
    <div class="pd-card">
      <div class="pd-card-head">
        <h3>最近动态</h3>
        <button class="pd-btn ghost sm" @click="emit('go-tab', 'activity')">全部</button>
      </div>

      <div class="pd-card-body pd-side-feed">
        <div v-for="a in recentActivities" :key="a.id" class="pd-side-feed-item">
          <span class="dot" :style="{ background: ACT_COLORS[a.type] }" />
          <span class="txt">
            <b>{{ ACT_LABELS[a.type] }}</b> {{ a.text }}
            <em>{{ formatDateTime(a.time) }}</em>
          </span>
        </div>
        <div v-if="!recentActivities.length" class="pd-stats-empty">暂无动态</div>
      </div>

    </div>
  </aside>
</template>
