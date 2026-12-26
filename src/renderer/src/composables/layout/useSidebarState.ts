import { computed, onMounted, onUnmounted, ref, type ComputedRef, type Ref } from 'vue'
import { useRouter } from 'vue-router'
import { useSettingsStore } from '../../stores/settingsStore'
import { resolveSidebarAfterNavigation } from './sidebarNavigation'
import type { WorkbenchMenuDensity } from '../../../../shared/types/workbench-menu'

/**
 * 侧栏折叠 / 固定 / 响应式宽度 / 进入工具页自动收起。
 *
 * 与旧版的差别：菜单栏密度的唯一真源是 app_settings.menuDensity，
 * 这里不再独立持久化 sidebarCollapsed（那会与密度互相覆盖）。
 * 窄屏与工具页的「收起」是临时态 narrow，不写库、不污染用户配置。
 */
export function useSidebarState(): {
  collapsed: ComputedRef<boolean>
  density: ComputedRef<WorkbenchMenuDensity>
  pinned: Ref<boolean>
  toggleCollapse: () => void
  togglePin: () => void
  markKeepOpen: () => void
} {
  const settingsStore = useSettingsStore()
  const router = useRouter()

  const narrow = ref(false)
  /** 用户主动点「展开」后置位，优先于窄屏 / 工具页的临时收窄，直到再次主动收起 */
  const userExpanded = ref(false)
  const pinned = settingsStore.sidebarPinned

  const collapsed = computed(() => {
    if (userExpanded.value) return false
    return settingsStore.menuDensity.value === 'icons' || narrow.value
  })
  /** 展开态绝不能是 icons：setMenuDensity 写库是异步的，这里兜住短暂窗口 */
  const density = computed(() => {
    if (collapsed.value) return 'icons' as const
    return settingsStore.menuDensity.value === 'icons'
      ? ('detailed' as const)
      : settingsStore.menuDensity.value
  })

  function checkWidth(): void {
    narrow.value = window.innerWidth < 1100
  }
  onMounted(() => {
    checkWidth()
    window.addEventListener('resize', checkWidth)
  })
  onUnmounted(() => {
    window.removeEventListener('resize', checkWidth)
  })

  /** 从侧栏固定面板打开工具时，保持侧栏展开便于连续切换 */
  let keepSidebarOnNextNavigation = false
  function markKeepOpen(): void {
    keepSidebarOnNextNavigation = true
  }

  const offAfterEach = router.afterEach((to, from) => {
    const decision = resolveSidebarAfterNavigation({
      fromName: from.name,
      toName: to.name,
      pinned: pinned.value,
      userExpanded: userExpanded.value,
      keepOpen: keepSidebarOnNextNavigation,
      viewportNarrow: window.innerWidth < 1100
    })
    if (decision.consumeKeepOpen) keepSidebarOnNextNavigation = false
    // 工具页临时收窄不写库；工具间切换保持原状，回工作台后按用户配置/视口恢复。
    if (decision.narrow !== null) narrow.value = decision.narrow
  })
  onUnmounted(() => offAfterEach())

  /**
   * 收起/展开：
   *  - 展开时清掉临时收窄态并置 userExpanded，保证窄屏/工具页也能真正展开；
   *    若配置密度仍是 icons（用户此前手动收起过），一并写回 detailed。
   *  - 收起时清 userExpanded，并写 icons 密度（沿用 detailed↔icons 快捷切换）。
   */
  function toggleCollapse(): void {
    if (collapsed.value) {
      narrow.value = false
      userExpanded.value = true
      if (settingsStore.menuDensity.value === 'icons') {
        void settingsStore.setMenuDensity('detailed')
      }
    } else {
      userExpanded.value = false
      void settingsStore.setMenuDensity('icons')
    }
  }
  function togglePin(): void {
    settingsStore.toggleSidebarPin()
  }

  return { collapsed, density, pinned, toggleCollapse, togglePin, markKeepOpen }
}
