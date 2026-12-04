<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { useSettingsStore } from '../stores/settingsStore'
import { useWorkbenchStore } from '../stores/workbenchStore'
import { ipcClient } from '../ipc/client'
import { useToast } from '../composables/useToast'
import type { WorkbenchMenuDensity, WorkbenchMenuPosition } from '../../../shared/types/workbench-menu'

const settingsStore = useSettingsStore()
const workbench = useWorkbenchStore()
const { notify } = useToast()
const clearingData = ref(false)
const clearDone = ref(false)
const dataDir = ref('')
const changingDataDir = ref(false)

const ipc = window.electron.ipcRenderer
const checkingUpdate = ref(false)
const updateMessage = ref('')

const themeItems = [
  { label: '暗色', value: 'dark' },
  { label: '亮色', value: 'light' },
  { label: '跟随系统', value: 'system' }
]

/** 菜单栏显示配置：与「工作台设置」页共用同一 app_settings 真源 */
const positionItems = [
  { label: '左侧侧栏', value: 'left' },
  { label: '顶部横向', value: 'top' },
  { label: '悬浮玻璃', value: 'floating' }
]
const densityItems = [
  { label: '图标 + 文字', value: 'detailed' },
  { label: '仅图标（收起）', value: 'icons' },
  { label: '仅文字', value: 'text' }
]

function saveTheme(theme: 'dark' | 'light' | 'system'): void {
  void settingsStore.setTheme(theme)
}

async function saveMenuPosition(value: string): Promise<void> {
  const ok = await workbench.setMenuLayout({ menuPosition: value as WorkbenchMenuPosition })
  notify(ok ? '菜单栏位置已更新' : '保存失败', ok ? 'success' : 'error')
}

async function saveMenuDensity(value: string): Promise<void> {
  const ok = await workbench.setMenuLayout({ menuDensity: value as WorkbenchMenuDensity })
  notify(ok ? '显示密度已更新' : '保存失败', ok ? 'success' : 'error')
}

function resetSettings(): void {
  // settingsStore.reset() 已统一写回 theme / pinnedTools / sidebarPinned /
  // menuPosition / menuDensity / sidebarCollapsed，不再重复发 IPC 造成覆盖
  void settingsStore.reset()
  notify('已重置所有设置')
}

async function handleClearAllToolData(): Promise<void> {
  clearingData.value = true
  clearDone.value = false
  try {
    // SQL 化后由主进程在单个事务里清空所有工具表，不再有顺序依赖
    const res = await ipcClient.clearAllToolData()
    if (!res.ok) {
      console.warn('Failed to clear tool data')
      notify('清空失败', 'error')
    } else {
      clearDone.value = true
      notify('已清空所有工具数据')
      setTimeout(() => { clearDone.value = false }, 3000)
    }
  } catch (e) {
    console.error('Failed to clear tool data:', e)
    notify('清空失败', 'error')
  } finally {
    clearingData.value = false
  }
}

async function handleCheckUpdate(): Promise<void> {
  if (checkingUpdate.value) return
  checkingUpdate.value = true
  updateMessage.value = ''
  await ipcClient.checkForUpdates()
}

async function loadDataDir(): Promise<void> {
  try {
    dataDir.value = await ipcClient.getDataDir()
  } catch (e) {
    console.error('Failed to load data dir:', e)
  }
}

async function handleChangeDataDir(): Promise<void> {
  if (changingDataDir.value) return
  changingDataDir.value = true
  try {
    const next = await ipcClient.chooseDataDir()
    if (next) {
      dataDir.value = next
      // 新库完全独立：强制重载菜单/分类、工具清单与应用设置，避免沿用旧库缓存
      await Promise.all([
        workbench.ensureMenusLoaded(true),
        workbench.refresh(),
        settingsStore.reloadSettings()
      ])
      notify(`数据目录已切换为：${next}`)
    }
  } catch (e) {
    console.error('Failed to choose data dir:', e)
    notify('切换数据目录失败', 'error')
  } finally {
    changingDataDir.value = false
  }
}

// 只有手动点击检查更新时，才展示结果提示
function applyUpdateResult(
  status: 'latest' | 'available' | 'error',
  version = ''
): void {
  if (!checkingUpdate.value) return
  checkingUpdate.value = false
  if (status === 'latest') {
    updateMessage.value = '当前已是最新版本'
  } else if (status === 'available') {
    updateMessage.value = `发现新版本 v${version}，请按右下角提示下载安装`
  } else {
    updateMessage.value = '检查更新失败，请稍后重试'
  }
}

