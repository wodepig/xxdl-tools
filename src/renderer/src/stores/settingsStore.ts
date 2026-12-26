import { ref, watch } from 'vue'
import { ipcClient } from '../ipc/client'
import type {
  WorkbenchMenuDensity,
  WorkbenchMenuPosition
} from '../../../shared/types/workbench-menu'
import { DEFAULT_USER_PROFILE, SURFACE_TONES } from '../../../shared/types/settings'
import type { SurfaceTone, UserProfile } from '../../../shared/types/settings'
import { usePinnedAliases } from '../utils/pinnedAliases'

/**
 * 应用设置单例 store（项目无 Pinia）。
 *
 * 菜单栏显示配置的唯一真源是 menuPosition / menuDensity，
 * 落在 workbench_config.app_settings；旧字段 sidebarCollapsed 只作双向兼容派生：
 *  - 读取时：无 menuDensity 时用 sidebarCollapsed 推导；有则派生回 sidebarCollapsed。
 *  - 写入时：改密度统一走 setMenuDensity()，自动同步 sidebarCollapsed。
 * 所有 setter 共用同一个 saveSettings()，避免多处 watch 并发覆盖。
 */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function useSettingsStoreInternal() {
  /** 工作台样式以浅色为默认；用户切换后随 app_settings 落盘 */
  const theme = ref<'dark' | 'light' | 'system'>('light')
  /** 左下角个人资料 */
  const profile = ref<UserProfile>({ ...DEFAULT_USER_PROFILE })
  /** 强调色；null = 主题默认 */
  const accentColor = ref<string | null>(null)
  /** 表面色调 */
  const surfaceTone = ref<SurfaceTone>('neutral')
  const sidebarCollapsed = ref(false)
  const sidebarPinned = ref(false)
  const menuPosition = ref<WorkbenchMenuPosition>('left')
  const menuDensity = ref<WorkbenchMenuDensity>('detailed')
  /** 菜单栏「工具分类」区块的总开关；缺失时按默认开启 */
  const showToolCategories = ref(true)
  /** 待办到期 Windows 通知；缺失时按默认开启 */
  const todoReminders = ref(true)
  /** 已固定的工具 id 列表（按固定顺序排列，新固定的追加到末尾） */
  const pinnedTools = ref<string[]>([])
  /** 已固定的任务 id 列表（左侧「任务」菜单下的快捷入口） */
  const pinnedTasks = ref<string[]>([])
  /** 已固定的项目 id 列表（左侧「已固定项目」分区的快捷入口） */
  const pinnedProjects = ref<string[]>([])
  const loaded = ref(false)

  let loadPromise: Promise<void> | null = null

  async function loadSettings(): Promise<void> {
    console.log('[settingsStore] loadSettings start, loaded:', loaded.value)
    if (loaded.value) return
    if (loadPromise) return loadPromise
    loadPromise = (async () => {
      try {
        const settings = await ipcClient.getSettings()
        console.log('[settingsStore] Settings loaded from IPC:', settings)
        theme.value = settings.theme
        profile.value = { ...DEFAULT_USER_PROFILE, ...(settings.profile ?? {}) }
        accentColor.value = settings.accentColor ?? null
        surfaceTone.value = SURFACE_TONES.includes(settings.surfaceTone)
          ? settings.surfaceTone
          : 'neutral'
        // 新字段优先；老数据缺 menuDensity 时按旧 sidebarCollapsed 映射
        menuPosition.value = settings.menuPosition ?? 'left'
        menuDensity.value =
          settings.menuDensity ?? (settings.sidebarCollapsed ? 'icons' : 'detailed')
        sidebarCollapsed.value = menuDensity.value === 'icons'
        sidebarPinned.value = settings.sidebarPinned ?? false
        showToolCategories.value = settings.showToolCategories !== false
        todoReminders.value = settings.todoReminders !== false
        pinnedTools.value = Array.isArray(settings.pinnedTools) ? [...settings.pinnedTools] : []
        pinnedTasks.value = Array.isArray(settings.pinnedTasks) ? [...settings.pinnedTasks] : []
        pinnedProjects.value = Array.isArray(settings.pinnedProjects)
          ? [...settings.pinnedProjects]
          : []
        loaded.value = true
        console.log('[settingsStore] Settings applied, theme:', theme.value)
      } catch (err) {
        console.error('[settingsStore] Failed to load settings:', err)
      }
    })()
    return loadPromise
  }

  /** 切换数据目录后强制重读（新库的 app_settings 与旧库不同） */
  async function reloadSettings(): Promise<void> {
    loadPromise = null
    loaded.value = false
    return loadSettings()
  }

  /** 统一持久化：一次写入全部字段，避免多处 partial 写互相覆盖 */
  async function saveSettings(): Promise<void> {
    if (!loaded.value) {
      await loadSettings()
    }
    try {
      await ipcClient.setSettings({
        theme: theme.value,
        profile: { ...profile.value },
        accentColor: accentColor.value,
        surfaceTone: surfaceTone.value,
        sidebarCollapsed: sidebarCollapsed.value,
        sidebarPinned: sidebarPinned.value,
        menuPosition: menuPosition.value,
        menuDensity: menuDensity.value,
        showToolCategories: showToolCategories.value,
        todoReminders: todoReminders.value,
        pinnedTools: [...pinnedTools.value],
        pinnedTasks: [...pinnedTasks.value],
        pinnedProjects: [...pinnedProjects.value]
      })
    } catch (err) {
      console.error('[settingsStore] Failed to save settings:', err)
    }
  }

  function isToolPinned(toolId: string): boolean {
    return pinnedTools.value.includes(toolId)
  }

  /** 固定/取消固定单个工具；新固定的追加到末尾，侧边栏面板自然往下增长 */
  async function toggleToolPinned(toolId: string): Promise<void> {
    if (!toolId) return
    const idx = pinnedTools.value.indexOf(toolId)
    if (idx >= 0) {
      pinnedTools.value.splice(idx, 1)
      usePinnedAliases().removeAlias('tool', toolId)
    } else pinnedTools.value.push(toolId)
    await saveSettings()
  }

  function isTaskPinned(taskId: string): boolean {
    return pinnedTasks.value.includes(taskId)
  }

  /** 固定/取消固定单个任务；同样按固定顺序追加，供左侧「任务」菜单展示 */
  async function toggleTaskPinned(taskId: string): Promise<void> {
    if (!taskId) return
    const idx = pinnedTasks.value.indexOf(taskId)
    if (idx >= 0) {
      pinnedTasks.value.splice(idx, 1)
      usePinnedAliases().removeAlias('task', taskId)
    } else pinnedTasks.value.push(taskId)
    await saveSettings()
  }

  function isProjectPinned(projectId: string): boolean {
    return pinnedProjects.value.includes(projectId)
  }

  /** 固定/取消固定单个项目；同样按固定顺序追加，供左侧「已固定项目」展示 */
  async function toggleProjectPinned(projectId: string): Promise<void> {
    if (!projectId) return
    const idx = pinnedProjects.value.indexOf(projectId)
    if (idx >= 0) {
      pinnedProjects.value.splice(idx, 1)
      usePinnedAliases().removeAlias('project', projectId)
    } else pinnedProjects.value.push(projectId)
    await saveSettings()
  }

  async function setTheme(next: 'dark' | 'light' | 'system'): Promise<void> {
    theme.value = next
    await saveSettings()
  }

  async function toggleTheme(): Promise<void> {
    const next: Record<string, 'dark' | 'light' | 'system'> = {
      dark: 'light',
      light: 'system',
      system: 'dark'
    }
    await setTheme(next[theme.value])
  }

  // ——— 菜单栏布局统一 setter（唯一写入口）———

  async function setMenuDensity(density: WorkbenchMenuDensity): Promise<void> {
    menuDensity.value = density
    sidebarCollapsed.value = density === 'icons'
    await saveSettings()
  }

  async function setMenuPosition(position: WorkbenchMenuPosition): Promise<void> {
    menuPosition.value = position
    await saveSettings()
  }

  /** 工具分类区块总开关：关闭后三种菜单栏位置的分类区都隐藏 */
  async function setShowToolCategories(next: boolean): Promise<void> {
    showToolCategories.value = next
    await saveSettings()
  }

  /** 待办到期提醒开关：关闭后主进程不再发 Windows 通知 */
  async function setTodoReminders(next: boolean): Promise<void> {
    todoReminders.value = next
    await saveSettings()
  }

  // ——— 个人资料 / 主题配色 ———

  async function setProfile(next: UserProfile): Promise<void> {
    profile.value = { ...next }
    await saveSettings()
  }

  async function setAccentColor(next: string | null): Promise<void> {
    accentColor.value = next
    await saveSettings()
  }

  async function setSurfaceTone(next: SurfaceTone): Promise<void> {
    surfaceTone.value = next
    await saveSettings()
  }

  /** 只重置主题模式 / 强调色 / 表面色调，保留个人资料 */
  async function resetAppearance(): Promise<void> {
    theme.value = 'light'
    accentColor.value = null
    surfaceTone.value = 'neutral'
    await saveSettings()
  }

  /** 收起/展开快捷切换：detailed ↔ icons；text 态收起进 icons、再展开回 detailed */
  async function toggleMenuCollapsed(): Promise<void> {
    const next: WorkbenchMenuDensity = menuDensity.value === 'icons' ? 'detailed' : 'icons'
    await setMenuDensity(next)
  }

  // 兼容旧调用点：直接改 sidebarCollapsed 也要同步到 menuDensity
  watch(sidebarCollapsed, (v) => {
    if (v && menuDensity.value !== 'icons') menuDensity.value = 'icons'
    else if (!v && menuDensity.value === 'icons') menuDensity.value = 'detailed'
  })

  function toggleSidebarPin(): void {
    sidebarPinned.value = !sidebarPinned.value
    void saveSettings()
  }

  async function reset(): Promise<void> {
    theme.value = 'light'
    accentColor.value = null
    surfaceTone.value = 'neutral'
    sidebarPinned.value = false
    menuPosition.value = 'left'
    menuDensity.value = 'detailed'
    sidebarCollapsed.value = false
    showToolCategories.value = true
    todoReminders.value = true
    pinnedTools.value = []
    pinnedTasks.value = []
    pinnedProjects.value = []
    usePinnedAliases().clearAliases()
    await saveSettings()
  }

  return {
    theme,
    profile,
    accentColor,
    surfaceTone,
    sidebarCollapsed,
    sidebarPinned,
    menuPosition,
    menuDensity,
    showToolCategories,
    todoReminders,
    pinnedTools,
    pinnedTasks,
    pinnedProjects,
    loaded,
    loadSettings,
    reloadSettings,
    setTheme,
    toggleTheme,
    toggleSidebarPin,
    setMenuDensity,
    setMenuPosition,
    setShowToolCategories,
    setTodoReminders,
    setProfile,
    setAccentColor,
    setSurfaceTone,
    resetAppearance,
    toggleMenuCollapsed,
    isToolPinned,
    toggleToolPinned,
    isTaskPinned,
    toggleTaskPinned,
    isProjectPinned,
    toggleProjectPinned,
    reset
  }
}

// 单例模式导出
let instance: ReturnType<typeof useSettingsStoreInternal> | null = null
export function useSettingsStore(): ReturnType<typeof useSettingsStoreInternal> {
  if (!instance) {
    console.log('[settingsStore] Creating singleton instance')
    instance = useSettingsStoreInternal()
    // 首次创建时自动从磁盘加载设置
    instance.loadSettings()
  }
  return instance
}
