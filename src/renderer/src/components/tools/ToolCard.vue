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
  <div class="ds-tool" @click="emit('click', tool.toolId)">
    <!-- 右上角操作区：可插入自定义 actions，另有开关 / 固定 -->
    <div class="ds-tool-actions always" @click.stop>
      <slot name="actions" />
      <button
        v-if="switchable"
        :class="{ on: tool.enabled }"
        :title="tool.enabled ? '点击关闭此工具' : '点击开启此工具'"
        @click="emit('toggleEnabled', tool.toolId, !tool.enabled)"
      >
        <UIcon :name="tool.enabled ? 'i-heroicons-check-circle' : 'i-heroicons-plus-circle'" :size="13" />
      </button>
      <button
        v-if="showPin"
        :class="{ on: pinned }"
        :title="pinned ? '取消固定' : '固定到侧栏'"
        @click="emit('togglePin', tool.toolId)"
      >
        <UIcon :name="pinned ? 'i-heroicons-bookmark-solid' : 'i-heroicons-bookmark'" :size="13" />
      </button>
    </div>

    <div
      class="ds-tool-ico"
      :style="{
        color: tool.accentColor || 'var(--ds-accent)',
        background: `${tool.accentColor || '#4f6ef7'}18`
      }"
    >
      <UIcon :name="tool.icon || 'i-heroicons-squares-2x2'" :size="19" />
    </div>

    <h4>{{ tool.name }}</h4>
    <p>{{ tool.description }}</p>

    <div class="ds-tool-meta ds-inline-actions">
      <span class="ds-tag">{{ tool.tags?.[0] || '通用' }}</span>
      <span v-if="tool.rating" class="flex items-center gap-1 text-[11px] ds-muted">
        <UIcon name="i-heroicons-star-solid" :size="12" :style="{ color: 'var(--ds-amber)' }" />
        {{ tool.rating }}
      </span>
      <span v-if="tool.customized" class="ds-tag">自定义</span>
    </div>
    <slot name="footer" />
  </div>
</template>
