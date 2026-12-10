<script setup lang="ts">
/* global __APP_VERSION__ */
/**
 * 工作台左侧栏：品牌块 + 导航内容。
 * 不再显示「筱筱的工具箱」应用名，改为工作台品牌（</> + 工作台 + workspace）。
 */
import { computed, ref, watch } from 'vue'
import DeskMenuContent from './DeskMenuContent.vue'
import { useSettingsStore } from '../../stores/settingsStore'
import { useUpdateCheck } from '../../composables/layout/useUpdateCheck'
import type { WorkbenchMenuDensity } from '../../../../shared/types/workbench-menu'

interface Props {
  density?: WorkbenchMenuDensity
  isToolPage?: boolean
  activeCategory?: string
  pinnedToolIds?: string[]
  pinnedTaskIds?: string[]
  activeToolId?: string
  pinned?: boolean
}
const props = withDefaults(defineProps<Props>(), {
  density: 'detailed',
  isToolPage: false,
  activeCategory: 'all',
  pinnedToolIds: () => [],
  pinnedTaskIds: () => [],
  activeToolId: '',
  pinned: false
})

const emit = defineEmits<{
  navigate: [routeName: string, query?: Record<string, string>]
  selectCategory: [category: string]
  openTool: [toolId: string]
  unpinTool: [toolId: string]
  openTask: [taskId: string]
  unpinTask: [taskId: string]
  toggleCurrentPin: []
  back: []
  toggleCollapse: []
  togglePin: []
  toggleTheme: []
}>()

const collapsed = computed(() => props.density === 'icons')

const settingsStore = useSettingsStore()
const { checking: updateChecking, check: checkUpdate } = useUpdateCheck()
const profile = computed(() => settingsStore.profile.value)
const workspaceName = computed(() => profile.value.workspaceName || '工作台')
const workspaceAvatar = computed(() => profile.value.workspaceAvatar)
const appVersion = __APP_VERSION__
const workspaceAvatarBroken = ref(false)
watch(workspaceAvatar, () => {
  workspaceAvatarBroken.value = false
})
</script>

<template>
  <aside class="ds-side" :class="{ collapsed }">
    <div class="ds-brand">
      <div class="ds-brand-logo" :class="{ 'has-image': !!workspaceAvatar && !workspaceAvatarBroken }">
        <img
          v-if="workspaceAvatar && !workspaceAvatarBroken"
          :src="workspaceAvatar"
          alt="工作台头像"
          @error="workspaceAvatarBroken = true"
        />
        <span v-else>&lt;/&gt;</span>
      </div>
      <div v-if="!collapsed" class="min-w-0">
        <div class="ds-brand-name" :title="workspaceName">{{ workspaceName }}</div>
        <button
          class="ds-brand-sub"
          type="button"
          :disabled="updateChecking"
          :title="updateChecking ? '正在检查更新…' : `检查更新，当前版本 v${appVersion}`"
          :aria-label="`检查更新，当前版本 v${appVersion}`"
          @click="checkUpdate"
        >
          <span v-if="updateChecking">v{{ appVersion }} · 检查中…</span>
          <span v-else>v{{ appVersion }} · workspace</span>
        </button>
      </div>
    </div>

    <DeskMenuContent
      orientation="vertical"
      :density="density"
      :is-tool-page="isToolPage"
      :active-category="activeCategory"
      :pinned-tool-ids="pinnedToolIds"
      :pinned-task-ids="pinnedTaskIds"
      :active-tool-id="activeToolId"
      :pinned="pinned"
      @navigate="(n, q) => emit('navigate', n, q)"
      @select-category="emit('selectCategory', $event)"
      @open-tool="emit('openTool', $event)"
      @unpin-tool="emit('unpinTool', $event)"
      @open-task="emit('openTask', $event)"
      @unpin-task="emit('unpinTask', $event)"
      @toggle-current-pin="emit('toggleCurrentPin')"
      @back="emit('back')"
      @toggle-collapse="emit('toggleCollapse')"
      @toggle-pin="emit('togglePin')"
      @toggle-theme="emit('toggleTheme')"
    />
  </aside>
</template>
