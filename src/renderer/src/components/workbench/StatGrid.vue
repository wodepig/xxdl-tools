<script setup lang="ts">
import StatCard from './StatCard.vue'
import type { DashboardStats } from '../../../../shared/types/workbench'

defineProps<{ stats: DashboardStats | null }>()
</script>

<template>
  <div class="grid grid-cols-2 gap-4 md:grid-cols-4">
    <StatCard
      label="工具总数"
      :value="stats?.toolTotal ?? 0"
      icon="i-heroicons-squares-2x2"
      accent="#6366f1"
      hint="来自工具注册表"
    />
    <StatCard
      label="已启用"
      :value="stats?.enabledCount ?? 0"
      icon="i-heroicons-check-circle"
      accent="#10b981"
      hint="可在工具管理中调整"
    />
    <StatCard
      label="未启用"
      :value="stats?.disabledCount ?? 0"
      icon="i-heroicons-x-circle"
      accent="#f43f5e"
      hint="关闭后所有入口均隐藏"
    />
    <StatCard
      label="累计使用次数"
      :value="stats?.totalOpenCount ?? 0"
      icon="i-heroicons-cursor-arrow-rays"
      accent="#f59e0b"
      hint="打开工具即计数"
    />
    <StatCard
      label="工具分类"
      :value="stats?.categoryCount ?? 0"
      icon="i-heroicons-rectangle-group"
      accent="#8b5cf6"
      hint="按有效分类统计"
    />
    <StatCard
      label="目录历史"
      :value="stats?.dirHistoryCount ?? 0"
      icon="i-heroicons-folder-open"
      accent="#06b6d4"
      hint="跨 13 个工具聚合"
    />
    <StatCard
      label="历史上限"
      :value="stats?.maxHistoryRecords ?? 20"
      icon="i-heroicons-archive-box"
      accent="#ec4899"
      hint="每个工具每种目录槽位"
    />
    <StatCard
      label="最近打开"
      :value="stats?.lastOpened?.name ?? '暂无记录'"
      icon="i-heroicons-clock"
      accent="#14b8a6"
      :hint="stats?.lastOpened ? `累计 ${stats.lastOpened.openCount} 次` : '打开任意工具后显示'"
    />
  </div>
</template>
