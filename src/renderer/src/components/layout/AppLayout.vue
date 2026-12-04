<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useSettingsStore } from '../../stores/settingsStore'
import { useAppTheme } from '../../composables/layout/useAppTheme'
import { useSidebarState } from '../../composables/layout/useSidebarState'
import { useDataDirSetup } from '../../composables/layout/useDataDirSetup'
import { useToolNavigation } from '../../composables/layout/useToolNavigation'
import AppTopBar from './AppTopBar.vue'
import WorkbenchMenuBar from './WorkbenchMenuBar.vue'
import FloatingMenuBar from './FloatingMenuBar.vue'
import UpdateDialog from './UpdateDialog.vue'
import DataDirSetupDialog from './DataDirSetupDialog.vue'
import AppToast from '../common/AppToast.vue'

console.log('[AppLayout.vue] Script setup executing')

const route = useRoute()
const settingsStore = useSettingsStore()

// 7 类职责拆到 composables/layout/*，本文件只做装配
const { toggleTheme } = useAppTheme()
const { collapsed, pinned, toggleCollapse, togglePin, markKeepOpen } = useSidebarState()
const {
  visible: showDataSetup,
  defaultDir: defaultDataDir,
  close: closeDataSetup
} = useDataDirSetup()
const nav = useToolNavigation(markKeepOpen)
const { isToolPage, activeToolId } = nav

const activeCategory = computed(() =>
  typeof route.query.category === 'string' ? route.query.category : 'all'
)

/** 菜单栏位置 / 密度的渲染真源是 app_settings（settingsStore） */
const position = computed(() => settingsStore.menuPosition.value)
const density = computed(() => (collapsed.value ? 'icons' : settingsStore.menuDensity.value))
const floating = computed(() => position.value === 'floating')

const menuBarProps = computed(() => ({
  density: density.value,
  isToolPage: isToolPage.value,
  activeCategory: activeCategory.value,
  pinnedToolIds: settingsStore.pinnedTools.value,
  activeToolId: activeToolId.value,
  pinned: pinned.value
}))

/** FloatingMenuBar 没有 variant / pinned，单独挑出来避免多余 attrs 落到根元素 */
const floatingBarProps = computed(() => ({
  density: density.value,
  isToolPage: isToolPage.value,
  activeCategory: activeCategory.value,
  pinnedToolIds: settingsStore.pinnedTools.value,
  activeToolId: activeToolId.value
}))
</script>

<template>
  <div
    class="relative flex h-screen w-screen flex-col overflow-hidden"
    :style="{ backgroundColor: 'var(--bg-base)' }"
  >
    <!--
      left / top：顶栏 +（可选）占布局流的菜单栏；
      floating：不渲染顶栏，改由脱离布局流的毛玻璃悬浮条承载，工具页也常驻。
    -->
    <AppTopBar
      v-if="!floating && (!isToolPage || position === 'top')"
      @open-settings="nav.openSettings"
      @toggle-theme="toggleTheme"
    >
      <template v-if="position === 'top'" #menu>
        <WorkbenchMenuBar
          v-bind="menuBarProps"
          variant="top"
          @navigate="nav.navigate"
          @select-category="nav.selectCategory"
          @open-tool="nav.openTool"
          @unpin-tool="nav.unpinTool"
          @toggle-current-pin="nav.toggleCurrentPin"
          @back="nav.back"
          @toggle-collapse="toggleCollapse"
          @toggle-pin="togglePin"
        />
      </template>
    </AppTopBar>

    <FloatingMenuBar
      v-if="floating"
      v-bind="floatingBarProps"
      @navigate="nav.navigate"
      @select-category="nav.selectCategory"
      @open-tool="nav.openTool"
      @unpin-tool="nav.unpinTool"
      @toggle-current-pin="nav.toggleCurrentPin"
      @back="nav.back"
      @toggle-theme="toggleTheme"
      @open-settings="nav.openSettings"
    />

    <div class="flex min-h-0 flex-1 overflow-hidden" :class="floating ? 'pt-20' : ''">
      <WorkbenchMenuBar
        v-if="position === 'left'"
        v-bind="menuBarProps"
        variant="left"
        @navigate="nav.navigate"
        @select-category="nav.selectCategory"
        @open-tool="nav.openTool"
        @unpin-tool="nav.unpinTool"
        @toggle-current-pin="nav.toggleCurrentPin"
        @back="nav.back"
        @toggle-collapse="toggleCollapse"
        @toggle-pin="togglePin"
      />
      <main class="min-w-0 flex-1 overflow-auto" :style="{ backgroundColor: 'var(--bg-base)' }">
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
  </div>
</template>
