<script setup lang="ts">
/**
 * 右下角消息中心：汇总本次运行期间的所有 notify（即时 toast 消失后仍可查）。
 * 面板与即时 toast 同处右下角区域，打开时 toast 自动左移让位。
 */
import { computed } from 'vue'
import { useToast } from '../../composables/useToast'
import type { ToastType } from '../../composables/useToast'

const { history, panelOpen, closePanel, clearHistory } = useToast()
const rows = computed(() => history.value)

const ICONS: Record<ToastType, string> = {
  success: 'i-heroicons-check-circle',
  error: 'i-heroicons-x-circle',
  info: 'i-heroicons-information-circle'
}

function timeText(at: number): string {
  const d = new Date(at)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}
</script>

<template>
  <template v-if="panelOpen">
    <div class="ds-msg-backdrop" @click="closePanel" />
    <div class="ds-msg-panel">
      <div class="ds-msg-head">
        <div class="ds-msg-title">
          <UIcon name="i-heroicons-bell" :size="15" />
          消息
          <span class="ds-msg-count">{{ rows.length }}</span>
        </div>
        <div class="ds-msg-tools">
          <button title="清空消息" @click="clearHistory">
            <UIcon name="i-heroicons-trash" :size="14" />
          </button>
          <button title="关闭" @click="closePanel">
            <UIcon name="i-heroicons-x-mark" :size="15" />
          </button>
        </div>
      </div>

      <div class="ds-msg-list">
        <div v-if="!rows.length" class="ds-msg-empty">暂无消息</div>
        <div v-for="r in rows" :key="r.id" class="ds-msg-row">
          <UIcon :name="ICONS[r.type]" :size="15" class="ds-msg-ico" :class="r.type" />
          <div class="ds-msg-body">
            <div class="ds-msg-text">{{ r.message }}</div>
            <div class="ds-msg-time">{{ timeText(r.at) }}</div>
          </div>
        </div>
      </div>
    </div>
  </template>
</template>