onMounted(() => {
  loadDataDir()
  ipcClient.onUpdateNotAvailable(() => applyUpdateResult('latest'))
  ipcClient.onUpdateAvailable((info) => applyUpdateResult('available', info.version))
  ipcClient.onUpdateError(() => applyUpdateResult('error'))
})

onUnmounted(() => {
  ipc.removeAllListeners('update:not-available')
  ipc.removeAllListeners('update:available')
  ipc.removeAllListeners('update:error')
})
</script>

<template>
  <div class="p-7 overflow-y-auto h-full max-w-3xl" :style="{ color: 'var(--text-primary)' }">
    <h1 class="text-2xl font-bold mb-8" :style="{ color: 'var(--text-primary)' }">设置</h1>

    <!-- 外观设置 -->
    <section class="mb-8">
      <h2 class="text-base font-semibold mb-4 flex items-center gap-2" :style="{ color: 'var(--text-primary)' }">
        <UIcon name="i-heroicons-sun" class="w-5 h-5" />
        外观设置
      </h2>
      <div class="rounded-xl p-5 border" :style="{
        backgroundColor: 'var(--bg-card)',
        borderColor: 'var(--border)'
      }">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-sm font-medium" :style="{ color: 'var(--text-primary)' }">主题</p>
            <p class="text-xs mt-1" :style="{ color: 'var(--text-secondary)' }">选择应用的显示主题</p>
          </div>
          <USelectMenu
            :model-value="settingsStore.theme.value"
            :items="themeItems"
            value-key="value"
            class="w-36"
            @update:model-value="saveTheme"
          />
        </div>
      </div>
    </section>

    <!-- 菜单栏显示（工作台设置页也提供同一份配置，共用 app_settings 真源） -->
    <section class="mb-8">
      <h2 class="text-base font-semibold mb-4 flex items-center gap-2" :style="{ color: 'var(--text-primary)' }">
        <UIcon name="i-heroicons-bars-3" class="w-5 h-5" />
        菜单栏显示
      </h2>
      <div class="rounded-xl p-5 border space-y-4" :style="{
        backgroundColor: 'var(--bg-card)',
        borderColor: 'var(--border)'
      }">
        <div class="flex items-center justify-between gap-3">
          <div>
            <p class="text-sm font-medium" :style="{ color: 'var(--text-primary)' }">显示位置</p>
            <p class="text-xs mt-1" :style="{ color: 'var(--text-secondary)' }">
              左侧侧栏 / 顶部横向 / 悬浮玻璃；悬浮玻璃脱离布局流，工具页也常驻
            </p>
          </div>
          <select
            :value="settingsStore.menuPosition.value"
            class="h-9 w-40 shrink-0 cursor-pointer rounded-lg border px-2 text-sm outline-none"
            :style="{ backgroundColor: 'var(--bg-base)', borderColor: 'var(--border)', color: 'var(--text-primary)' }"
            @change="saveMenuPosition(($event.target as HTMLSelectElement).value)"
          >
            <option v-for="item in positionItems" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
        </div>
        <div class="flex items-center justify-between gap-3 border-t pt-4" :style="{ borderColor: 'var(--border)' }">
          <div>
            <p class="text-sm font-medium" :style="{ color: 'var(--text-primary)' }">显示方式</p>
            <p class="text-xs mt-1" :style="{ color: 'var(--text-secondary)' }">
              图标+文字 / 仅图标（即收起）/ 仅文字
            </p>
          </div>
          <select
            :value="settingsStore.menuDensity.value"
            class="h-9 w-40 shrink-0 cursor-pointer rounded-lg border px-2 text-sm outline-none"
            :style="{ backgroundColor: 'var(--bg-base)', borderColor: 'var(--border)', color: 'var(--text-primary)' }"
            @change="saveMenuDensity(($event.target as HTMLSelectElement).value)"
          >
            <option v-for="item in densityItems" :key="item.value" :value="item.value">{{ item.label }}</option>
          </select>
        </div>
        <p class="text-xs" :style="{ color: 'var(--text-muted)' }">
          菜单项与工具分类的增删、改名、排序、显隐维护在「工作台设置」页；这些配置都存在 workbench.db。
        </p>
      </div>
    </section>

    <!-- 数据存储目录 -->
    <section class="mb-8">
      <h2 class="text-base font-semibold mb-4 flex items-center gap-2" :style="{ color: 'var(--text-primary)' }">
        <UIcon name="i-heroicons-folder" class="w-5 h-5" />
        数据存储目录
      </h2>
      <div class="rounded-xl p-5 border" :style="{
        backgroundColor: 'var(--bg-card)',
        borderColor: 'var(--border)'
      }">
        <p class="text-sm font-medium mb-1" :style="{ color: 'var(--text-primary)' }">当前数据目录</p>
        <p class="text-xs mb-1" :style="{ color: 'var(--text-secondary)' }">
          结构化数据保存在该目录下的 <code class="font-mono">workbench.db</code>（SQLite），
          日志与导出文件也在同一目录；升级或重装不会丢失
        </p>
        <p class="text-xs mb-3" :style="{ color: 'var(--text-muted)' }">
          切换目录会使用新目录里的数据库重新初始化，工具启用状态、分类、菜单项与展示信息将恢复默认值。
        </p>
        <div
          class="flex items-center gap-2 mt-2 mb-4 rounded-lg border px-3 py-2 font-mono text-[13px] break-all"
          :style="{
            borderColor: 'var(--border)',
            backgroundColor: 'var(--bg-base)',
            color: 'var(--text-primary)'
          }"
        >
          <UIcon name="i-heroicons-folder-open" class="w-4 h-4 shrink-0" style="color: var(--text-muted)" />
          {{ dataDir || '…' }}
        </div>
        <UButton
          icon="i-heroicons-arrow-path"
          color="primary"
          variant="outline"
          :loading="changingDataDir"
          :disabled="changingDataDir"
          @click="handleChangeDataDir"
        >
          重新选择数据目录
        </UButton>
      </div>
    </section>

    <!-- 数据管理（只保留应用级操作；工作台配置已迁到工具管理页） -->
    <section class="mb-8">
      <h2 class="text-base font-semibold mb-4 flex items-center gap-2" :style="{ color: 'var(--text-primary)' }">
        <UIcon name="i-heroicons-trash" class="w-5 h-5" />
        数据管理
      </h2>
      <div class="rounded-xl p-5 border" :style="{
        backgroundColor: 'var(--bg-card)',
        borderColor: 'var(--border)'
      }">
        <p class="text-sm font-medium mb-1" :style="{ color: 'var(--text-primary)' }">清空工具数据</p>
        <p class="text-xs mb-4" :style="{ color: 'var(--text-secondary)' }">
          删除所有工具存储的历史记录和缓存数据。不影响工具启用状态、分类归属、菜单项、展示信息与工作台配置；
          「工具最大历史记录」等工作台设置请到「工具管理」页调整，菜单与分类维护请到「工作台设置」页。
        </p>
        <div class="flex items-center gap-3">
          <UButton
            color="error"
            variant="outline"
            :loading="clearingData"
            :disabled="clearingData"
            @click="handleClearAllToolData"
          >
            清空所有工具数据
          </UButton>
          <span v-if="clearDone" class="text-sm text-green-500">✓ 已清空</span>
        </div>
      </div>
    </section>

    <!-- 关于 -->
    <section class="mb-8">
      <h2 class="text-base font-semibold mb-4 flex items-center gap-2" :style="{ color: 'var(--text-primary)' }">
        <UIcon name="i-heroicons-information-circle" class="w-5 h-5" />
        关于
      </h2>
      <div class="rounded-xl p-5 border text-sm" :style="{
        backgroundColor: 'var(--bg-card)',
        borderColor: 'var(--border)',
        color: 'var(--text-secondary)'
      }">
        <p>筱筱的工具箱 v1.0.11</p>
        <p class="mt-2">个人工作台 · 工具集合</p>

        <!-- 检查更新 -->
        <div class="flex items-center justify-between mt-4 pt-4 border-t" :style="{ borderColor: 'var(--border)' }">
          <div>
            <p class="text-sm font-medium" :style="{ color: 'var(--text-primary)' }">检查更新</p>
            <p class="text-xs mt-1" :style="{ color: updateMessage.includes('失败') ? '#ef4444' : 'var(--text-muted)' }">
              {{ updateMessage || '手动检查是否有新版本' }}
            </p>
          </div>
          <UButton
            :loading="checkingUpdate"
            :disabled="checkingUpdate"
            @click="handleCheckUpdate"
          >
            检查更新
          </UButton>
        </div>
      </div>
    </section>

    <!-- 重置 -->
    <UButton color="error" variant="outline" @click="resetSettings">
      重置所有设置
    </UButton>
  </div>
</template>
