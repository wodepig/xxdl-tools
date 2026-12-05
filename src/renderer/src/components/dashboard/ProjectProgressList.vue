<script setup lang="ts">
import { PROJECT_STATUS_LABELS } from '../../../../shared/types/project'
import { DASHBOARD_PROJECT_TONE } from '../../../../shared/types/dashboard'
import type { DashboardProjectRow } from '../../../../shared/types/dashboard'
import { formatRelative } from './utils'

defineProps<{ rows: DashboardProjectRow[] }>()
const emit = defineEmits<{ open: [id: string]; create: [] }>()
</script>

<template>
  <div v-if="!rows.length" class="db-empty">
    还没有「日常」视图下的项目。<br />
    项目建成后，这里会显示工作项完成率。
    <div class="mt-3">
      <UButton color="primary" variant="outline" @click="emit('create')">去创建项目</UButton>
    </div>
  </div>
  <div v-else class="flex flex-col gap-1">
    <div
      v-for="row in rows"
      :key="row.id"
      class="db-row"
      :title="`打开项目：${row.name}`"
      @click="emit('open', row.id)"
    >
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-2">
          <span
            class="truncate text-[13px] font-medium"
            :style="{ color: 'var(--text-primary)' }"
          >
            {{ row.name }}
          </span>
          <span class="db-tone shrink-0" :class="DASHBOARD_PROJECT_TONE[row.status]">
            <span class="db-tone-dot" />
            {{ PROJECT_STATUS_LABELS[row.status] }}
          </span>
        </div>
        <div class="mt-1 truncate text-[11px]" :style="{ color: 'var(--text-muted)' }">
          {{ row.description || '暂无描述' }} · {{ row.taskCount }} 个任务 /
          {{ row.workItemCount }} 个工作项 · {{ formatRelative(row.updatedAt) }}更新
        </div>
        <div class="mt-2 flex items-center gap-2">
          <div class="db-bar-track flex-1">
            <div
              class="db-bar-fill"
              :style="{ width: row.progress + '%', backgroundColor: 'var(--db-series-2)' }"
            />
          </div>
          <span
            class="w-9 shrink-0 text-right text-[11px] tabular-nums"
            :style="{ color: 'var(--text-secondary)' }"
          >
            {{ row.progress }}%
          </span>
        </div>
      </div>
      <UIcon
        name="i-heroicons-chevron-right"
        :size="14"
        :style="{ color: 'var(--text-muted)' }"
      />
    </div>
  </div>
</template>
