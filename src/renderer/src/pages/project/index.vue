<script setup lang="ts">
/**
 * 项目与工作管理 —— 一级单入口，页内 Tab 切换。
 * 项目列表 / 项目详情 / 资料库共用一个路由，不新增二级路由。
 */
import { computed, onMounted, ref } from 'vue'
import { useProjectStore } from '../../stores/projectStore'
import { useToast } from '../../composables/useToast'
import type { ProjectView } from '../../../../shared/types/project'
import ProjectList from '../../components/project/ProjectList.vue'
import ProjectDetail from '../../components/project/ProjectDetail.vue'
import AssetLibrary from '../../components/project/AssetLibrary.vue'
import RecycleBin from '../../components/project/RecycleBin.vue'
import '../../assets/project.css'

type TabKey = 'projects' | 'detail' | 'assets' | 'trash'

const store = useProjectStore()
const { notify } = useToast()
const tab = ref<TabKey>('projects')

const viewEntries: { value: ProjectView; label: string }[] = [
  { value: 'active', label: '日常' },
  { value: 'archived', label: '归档' },
  { value: 'trash', label: '回收站' }
]

onMounted(async () => {
  await store.refresh()
  if (store.error.value) notify(store.error.value, 'error')
})

const tabItems = computed(() => [
  { key: 'projects' as const, label: '项目列表', icon: 'i-heroicons-squares-2x2', show: true },
  {
    key: 'detail' as const,
    label: store.currentProject.value ? `项目详情 · ${store.currentProject.value.name}` : '项目详情',
    icon: 'i-heroicons-folder-open',
    show: !!store.currentProject.value
  },
  { key: 'assets' as const, label: '资料库', icon: 'i-heroicons-bookmark-square', show: true },
  {
    key: 'trash' as const,
    label: '回收站',
    icon: 'i-heroicons-trash',
    show: store.view.value === 'trash'
  }
])

function switchTab(key: TabKey): void {
  tab.value = key
}

async function changeView(v: ProjectView): Promise<void> {
  await store.setView(v)
  tab.value = v === 'trash' ? 'trash' : 'projects'
  if (store.error.value) notify(store.error.value, 'error')
}

async function openProject(id: string): Promise<void> {
  await store.selectProject(id)
  tab.value = 'detail'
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

    <!-- 页内 Tab -->
    <div class="flex items-center gap-1 border-b px-7 py-2.5" :style="{ borderColor: 'var(--border)' }">
      <button
        v-for="item in tabItems.filter((i) => i.show)"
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

    <!-- 内容区 -->
    <div class="min-h-0 flex-1 overflow-y-auto px-7 py-6">
      <p v-if="store.loading.value && !store.projects.value.length" class="text-[13px]" :style="{ color: 'var(--text-muted)' }">
        正在读取项目数据…
      </p>
      <ProjectList v-else-if="tab === 'projects'" @open="openProject" />
      <ProjectDetail v-else-if="tab === 'detail'" @back="switchTab('projects')" />
      <AssetLibrary v-else-if="tab === 'assets'" />
      <RecycleBin v-else-if="tab === 'trash'" />
    </div>
  </div>
</template>
