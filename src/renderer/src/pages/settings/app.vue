<script setup lang="ts">
/** 应用设置：主题、数据目录、数据管理与版本信息。菜单 / 分类 / 布局在「设置」子菜单中维护。 */
import { ref, onMounted, onUnmounted } from 'vue'
import { useSettingsStore } from '../../stores/settingsStore'
import { useWorkbenchStore } from '../../stores/workbenchStore'
import { ipcClient } from '../../ipc/client'
import { useToast } from '../../composables/useToast'
import SettingsPageShell from '../../components/settings/SettingsPageShell.vue'

const settingsStore = useSettingsStore()
const workbench = useWorkbenchStore()
const { notify } = useToast()
const clearingData = ref(false)
const clearDone = ref(false)
const dataDir = ref('')
const changingDataDir = ref(false)
const backupBusy = ref<'create' | 'restore' | 'export' | null>(null)
const lastBackupPath = ref('')

async function handleBackup(): Promise<void> {
  if (backupBusy.value) return
  backupBusy.value = 'create'
  try {
    const res = await ipcClient.backup.create()
    if (res.ok && res.path) {
      lastBackupPath.value = res.path
      notify('数据库已备份')
    } else if (res.error && res.error !== '已取消') {
      notify(res.error, 'error')
    }
  } finally {
    backupBusy.value = null
  }
}

async function handleRestore(): Promise<void> {
  if (backupBusy.value) return
  backupBusy.value = 'restore'
  try {
    const res = await ipcClient.backup.restore()
    if (res.ok) notify('恢复完成，正在重新加载…')
    else if (res.error && res.error !== '已取消') notify(res.error, 'error')
  } finally {
    backupBusy.value = null
  }
}

async function handleExportJson(): Promise<void> {
  if (backupBusy.value) return
  backupBusy.value = 'export'
  try {
    const res = await ipcClient.backup.exportJson()
    if (res.ok && res.path) {
      lastBackupPath.value = res.path
      notify('JSON 已导出')
    } else if (res.error && res.error !== '已取消') {
      notify(res.error, 'error')
    }
  } finally {
    backupBusy.value = null
  }
}

const ipc = window.electron.ipcRenderer
const checkingUpdate = ref(false)
const updateMessage = ref('')

const themeItems = [
  { label: '暗色', value: 'dark' },
  { label: '亮色', value: 'light' },
  { label: '跟随系统', value: 'system' }
]

function saveTheme(theme: 'dark' | 'light' | 'system'): void {
  void settingsStore.setTheme(theme)
}

function resetSettings(): void {
  // settingsStore.reset() 统一写回 theme / pinnedTools / sidebarPinned /
  // menuPosition / menuDensity / sidebarCollapsed，不再重复发 IPC 造成覆盖
  void settingsStore.reset()
  notify('已重置所有设置')
}

function onTodoRemindersChange(e: Event): void {
  const checked = (e.target as HTMLInputElement).checked
  void settingsStore.setTodoReminders(checked)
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
  void loadDataDir()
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
  <SettingsPageShell
    title="应用设置"
    description="主题、数据目录、数据管理与版本信息。菜单项、工具分类和菜单栏显示请在「设置」下的子菜单中维护。"
    badge="应用级配置"
    narrow
  >
    <!-- 外观设置 -->
    <section>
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

    <!-- 数据存储目录 -->
    <section>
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

    <!-- 提醒 -->
    <section>
      <h2 class="text-base font-semibold mb-4 flex items-center gap-2" :style="{ color: 'var(--text-primary)' }">
        <UIcon name="i-heroicons-bell" class="w-5 h-5" />
        提醒
      </h2>
      <div class="rounded-xl p-5 border" :style="{
        backgroundColor: 'var(--bg-card)',
        borderColor: 'var(--border)'
      }">
        <div class="flex items-center justify-between gap-4">
          <div>
            <p class="text-sm font-medium" :style="{ color: 'var(--text-primary)' }">待办到期提醒</p>
            <p class="text-xs mt-1" :style="{ color: 'var(--text-secondary)' }">
              应用运行期间，到期当天 09:00 后发送 Windows 系统通知；已逾期的待办立即提醒，同一天只提醒一次。
              关闭应用后不会提醒。
            </p>
          </div>
          <label class="flex shrink-0 cursor-pointer items-center gap-2 text-sm" :style="{ color: 'var(--text-primary)' }">
            <input
              type="checkbox"
              :checked="settingsStore.todoReminders.value"
              @change="onTodoRemindersChange"
            />
            {{ settingsStore.todoReminders.value ? '已开启' : '已关闭' }}
          </label>
        </div>
      </div>
    </section>

    <!-- 数据管理 -->
    <section>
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
          「工具最大历史记录」请到「工具管理」页调整，菜单与分类请到「设置 → 菜单项管理 / 工具分类维护」，
          菜单栏显示请到「设置 → 菜单栏显示」。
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

    <!-- 数据备份 -->
    <section>
      <h2 class="text-base font-semibold mb-4 flex items-center gap-2" :style="{ color: 'var(--text-primary)' }">
        <UIcon name="i-heroicons-circle-stack" class="w-5 h-5" />
        数据备份
      </h2>
      <div class="rounded-xl p-5 border" :style="{
        backgroundColor: 'var(--bg-card)',
        borderColor: 'var(--border)'
      }">
        <p class="text-sm font-medium mb-1" :style="{ color: 'var(--text-primary)' }">备份与恢复</p>
        <p class="text-xs mb-4" :style="{ color: 'var(--text-secondary)' }">
          备份会生成一个完整的 SQLite 文件（含项目 / 任务 / 提示词 / 待办 / 线索 / 资料）。
          恢复会覆盖当前全部工作台数据，操作前会自动留一份 pre-restore 备份。
        </p>
        <div class="flex flex-wrap items-center gap-3">
          <UButton color="primary" variant="outline" :loading="backupBusy === 'create'" :disabled="!!backupBusy" @click="handleBackup">
            备份数据库
          </UButton>
          <UButton color="error" variant="outline" :loading="backupBusy === 'restore'" :disabled="!!backupBusy" @click="handleRestore">
            从备份恢复
          </UButton>
          <UButton color="neutral" variant="outline" :loading="backupBusy === 'export'" :disabled="!!backupBusy" @click="handleExportJson">
            导出 JSON
          </UButton>
        </div>
        <p v-if="lastBackupPath" class="mt-3 break-all text-[12px]" :style="{ color: 'var(--text-muted)' }">
          最近文件：{{ lastBackupPath }}
        </p>
      </div>
    </section>

    <!-- 关于 -->
    <section>
      <h2 class="text-base font-semibold mb-4 flex items-center gap-2" :style="{ color: 'var(--text-primary)' }">
        <UIcon name="i-heroicons-information-circle" class="w-5 h-5" />
        关于
      </h2>
      <div class="rounded-xl p-5 border text-sm" :style="{
        backgroundColor: 'var(--bg-card)',
        borderColor: 'var(--border)',
        color: 'var(--text-secondary)'
      }">
        <p>工作台 v1.0.11</p>
        <p class="mt-2">个人工作台 · 工具集合</p>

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

    <UButton color="error" variant="outline" @click="resetSettings">
      重置所有设置
    </UButton>
  </SettingsPageShell>
</template>
