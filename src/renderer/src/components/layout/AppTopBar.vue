<script setup lang="ts">
import WindowControls from './WindowControls.vue'

/**
 * 应用顶栏。整行可拖拽移动窗口；中间区域默认留空，
 * 当菜单栏位置 = top 时由 AppLayout 通过 #menu slot 接入横向菜单。
 */
defineEmits<{
  'open-settings': []
  'toggle-theme': []
}>()
</script>

<template>
  <div
    class="flex h-14 w-full shrink-0 items-center justify-between gap-4 border-b px-6"
    :style="{
      borderColor: 'var(--border)',
      backgroundColor: 'var(--bg-topbar)'
    }"
    style="-webkit-app-region: drag"
  >
    <!-- 左侧 Logo -->
    <div class="flex shrink-0 items-center gap-3">
      <img src="/icon.png" alt="筱筱的工具箱" class="h-8 w-8 rounded-lg object-cover" />
      <span class="text-base font-semibold" style="color: var(--text-primary)">筱筱的工具箱</span>
      <span
        class="rounded-md px-2 py-0.5 text-[11px] font-medium"
        :style="{ backgroundColor: 'rgba(99,102,241,0.14)', color: '#818cf8' }"
      >个人工作台</span>
    </div>

    <!-- 中间：菜单栏位置为 top 时由 AppLayout 注入 -->
    <div
      class="flex min-w-0 flex-1 items-center"
      style="-webkit-app-region: no-drag"
    >
      <slot name="menu" />
    </div>

    <!-- 右侧操作按钮 -->
    <div class="flex shrink-0 items-center gap-0.5" style="-webkit-app-region: no-drag">
      <!-- 主题切换 -->
      <button
        class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--border)]"
        :style="{ color: 'var(--text-secondary)' }"
        title="切换主题"
        @click="$emit('toggle-theme')"
      >
        <UIcon name="i-heroicons-sun" size="18" />
      </button>
      <!-- 设置 -->
      <button
        class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--border)]"
        :style="{ color: 'var(--text-secondary)' }"
        title="设置"
        @click="$emit('open-settings')"
      >
        <UIcon name="i-heroicons-cog-6-tooth" size="18" />
      </button>
      <WindowControls />
    </div>
  </div>
</template>
