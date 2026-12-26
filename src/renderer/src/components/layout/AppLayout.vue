<script setup lang="ts">
/**
 * 工作台应用外壳（DevDesk 风格）。
 *
 * - frame:false 后不再有系统标题栏，也不再渲染带「筱筱的工具箱」的应用顶栏；
 *   品牌块移进左侧栏，窗口拖拽区由细顶栏 / 悬浮条承载。
 * - 菜单位置仍以 app_settings.menuPosition 为唯一真源：
 *   left = 侧栏 + 细顶栏；top = 细顶栏内横向导航；floating = 悬浮玻璃条。
 * - 菜单 / 分类 / 固定工具的数据真源不变（workbenchStore + settingsStore）。
 * - 顶栏面包屑按当前目录生成（useBreadcrumbs），消息通知统一在右下角。
 */
import { computed, onBeforeUnmount, onMounted, provide, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useSettingsStore } from '../../stores/settingsStore'
import { useProjectStore } from '../../stores/projectStore'
import { useWorkbenchStore } from '../../stores/workbenchStore'
import { ipcClient } from '../../ipc/client'
import { useAppTheme } from '../../composables/layout/useAppTheme'
import { useSidebarState } from '../../composables/layout/useSidebarState'
import { useDataDirSetup } from '../../composables/layout/useDataDirSetup'
import { useToolNavigation } from '../../composables/layout/useToolNavigation'
import {
  createMenuPageMemory,
  MENU_PAGE_NAVIGATE
} from '../../composables/layout/menuPageMemory'
import { useBreadcrumbs } from '../../composables/layout/useBreadcrumbs'
import { useToast } from '../../composables/useToast'
import DeskSidebar from './DeskSidebar.vue'
import DeskTopBar from './DeskTopBar.vue'
import DeskFloatingBar from './DeskFloatingBar.vue'
import CornerProfileMenu from './CornerProfileMenu.vue'
import PageMemoryHost from './PageMemoryHost.vue'
import UpdateDialog from './UpdateDialog.vue'
import DataDirSetupDialog from './DataDirSetupDialog.vue'
import AppToast from '../common/AppToast.vue'
import MessagePanel from '../common/MessagePanel.vue'
import '../../assets/desk.css'

const route = useRoute()
const router = useRouter()
const settingsStore = useSettingsStore()
const projectStore = useProjectStore()
const workbenchStore = useWorkbenchStore()
useAppTheme()
const { density, collapsed, toggleCollapse, markKeepOpen } = useSidebarState()
const {
  visible: showDataSetup,
  defaultDir: defaultDataDir,
  close: closeDataSetup
} = useDataDirSetup()
const pageMemory = createMenuPageMemory(router, () => workbenchStore.visibleMenuItems.value)
const nav = useToolNavigation(markKeepOpen, pageMemory)
provide(MENU_PAGE_NAVIGATE, pageMemory.navigateMenu)
const { activeToolId } = nav
const { crumbs } = useBreadcrumbs()
const { toggleMessages } = useToast()

const activeCategory = computed(() =>
  typeof route.query.category === 'string' ? route.query.category : 'all'
)
const position = computed(() => settingsStore.menuPosition.value)
const leftSidebar = computed(() => position.value === 'left')
const topNav = computed(() => position.value === 'top')
const floating = computed(() => position.value === 'floating')

/**
 * 侧栏「固定任务」标题从 projectStore 派生。应用刚启动且用户还没进过项目/任务页时，
 * 单例 store 是空的，这里按需加载一次（幂等、不覆盖 view；各页面自己也会 refresh）。
 */
let pinnedTasksLoaded = false
watch(
  () => settingsStore.pinnedTasks.value.length,
  (n) => {
    if (!pinnedTasksLoaded && n > 0 && projectStore.tasks.value.length === 0) {
      pinnedTasksLoaded = true
      void projectStore.refresh()
    }
  },
  { immediate: true }
)
watch(
  [
    () => settingsStore.pinnedProjects.value.join('|'),
    () => projectStore.dataVersion.value
  ],
  () => void projectStore.refreshPinned([...settingsStore.pinnedProjects.value]),
  { immediate: true }
)

const menuProps = computed(() => ({
  density: density.value,
  activeCategory: activeCategory.value,
  pinnedToolIds: settingsStore.pinnedTools.value,
  pinnedTaskIds: settingsStore.pinnedTasks.value,
  pinnedProjectIds: settingsStore.pinnedProjects.value,
  activeToolId: activeToolId.value
}))
const barProps = computed(() => ({
  density: density.value,
  activeCategory: activeCategory.value,
  pinnedToolIds: settingsStore.pinnedTools.value,
  activeToolId: activeToolId.value
}))

/** 主进程 → 渲染层的导航事件（Windows 通知点击等） */
let offNavigate: (() => void) | null = null
onMounted(() => {
  offNavigate = ipcClient.on('app:navigate', (...args: unknown[]) => {
    const path = args[0]
    if (typeof path === 'string' && path.startsWith('/')) void router.push(path)
  })
})
onBeforeUnmount(() => {
  offNavigate?.()
  offNavigate = null
})
</script>

<template>
  <div class="ds-app">
    <!-- left：侧栏；top / floating 不渲染侧栏 -->
    <DeskSidebar
      v-if="leftSidebar"
      v-bind="menuProps"
      @navigate="(n, q, id) => nav.navigate(n, q, id)"
      @select-category="nav.selectCategory"
      @open-tool="nav.openTool"
      @unpin-tool="nav.unpinTool"
      @open-task="nav.openTask"
      @unpin-task="nav.unpinTask"
      @open-project="nav.openPinnedProject"
      @unpin-project="nav.unpinProject"
      @toggle-collapse="toggleCollapse"
    />

    <div class="ds-main">
      <DeskTopBar
        v-if="!floating"
        :crumbs="crumbs"
        :show-nav="topNav"
        v-bind="barProps"
        @navigate="(n, q, id) => nav.navigate(n, q, id)"
        @select-category="nav.selectCategory"
        @open-tool="nav.openTool"
        @unpin-tool="nav.unpinTool"
        @toggle-messages="toggleMessages"
      />

      <DeskFloatingBar
        v-if="floating"
        v-bind="barProps"
        @navigate="(n, q, id) => nav.navigate(n, q, id)"
        @select-category="nav.selectCategory"
        @open-tool="nav.openTool"
        @unpin-tool="nav.unpinTool"
        @toggle-messages="toggleMessages"
      />

      <CornerProfileMenu
        v-if="!leftSidebar"
        variant="corner"
        compact
        :collapsed="collapsed"
        @toggle-collapse="toggleCollapse"
      />

      <main class="ds-scroll" :class="{ floating }">
        <PageMemoryHost :memory="pageMemory" />
      </main>
    </div>

    <UpdateDialog />
    <DataDirSetupDialog
      :visible="showDataSetup"
      :default-dir="defaultDataDir"
      @close="closeDataSetup"
      @configured="closeDataSetup"
    />
    <AppToast />
    <MessagePanel />
  </div>
</template>
