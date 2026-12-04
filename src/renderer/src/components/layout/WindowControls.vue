<script setup lang="ts">
import { ipcClient } from '../../ipc/client'

/**
 * 统一窗口控制按钮。收敛成单一组件，顶栏 / 左侧菜单栏 / 悬浮条共用，
 * 内部直接调用系统 IPC，工具页顶栏消失时仍可用。
 */
interface Props {
  /** 按钮尺寸（顶栏用 18，侧栏/悬浮条用 16） */
  iconSize?: number
}
withDefaults(defineProps<Props>(), { iconSize: 18 })
</script>

<template>
  <div class="flex shrink-0 items-center gap-0.5" style="-webkit-app-region: no-drag">
    <button
      class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--border)]"
      :style="{ color: 'var(--text-secondary)' }"
      title="最小化"
      @click="ipcClient.minimize()"
    >
      <UIcon name="i-heroicons-minus" :size="iconSize" />
    </button>
    <button
      class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--border)]"
      :style="{ color: 'var(--text-secondary)' }"
      title="最大化"
      @click="ipcClient.maximize()"
    >
      <UIcon name="i-heroicons-arrows-pointing-out" :size="iconSize" />
    </button>
    <button
      class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--border)] hover:text-red-400"
      :style="{ color: 'var(--text-secondary)' }"
      title="关闭"
      @click="ipcClient.close()"
    >
      <UIcon name="i-heroicons-x-mark" :size="iconSize" />
    </button>
  </div>
</template>
