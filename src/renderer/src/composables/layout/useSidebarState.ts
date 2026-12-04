import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useSettingsStore } from '../../stores/settingsStore'

/**
 * 侧栏折叠 / 固定 / 响应式宽度 / 进入工具页自动收起。
 *
 * 与旧版的差别：菜单栏密度的唯一真源是 app_settings.menuDensity，
 * 这里不再独立持久化 sidebarCollapsed（那会与密度互相覆盖）。
 * 窄屏与工具页的「收起」是临时态 narrow，不写库、不污染用户配置。
 */
export function useSidebarState() {
  const settingsStore = useSettingsStore()
  const router = useRouter()

  const narrow = ref(false)
  const pinned = settingsStore.sidebarPinned

  const collapsed = computed(
    () => settingsStore.menuDensity.value === 'icons' || narrow.value
  )
  const density = computed(() =>
    collapsed.value ? ('icons' as const) : settingsStore.menuDensity.value
  )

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

  const offAfterEach = router.afterEach((to) => {
    if (keepSidebarOnNextNavigation) {
      keepSidebarOnNextNavigation = false
      return
    }
    // 工具页临时收窄；不写库，回到工作台后按用户配置恢复
    if (to.name === 'tool' && !pinned.value) narrow.value = true
    else narrow.value = window.innerWidth < 1100
  })
  onUnmounted(() => offAfterEach())

  /** 收起/展开 = 密度 detailed↔icons 的快捷切换（写库） */
  function toggleCollapse(): void {
    void settingsStore.toggleMenuCollapsed()
  }
  function togglePin(): void {
    settingsStore.toggleSidebarPin()
  }

  return { collapsed, density, pinned, toggleCollapse, togglePin, markKeepOpen }
}
