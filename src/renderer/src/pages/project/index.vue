<script setup lang="ts">
/**
 * 项目与工作管理 —— 一级单入口，页内 Tab 切换。
 * 项目列表 / 项目详情 / 资料库共用一个路由，不新增二级路由。
 */
import { onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { useProjectStore } from '../../stores/projectStore'
import { useToast } from '../../composables/useToast'
import type { ProjectView } from '../../../../shared/types/project'
import ProjectList from '../../components/project/ProjectList.vue'
import ProjectDetail from '../../components/project/ProjectDetail.vue'
import AssetLibrary from '../../components/project/AssetLibrary.vue'
import RecycleBin from '../../components/project/RecycleBin.vue'
import '../../assets/project.css'

type TabKey = 'projects' | 'assets'

const route = useRoute()
const store = useProjectStore()
const { notify } = useToast()
const tab = ref<TabKey>('projects')
/** 详情页作为「下钻」状态，不占用 Tab，由面包屑返回 */
const detailActive = ref(false)

const viewEntries: { value: ProjectView; label: string }[] = [
  { value: 'active', label: '日常' },
  { value: 'archived', label: '归档' },
  { value: 'trash', label: '回收站' }
]

/**
 * 看板下钻：/projects?project=<id> 直接打开项目详情，?tab=assets 切到资料库。
 * 只在带 project 参数时强制回「日常」视图，避免影响用户手动保留的归档/回收站视图。
 */
onMounted(async () => {
  const pid = typeof route.query.project === 'string' ? route.query.project : null
  const tabQuery = typeof route.query.tab === 'string' ? route.query.tab : null
  if (pid && store.view.value !== 'active') await store.setView('active')
  await store.refresh()
  if (store.error.value) {
    notify(store.error.value, 'error')
    return
  }
  if (pid && store.projects.value.some((p) => p.id === pid)) {
    await openProject(pid)
  } else if (!pid && tabQuery === 'assets') {
    switchTab('assets')
  }
})

// Tab 固定两项：项目列表 / 资料库。回收站归入页头视图轴，详情改为下钻（不占位）。
const tabItems = [
  { key: 'projects' as const, label: '项目列表', icon: 'i-heroicons-squares-2x2' },
  { key: 'assets' as const, label: '资料库', icon: 'i-heroicons-bookmark-square' }
]

function switchTab(key: TabKey): void {
  tab.value = key
  detailActive.value = false
}

async function changeView(v: ProjectView): Promise<void> {
  await store.setView(v)
  detailActive.value = false
  tab.value = 'projects'
  if (store.error.value) notify(store.error.value, 'error')
}

async function openProject(id: string): Promise<void> {
  await store.selectProject(id)
  tab.value = 'projects'
  detailActive.value = true
}

function backToList(): void {
  detailActive.value = false
}
</script>

<template>
  <div class="flex h-full flex-col" :style="{ color: 'var(--text-primary)' }">
    <!-- 页头 -->
    <div class="flex flex-wrap items-end justify-between gap-3 border-b px-7 py-5" :style="{ borderColor: 'var(--border)' }">
      <div>
        <h1 class="text-[22px] font-bold">项目与工作管理</h1>
        <p class="mt-1 text-[12px]" :style="{ color: 'var(--text-muted)' }">
          项目组织、任务归类、工作项承载手写的主提示词。数据保存在工作台数据库，不自动生成任何内容。
        </p>
      </div>
      <div class="flex items-center gap-2">
        <span class="text-[12px]" :style="{ color: 'var(--text-muted)' }">视图</span>
        <button
          v-for="v in viewEntries"
          :key="v.value"
          class="pf-tab"
          :class="{ 'pf-tab-active': store.view.value === v.value }"
          @click="changeView(v.value)"
        >
          {{ v.label }}
        </button>
      </div>
    </div>

    <!-- 页内 Tab：固定两项；回收站视图下隐藏 -->
    <div
      v-if="store.view.value !== 'trash'"
      class="flex items-center gap-1 border-b px-7 py-2.5"
      :style="{ borderColor: 'var(--border)' }"
    >
      <button
        v-for="item in tabItems"
        :key="item.key"
        class="pf-tab flex items-center gap-1.5"
        :class="{ 'pf-tab-active': tab === item.key }"
        @click="switchTab(item.key)"
      >
        <UIcon :name="item.icon" :size="14" />
        {{ item.label }}
      </button>
      <span class="ml-auto text-[12px]" :style="{ color: 'var(--text-muted)' }">
        {{ store.projects.value.length }} 个项目 · {{ store.workItems.value.length }} 个工作项
      </span>
    </div>

    <!-- 面包屑已并入详情页顶部上下文条（见 ProjectDetail） -->

    <!-- 内容区：详情为固定框架三栏（overflow-hidden），其余视图整页滚动 -->
    <div
      class="min-h-0 flex-1"
      :class="detailActive && store.view.value !== 'trash' ? 'overflow-hidden' : 'overflow-y-auto px-7 py-6'"
    >
      <p v-if="store.loading.value && !store.projects.value.length" class="text-[13px]" :style="{ color: 'var(--text-muted)' }">
        正在读取项目数据…
      </p>
      <RecycleBin v-else-if="store.view.value === 'trash'" />
      <ProjectDetail v-else-if="detailActive" @back="backToList" />
      <ProjectList v-else-if="tab === 'projects'" @open="openProject" />
      <AssetLibrary v-else-if="tab === 'assets'" />
    </div>
  </div>
</template>
