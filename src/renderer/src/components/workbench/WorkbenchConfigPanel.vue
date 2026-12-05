<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ipcClient } from '../../ipc/client'
import { useToast } from '../../composables/useToast'

const { notify } = useToast()
const maxHistory = ref(20)
const saving = ref(false)

async function load(): Promise<void> {
  try {
    const cfg = await ipcClient.workbench.getConfig()
    maxHistory.value = cfg.max_history_records
  } catch (e) {
    console.error('[WorkbenchConfigPanel] load failed:', e)
  }
}

async function save(): Promise<void> {
  const n = Number(maxHistory.value)
  if (!Number.isFinite(n) || n < 1) {
    maxHistory.value = 20
    return
  }
  saving.value = true
  try {
    const cfg = await ipcClient.workbench.setConfig({ max_history_records: Math.floor(n) })
    maxHistory.value = cfg.max_history_records
    notify('已更新工具最大历史记录')
  } catch (e) {
    console.error('[WorkbenchConfigPanel] save failed:', e)
    notify('保存失败', 'error')
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="ds-card">
    <div class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <div class="ds-card-title !mb-1">
          <UIcon name="i-heroicons-adjustments-horizontal" :size="16" :style="{ color: 'var(--ds-accent)' }" />
          工作台配置
        </div>
        <div class="ds-card-sub">每个工具保存的目录选择历史条数上限（1–1000），超限时自动裁剪最旧的记录</div>
      </div>
      <div class="ds-inline-actions">
        <input
          v-model.number="maxHistory"
          type="number"
          min="1"
          max="1000"
          class="ds-input !w-24"
          @change="save"
        />
        <span class="text-[12px] ds-muted">条</span>
        <button class="ds-btn primary sm" :disabled="saving" @click="save">保存</button>
      </div>
    </div>
  </div>
</template>
