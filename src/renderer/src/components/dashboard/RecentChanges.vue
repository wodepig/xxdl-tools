<script setup lang="ts">
import { CHANGE_TYPE_LABELS } from '../../../../shared/types/project'
import type { ChangeType } from '../../../../shared/types/project'
import type { DashboardChangeRow } from '../../../../shared/types/dashboard'
import { formatRelative } from './utils'

defineProps<{ rows: DashboardChangeRow[] }>()
const emit = defineEmits<{ open: [projectId: string | null] }>()

const TONE: Record<ChangeType, string> = {
  bug_fix: 'db-tone-danger',
  requirement: 'db-tone-info',
  optimization: 'db-tone-success',
  tech_adjust: 'db-tone-warning',
  other: 'db-tone-neutral'
}
</script>

<template>
  <div v-if="!rows.length" class="db-empty">还没有重要变更记录。<br />在工作项里记录变更后会显示在这里。</div>
  <div v-else class="flex flex-col gap-1">
    <div
      v-for="row in rows"
      :key="row.id"
      class="db-row"
      :title="row.projectId ? `打开所属项目：${row.projectName}` : '未绑定项目，可到「任务」查看'"
      @click="emit('open', row.projectId)"
    >
      <span class="db-tone shrink-0" :class="TONE[row.type]">
        <span class="db-tone-dot" />
        {{ CHANGE_TYPE_LABELS[row.type] }}
      </span>
      <div class="min-w-0 flex-1">
        <div class="truncate text-[12px]" :style="{ color: 'var(--text-primary)' }">
          {{ row.title }}
        </div>
        <div class="mt-0.5 truncate text-[11px]" :style="{ color: 'var(--text-muted)' }">
          {{ row.projectName }} · {{ row.workItemTitle }}
        </div>
      </div>
      <span class="shrink-0 text-[10px]" :style="{ color: 'var(--text-muted)' }">
        {{ formatRelative(row.createdAt) }}
      </span>
    </div>
  </div>
</template>
