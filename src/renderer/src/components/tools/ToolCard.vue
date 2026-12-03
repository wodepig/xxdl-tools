<script setup lang="ts">
import type { WorkbenchTool } from '../../../../shared/types/workbench'

defineProps<{
  tool: WorkbenchTool
  pinned?: boolean
  switchable?: boolean
  showPin?: boolean
}>()

const emit = defineEmits<{
  click: [toolId: string]
  togglePin: [toolId: string]
  toggleEnabled: [toolId: string, enabled: boolean]
}>()
</script>

<template>
  <div
    class="group relative cursor-pointer overflow-hidden rounded-xl border p-5 transition-all duration-250 hover:-translate-y-1 hover:shadow-lg"
    :style="{
      backgroundColor: 'var(--bg-card)',
      borderColor: 'var(--border)',
      '--card-accent': tool.accentColor || '#6366f1',
      '--card-bg': `${tool.accentColor || '#6366f1'}26`
    }"
    @click="emit('click', tool.toolId)"
  >
    <!-- 顶部色条 -->
    <div
      class="absolute right-0 left-0 top-0 h-[3px] opacity-0 transition-opacity duration-250 group-hover:opacity-100"
      :style="{ background: tool.accentColor || '#6366f1' }"
    />

    <!-- 右上角操作区：hover 显示开关，另可插入自定义 actions -->
    <div class="absolute right-2.5 top-2.5 z-10 flex items-center gap-1.5">
      <slot name="actions" />
      <button
        v-if="switchable"
        role="switch"
        :aria-checked="tool.enabled"
        class="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg opacity-0 transition-all duration-150 group-hover:opacity-100"
        :style="{
          backgroundColor: tool.enabled ? 'rgba(16,185,129,0.15)' : 'var(--bg-card-hover)',
          color: tool.enabled ? '#10b981' : 'var(--text-muted)'
        }"
        :title="tool.enabled ? '点击关闭此工具' : '点击开启此工具'"
        @click.stop="emit('toggleEnabled', tool.toolId, !tool.enabled)"
      >
        <UIcon :name="tool.enabled ? 'i-heroicons-check-circle-solid' : 'i-heroicons-plus-circle'" size="15" />
      </button>
      <button
        v-if="showPin"
        class="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-all duration-150"
        :class="pinned ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'"
        :style="{
          backgroundColor: pinned ? 'rgba(99,102,241,0.15)' : 'var(--bg-base)',
          color: pinned ? '#6366f1' : 'var(--text-muted)'
        }"
        :title="pinned ? '取消固定' : '固定到侧边栏'"
        @click.stop="emit('togglePin', tool.toolId)"
      >
        <UIcon :name="pinned ? 'i-heroicons-bookmark-solid' : 'i-heroicons-bookmark'" size="14" />
      </button>
    </div>

    <!-- 图标 -->
    <div
      class="mb-3.5 flex h-11 w-11 items-center justify-center rounded-xl"
      :style="{ background: 'var(--card-bg)', color: tool.accentColor || '#6366f1' }"
    >
      <UIcon :name="tool.icon || 'i-heroicons-squares-2x2'" size="22" />
    </div>

    <!-- 名称 -->
    <h3 class="mb-1.5 pr-16 text-[15px] font-semibold" :style="{ color: 'var(--text-primary)' }">
      {{ tool.name }}
    </h3>

    <!-- 描述 -->
    <p class="mb-3 line-clamp-2 text-xs leading-relaxed" :style="{ color: 'var(--text-secondary)' }">
      {{ tool.description }}
    </p>

    <!-- Meta -->
    <div class="flex items-center justify-between text-[11px]" :style="{ color: 'var(--text-secondary)' }">
      <span class="rounded px-2 py-0.5" :style="{ backgroundColor: 'var(--bg-base)' }">
        {{ tool.tags?.[0] || '通用' }}
      </span>
      <span v-if="tool.rating" class="flex items-center gap-1">
        <UIcon name="i-heroicons-star-solid" size="12" class="text-[#f59e0b]" />
        {{ tool.rating }}
      </span>
      <span v-if="tool.customized" class="rounded px-1.5 py-0.5 text-[10px]" :style="{ backgroundColor: 'var(--bg-card-hover)' }">
        自定义
      </span>
    </div>
    <slot name="footer" />
  </div>
</template>
