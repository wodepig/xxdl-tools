<script setup lang="ts">
import { computed } from 'vue'
import { useToast } from '../../composables/useToast'

const { toasts, dismiss, panelOpen } = useToast()
/** 消息面板打开时即时通知左移，避免与面板重叠；两者统一在右下角 */
const right = computed(() => (panelOpen.value ? '372px' : '20px'))
</script>

<template>
  <div
    class="pointer-events-none fixed z-[9999] flex flex-col gap-2"
    :style="{ right, bottom: '20px' }"
  >
    <div
      v-for="t in toasts"
      :key="t.id"
      class="pointer-events-auto flex items-center gap-2.5 rounded-xl px-4 py-3 text-[13px]"
      :style="{
        backgroundColor: 'var(--bg-card)',
        border: '1px solid var(--border)',
        color: 'var(--text-primary)',
        boxShadow: '0 12px 32px rgba(0,0,0,0.28)',
        minWidth: '220px'
      }"
    >
      <UIcon
        :name="t.type === 'error' ? 'i-heroicons-x-circle' : t.type === 'info' ? 'i-heroicons-information-circle' : 'i-heroicons-check-circle'"
        size="16"
        :style="{ color: t.type === 'error' ? '#ef4444' : t.type === 'info' ? '#06b6d4' : '#10b981' }"
      />
      <span class="flex-1">{{ t.message }}</span>
      <button class="cursor-pointer opacity-60 hover:opacity-100" @click="dismiss(t.id)">
        <UIcon name="i-heroicons-x-mark" size="14" />
      </button>
    </div>
  </div>
</template>
