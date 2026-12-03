<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { ipcClient } from '../../ipc/client'
import { useSettingsStore } from '../../stores/settingsStore'
import { useAppTheme } from '../../composables/layout/useAppTheme'
import { useSidebarState } from '../../composables/layout/useSidebarState'
import { useDataDirSetup } from '../../composables/layout/useDataDirSetup'
import { useToolNavigation } from '../../composables/layout/useToolNavigation'
import AppTopBar from './AppTopBar.vue'
import AppSidebar from './AppSidebar.vue'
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
</script>

<template>
  <div class="flex h-screen w-screen flex-col overflow-hidden" :style="{ backgroundColor: 'var(--bg-base)' }">
    <AppTopBar
      v-if="!isToolPage"
      @open-settings="nav.openSettings"
      @toggle-theme="toggleTheme"
      @minimize="ipcClient.minimize()"
      @maximize="ipcClient.maximize()"
      @close="ipcClient.close()"
    />
    <div class="flex flex-1 overflow-hidden">
      <AppSidebar
        :collapsed="collapsed"
        :pinned="pinned"
        :active-category="activeCategory"
        :is-tool-page="isToolPage"
        :pinned-tool-ids="settingsStore.pinnedTools.value"
        :active-tool-id="activeToolId"
        @select="nav.selectCategory"
        @navigate="nav.navigate"
        @open-tool="nav.openTool"
        @unpin-tool="nav.unpinTool"
        @toggle-current-pin="nav.toggleCurrentPin"
        @back="nav.back"
        @minimize="ipcClient.minimize()"
        @maximize="ipcClient.maximize()"
        @close="ipcClient.close()"
        @toggle-collapse="toggleCollapse"
        @toggle-pin="togglePin"
      />
      <main class="flex-1 overflow-auto" :style="{ backgroundColor: 'var(--bg-base)' }">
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
