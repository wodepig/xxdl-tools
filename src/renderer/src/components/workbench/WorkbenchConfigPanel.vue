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
  <div
    class="rounded-2xl p-5"
    :style="{
      backgroundColor: 'var(--bg-card)',
      border: '1px solid var(--border)',
      boxShadow: '0 6px 18px rgba(0,0,0,0.10)'
    }"
  >
    <div class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <div class="flex items-center gap-2">
          <UIcon name="i-heroicons-adjustments-horizontal" size="16" :style="{ color: '#6366f1' }" />
          <h3 class="text-[14px] font-semibold" :style="{ color: 'var(--text-primary)' }">工作台配置</h3>
        </div>
        <p class="mt-1.5 text-[12px]" :style="{ color: 'var(--text-muted)' }">
          每个工具保存的目录选择历史条数上限（1–1000），超限时自动裁剪最旧的记录
        </p>
      </div>
      <div class="flex items-center gap-2">
        <input
          v-model.number="maxHistory"
          type="number"
          min="1"
          max="1000"
          class="w-24 rounded-lg border px-3 py-1.5 text-[13px] outline-none"
          :style="{
            backgroundColor: 'var(--bg-base)',
            borderColor: 'var(--border)',
            color: 'var(--text-primary)'
          }"
          @change="save"
        />
        <span class="text-[12px]" :style="{ color: 'var(--text-muted)' }">条</span>
        <UButton color="primary" variant="soft" :loading="saving" @click="save">保存</UButton>
      </div>
    </div>
  </div>
</template>
