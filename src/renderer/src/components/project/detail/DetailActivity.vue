<script setup lang="ts">
/**
 * 项目详情「动态」Tab：从项目内任务 / 工作项 / 资料 / 线索 / 重要变更的时间戳
 * 派生一条只读时间线（本系统无独立操作日志表，不额外建表）。
 */
import { computed, ref } from 'vue'
import { formatDateTime } from '../form-utils'
import type { ProjectTask, WorkItem, ProjectAsset, WorkItemChange } from '../../../../../shared/types/project'
import type { ProjectLead } from '../../../../../shared/types/lead'

const props = defineProps<{
  tasks: ProjectTask[]
  workItems: WorkItem[]
  assets: ProjectAsset[]
  leads: ProjectLead[]
  changes: WorkItemChange[]
}>()

type ActType = 'task' | 'prompt' | 'doc' | 'status' | 'lead'
interface Act {
  id: string
  type: ActType
  text: string
  time: number
}

const LABELS: Record<ActType, string> = {
  task: '任务',
  prompt: '提示词',
  doc: '资料',
  status: '状态',
  lead: '线索'
}
const COLORS: Record<ActType, string> = {
  task: 'var(--ds-accent)',
  prompt: 'var(--pd-purple)',
  doc: 'var(--pd-sky)',
  status: 'var(--pd-amber)',
  lead: 'var(--pd-green)'
}

const filter = ref<'all' | ActType>('all')
const filters: { value: 'all' | ActType; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'task', label: '任务' },
  { value: 'prompt', label: '提示词' },
  { value: 'doc', label: '资料' },
  { value: 'status', label: '状态' },
  { value: 'lead', label: '线索' }
]

const all = computed<Act[]>(() => {
  const out: Act[] = []
  for (const t of props.tasks) {
    out.push({ id: `t-${t.id}`, type: 'task', text: `新建任务「${t.title}」`, time: t.createdAt })
    if (t.status === 'completed') {
      out.push({ id: `ts-${t.id}`, type: 'status', text: `任务「${t.title}」已完成`, time: t.updatedAt })
    }
  }
  for (const w of props.workItems) {
    if (w.prompt.trim()) {
      out.push({ id: `w-${w.id}`, type: 'prompt', text: `记录主提示词「${w.title}」`, time: w.updatedAt })
    }
  }
  for (const c of props.changes) {
    out.push({
      id: `c-${c.id}`,
      type: 'prompt',
      text: c.title ? `重要变更「${c.title}」` : '记录一条重要变更',
      time: c.createdAt
    })
  }
  for (const a of props.assets) {
    out.push({ id: `a-${a.id}`, type: 'doc', text: `登记资料「${a.label}」`, time: a.createdAt })
  }
  for (const l of props.leads) {
    out.push({ id: `l-${l.id}`, type: 'lead', text: `记录线索「${l.title}」`, time: l.createdAt })
    if (l.status === 'converted' && l.convertedAt) {
      out.push({ id: `lc-${l.id}`, type: 'lead', text: `线索「${l.title}」已转为任务`, time: l.convertedAt })
    }
  }
  return out.sort((a, b) => b.time - a.time).slice(0, 40)
})
const list = computed(() => (filter.value === 'all' ? all.value : all.value.filter((a) => a.type === filter.value)))
</script>

<template>
  <div>
    <div class="pd-filters">
      <button
        v-for="f in filters"
        :key="f.value"
        class="pd-chip"
        :class="{ active: filter === f.value }"
        @click="filter = f.value"
      >
        {{ f.label }}
      </button>
    </div>
    <div class="pd-card">
      <div class="pd-card-body">
        <div v-if="list.length" class="pd-feed">
          <div v-for="a in list" :key="a.id" class="pd-feed-item">
            <div class="pd-feed-dot" :style="{ background: COLORS[a.type] }" />
            <div class="pd-feed-body">
              <div class="pd-feed-text">
                <span class="pd-act-type" :class="a.type">{{ LABELS[a.type] }}</span>
                {{ a.text }}
              </div>
              <div class="pd-feed-time">{{ formatDateTime(a.time) }}</div>
            </div>
          </div>
        </div>
        <div v-else class="pd-empty" style="padding: 20px">暂无动态</div>
      </div>
    </div>
  </div>
</template>
