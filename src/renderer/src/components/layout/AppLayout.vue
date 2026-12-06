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
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useSettingsStore } from '../../stores/settingsStore'
import { useAppTheme } from '../../composables/layout/useAppTheme'
import { useSidebarState } from '../../composables/layout/useSidebarState'
import { useDataDirSetup } from '../../composables/layout/useDataDirSetup'
import { useToolNavigation } from '../../composables/layout/useToolNavigation'
import { useBreadcrumbs } from '../../composables/layout/useBreadcrumbs'
import { useToast } from '../../composables/useToast'
import DeskSidebar from './DeskSidebar.vue'
import DeskTopBar from './DeskTopBar.vue'
import DeskFloatingBar from './DeskFloatingBar.vue'
import UpdateDialog from './UpdateDialog.vue'
import DataDirSetupDialog from './DataDirSetupDialog.vue'
import AppToast from '../common/AppToast.vue'
import MessagePanel from '../common/MessagePanel.vue'
import '../../assets/desk.css'

const route = useRoute()
const settingsStore = useSettingsStore()
const { toggleTheme } = useAppTheme()
const { collapsed, pinned, toggleCollapse, togglePin, markKeepOpen } = useSidebarState()
const {
  visible: showDataSetup,
  defaultDir: defaultDataDir,
  close: closeDataSetup
} = useDataDirSetup()
const nav = useToolNavigation(markKeepOpen)
const { isToolPage, activeToolId } = nav
const { crumbs } = useBreadcrumbs()
const { toggleMessages } = useToast()

const activeCategory = computed(() =>
  typeof route.query.category === 'string' ? route.query.category : 'all'
)
const position = computed(() => settingsStore.menuPosition.value)
const density = computed(() => (collapsed.value ? 'icons' : settingsStore.menuDensity.value))
const leftSidebar = computed(() => position.value === 'left')
const topNav = computed(() => position.value === 'top')
const floating = computed(() => position.value === 'floating')

const menuProps = computed(() => ({
  density: density.value,
  isToolPage: isToolPage.value,
  activeCategory: activeCategory.value,
  pinnedToolIds: settingsStore.pinnedTools.value,
  activeToolId: activeToolId.value,
  pinned: pinned.value
}))
const barProps = computed(() => ({
  density: density.value,
  isToolPage: isToolPage.value,
  activeCategory: activeCategory.value,
  pinnedToolIds: settingsStore.pinnedTools.value,
  activeToolId: activeToolId.value
}))
</script>

<template>
  <div class="ds-app">
    <!-- left：侧栏；top / floating 不渲染侧栏 -->
    <DeskSidebar
      v-if="leftSidebar"
      v-bind="menuProps"
      @navigate="(n, q) => nav.navigate(n, q)"
      @select-category="nav.selectCategory"
      @open-tool="nav.openTool"
      @unpin-tool="nav.unpinTool"
      @toggle-current-pin="nav.toggleCurrentPin"
      @back="nav.back"
      @toggle-collapse="toggleCollapse"
      @toggle-pin="togglePin"
      @toggle-theme="toggleTheme"
    />

    <div class="ds-main">
      <DeskTopBar
        v-if="!floating"
        :crumbs="crumbs"
        :show-nav="topNav"
        v-bind="barProps"
        @navigate="(n, q) => nav.navigate(n, q)"
        @select-category="nav.selectCategory"
        @open-tool="nav.openTool"
        @unpin-tool="nav.unpinTool"
        @toggle-current-pin="nav.toggleCurrentPin"
        @back="nav.back"
        @toggle-theme="toggleTheme"
        @toggle-messages="toggleMessages"
      />

      <DeskFloatingBar
        v-if="floating"
        v-bind="barProps"
        @navigate="(n, q) => nav.navigate(n, q)"
        @select-category="nav.selectCategory"
        @open-tool="nav.openTool"
        @unpin-tool="nav.unpinTool"
        @toggle-current-pin="nav.toggleCurrentPin"
        @back="nav.back"
        @toggle-theme="toggleTheme"
        @toggle-messages="toggleMessages"
      />

      <main class="ds-scroll" :class="{ floating }">
        <router-view />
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
