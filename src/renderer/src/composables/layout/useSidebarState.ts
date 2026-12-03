import { onMounted, onUnmounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ipcClient } from '../../ipc/client'
import { useSettingsStore } from '../../stores/settingsStore'

/** 侧栏折叠 / 固定 / 响应式宽度 / 进入工具页自动收起，从 AppLayout.vue 抽出 */
export function useSidebarState() {
  const settingsStore = useSettingsStore()
  const router = useRouter()

  // 直接用 store 里的 ref，避免「本地 ref ↔ store」双向同步漂移
  const collapsed = settingsStore.sidebarCollapsed
  const pinned = settingsStore.sidebarPinned

  watch(collapsed, (v) => {
    void ipcClient.setSettings({ sidebarCollapsed: v })
  })
  watch(pinned, (v) => {
    void ipcClient.setSettings({ sidebarPinned: v })
  })

  function checkWidth(): void {
    if (window.innerWidth < 1100) collapsed.value = true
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
    if (to.name === 'tool' && !pinned.value) collapsed.value = true
  })
  // 顺手修复原来的 afterEach 未退订泄漏
  onUnmounted(() => offAfterEach())

  function toggleCollapse(): void {
    collapsed.value = !collapsed.value
    if (!collapsed.value) pinned.value = false
  }
  function togglePin(): void {
    pinned.value = !pinned.value
  }

  return { collapsed, pinned, toggleCollapse, togglePin, markKeepOpen }
}
