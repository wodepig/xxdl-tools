<script setup lang="ts">
/**
 * 菜单栏显示配置：真源是 app_settings（settingsStore），写入统一走 workbench.setMenuLayout，
 * 与 pages/settings.vue 的两个 select 共用同一份数据，天然双向同步。
 */
import { ref } from 'vue'
import { useWorkbenchStore } from '../../../stores/workbenchStore'
import { useSettingsStore } from '../../../stores/settingsStore'
import { useToast } from '../../../composables/useToast'
import type {
  WorkbenchMenuPosition,
  WorkbenchMenuDensity
} from '../../../../../shared/types/workbench-menu'

type Choice<T> = { value: T; label: string; icon: string; desc: string }

const POSITIONS: Choice<WorkbenchMenuPosition>[] = [
  {
    value: 'left',
    label: '左侧侧栏',
    icon: 'i-heroicons-bars-3',
    desc: '经典竖向侧栏，占布局流，工具页自动收窄'
  },
  {
    value: 'top',
    label: '顶部横向',
    icon: 'i-heroicons-chevron-double-right',
    desc: '嵌入顶栏中间，与顶栏一体、不透明，内容区占满宽度'
  },
  {
    value: 'floating',
    label: '悬浮玻璃',
    icon: 'i-heroicons-sparkles',
    desc: '顶部毛玻璃横条，脱离布局流，工具页也常驻显示'
  }
]

const DENSITIES: Choice<WorkbenchMenuDensity>[] = [
  { value: 'detailed', label: '图标 + 文字', icon: 'i-heroicons-list-bullet', desc: '完整展示，信息最清晰' },
  { value: 'icons', label: '仅图标', icon: 'i-heroicons-square-2-stack', desc: '即「收起」，最省空间，悬停看名称' },
  { value: 'text', label: '仅文字', icon: 'i-heroicons-bars-3-bottom-left', desc: '纯文字导航，紧凑克制' }
]

const workbench = useWorkbenchStore()
const settings = useSettingsStore()
const { notify } = useToast()
const busy = ref(false)

async function apply(
  patch: { menuPosition?: WorkbenchMenuPosition; menuDensity?: WorkbenchMenuDensity }
): Promise<void> {
  if (busy.value) return
  busy.value = true
  const ok = await workbench.setMenuLayout(patch)
  busy.value = false
  notify(ok ? '显示配置已更新' : '保存失败', ok ? 'success' : 'error')
}

async function resetLayout(): Promise<void> {
  if (busy.value) return
  busy.value = true
  const ok = await workbench.setMenuLayout({ menuPosition: 'left', menuDensity: 'detailed' })
  busy.value = false
  notify(ok ? '已恢复默认显示配置' : '保存失败', ok ? 'success' : 'error')
}
</script>

<template>
  <div class="flex flex-col gap-5">
    <div>
      <div class="mb-2.5 flex items-center justify-between gap-2">
        <h3 class="text-[13px] font-semibold" :style="{ color: 'var(--text-primary)' }">显示位置</h3>
        <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">点击即生效</span>
      </div>
      <div class="grid grid-cols-3 gap-3">
        <button
          v-for="p in POSITIONS"
          :key="p.value"
          class="wb-choice"
          :class="{ 'wb-choice--active': settings.menuPosition.value === p.value }"
          :disabled="busy"
          @click="apply({ menuPosition: p.value })"
        >
          <div class="mb-2 flex items-center gap-2">
            <UIcon :name="p.icon" size="18" />
            <span class="text-[13px] font-semibold">{{ p.label }}</span>
          </div>
          <p class="text-[11px] leading-relaxed" :style="{ color: 'var(--text-muted)' }">{{ p.desc }}</p>
          <span
            v-if="settings.menuPosition.value === p.value"
            class="absolute right-2.5 top-2.5 text-[10px] font-medium"
            style="color: #818cf8"
          >
            当前
          </span>
        </button>
      </div>
    </div>

    <div class="border-t pt-4" :style="{ borderColor: 'var(--border)' }">
      <h3 class="mb-2.5 text-[13px] font-semibold" :style="{ color: 'var(--text-primary)' }">显示方式</h3>
      <div class="grid grid-cols-3 gap-3">
        <button
          v-for="d in DENSITIES"
          :key="d.value"
          class="wb-choice"
          :class="{ 'wb-choice--active': settings.menuDensity.value === d.value }"
          :disabled="busy"
          @click="apply({ menuDensity: d.value })"
        >
          <div class="mb-2 flex items-center gap-2">
            <UIcon :name="d.icon" size="18" />
            <span class="text-[13px] font-semibold">{{ d.label }}</span>
          </div>
          <p class="text-[11px] leading-relaxed" :style="{ color: 'var(--text-muted)' }">{{ d.desc }}</p>
          <span
            v-if="settings.menuDensity.value === d.value"
            class="absolute right-2.5 top-2.5 text-[10px] font-medium"
            style="color: #818cf8"
          >
            当前
          </span>
        </button>
      </div>
    </div>

    <div class="flex items-center justify-between gap-3 border-t pt-4" :style="{ borderColor: 'var(--border)' }">
      <p class="text-[11px] leading-relaxed" :style="{ color: 'var(--text-muted)' }">
        这里与「应用设置 → 菜单栏显示」是同一份配置（存于 workbench.db 的 app_settings）；
        「仅图标」等价于旧的「收起侧栏」。
      </p>
      <UButton
        icon="i-heroicons-arrow-uturn-left"
        color="neutral"
        variant="outline"
        :disabled="busy"
        @click="resetLayout"
      >
        恢复默认显示配置
      </UButton>
    </div>
  </div>
</template>

<style scoped>
.wb-choice {
  position: relative;
  display: flex;
  min-height: 96px;
  cursor: pointer;
  flex-direction: column;
  justify-content: flex-start;
  border-radius: 12px;
  border: 1px solid var(--border);
  background-color: var(--bg-base);
  color: var(--text-primary);
  padding: 14px;
  text-align: left;
  transition: background-color 0.15s, border-color 0.15s, box-shadow 0.15s;
}
.wb-choice:hover:not(:disabled) {
  background-color: var(--bg-card-hover);
}
.wb-choice:disabled {
  cursor: wait;
  opacity: 0.7;
}
.wb-choice--active {
  border-color: #6366f1;
  background-color: rgba(99, 102, 241, 0.1);
  box-shadow: 0 6px 18px rgba(99, 102, 241, 0.18);
}
.wb-choice--active:hover:not(:disabled) {
  background-color: rgba(99, 102, 241, 0.16);
}
</style>
