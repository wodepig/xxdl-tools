<script setup lang="ts">
/** 项目详情右侧信息栏：项目信息 + 标签 / 技术栈 */
import { computed } from 'vue'
import { formatDate } from '../form-utils'
import { PROJECT_KIND_LABELS, PROJECT_STATUS_LABELS } from '../../../../../shared/types/project'
import type { Project } from '../../../../../shared/types/project'

const props = defineProps<{
  project: Project | null
  taskCount: number
  promptCount: number
  moduleCount: number
  assetCount: number
  leadCount: number
  progress: number
}>()

const rows = computed(() => {
  const p = props.project
  if (!p) return []
  return [
    { k: '类型', v: PROJECT_KIND_LABELS[p.kind] },
    { k: '状态', v: PROJECT_STATUS_LABELS[p.status] },
    { k: '分类', v: p.category || '未分类' },
    { k: '创建时间', v: formatDate(p.createdAt) },
    { k: '计划开始', v: formatDate(p.startAt) },
    { k: '计划截止', v: formatDate(p.endAt) },
    { k: '整体进度', v: `${props.progress}%` },
    { k: '任务 / 提示词', v: `${props.taskCount} / ${props.promptCount}` },
    { k: '模块 / 线索', v: `${props.moduleCount} / ${props.leadCount}` },
    { k: '资料数', v: `${props.assetCount}` }
  ]
})
const tags = computed(() => props.project?.tags ?? [])
</script>

<template>
  <aside class="pd-side">
    <div class="pd-card">
      <div class="pd-card-head"><h3>项目信息</h3></div>
      <div class="pd-card-body" style="padding-top: 6px">
        <div v-for="r in rows" :key="r.k" class="pd-kv">
          <span class="k">{{ r.k }}</span>
          <span class="v">{{ r.v }}</span>
        </div>
      </div>
    </div>
    <div class="pd-card">
      <div class="pd-card-head"><h3>标签 / 技术栈</h3></div>
      <div class="pd-card-body">
        <div v-if="tags.length" class="pd-tag-row">
          <span v-for="t in tags" :key="t" class="pd-tag">{{ t }}</span>
        </div>
        <div v-else class="pd-empty" style="padding: 12px">在项目头部添加标签</div>
      </div>
    </div>
  </aside>
</template>
