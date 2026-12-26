<script setup lang="ts">
/**
 * 项目与工作管理 —— 一级单入口。
 *
 * 页头筛选区（视图 chip + 项目列表/资料库 Tab）已取消，导航改由
 * 侧栏「项目」二级菜单（menu_items 表内置项）与顶栏面包屑承担。
 *
 * 页面状态全部以 URL query 为唯一真源，便于面包屑按当前目录生成、菜单高亮
 * 与浏览器前进后退一致：
 *   view = active | archived | trash   查询哪一类项目数据
 *   tab  = projects | assets          日常视图下的内容页
 *   project = <id>                    下钻到项目详情（清掉即返回列表）
 */
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { LocationQueryRaw } from 'vue-router'
import { useProjectStore } from '../../stores/projectStore'
import { useToast } from '../../composables/useToast'
import { usePageLifecycle } from '../../composables/layout/usePageLifecycle'
import type { ProjectView } from '../../../../shared/types/project'
import ProjectList from '../../components/project/ProjectList.vue'
import ProjectDetail from '../../components/project/ProjectDetail.vue'
import AssetLibrary from '../../components/project/AssetLibrary.vue'
import RecycleBin from '../../components/project/RecycleBin.vue'
import '../../assets/project.css'
import '../../assets/detail.css'

type TabKey = 'projects' | 'assets'

const route = useRoute()
const router = useRouter()
const store = useProjectStore()
const { notify } = useToast()

const view = computed<ProjectView>(() => {
  const v = route.query.view
  return v === 'archived' || v === 'trash' ? v : 'active'
})
const tab = computed<TabKey>(() => (route.query.tab === 'assets' ? 'assets' : 'projects'))
const projectId = computed<string | null>(() => {
  const p = route.query.project
  return typeof p === 'string' && p ? p : null
})
/** 回收站视图下不进入详情（列表本身已是回收站内容） */
const detailActive = computed(() => !!projectId.value && view.value !== 'trash')

let initialized = false

/**
 * 路由变化时同步 store：视图切换走 setView（内部按 view 重新查询），
 * 其余只同步选中项目。首次挂载必定 refresh 一次。
 */
async function syncFromRoute(forceRefresh = false): Promise<void> {
    if (store.view.value !== view.value) await store.setView(view.value)
    else if (!initialized || forceRefresh) await store.refresh()
    initialized = true

    if (store.error.value) {
      notify(store.error.value, 'error')
      return
    }

    const pid = projectId.value
    // 项目不在当前视图（例如已归档 / 已删除）：清掉 query，避免详情页一直空态
    if (pid && !store.projects.value.some((p) => p.id === pid)) {
      const q: LocationQueryRaw = { ...route.query }
      delete q.project
      await router.replace({ name: 'project', query: q })
      return
    }
    if (store.currentProjectId.value !== pid) await store.selectProject(pid)
}

watch(() => route.fullPath, () => void syncFromRoute(), { immediate: true })
usePageLifecycle({ onActivate: () => syncFromRoute(true) })

function openProject(id: string): void {
  const q: LocationQueryRaw = { ...route.query, project: id }
  delete q.tab
  void router.push({ name: 'project', query: q })
}

function backToList(): void {
  const q: LocationQueryRaw = { ...route.query }
  delete q.project
  void router.push({ name: 'project', query: q })
}
</script>

<template>
  <div class="flex h-full flex-col" :style="{ color: 'var(--ds-text)' }">
    <!-- 无页头：视图 / 内容页切换全部由侧栏二级菜单与顶栏可点击面包屑驱动 -->
    <div
      class="min-h-0 flex-1"
      :class="detailActive ? 'overflow-hidden' : 'overflow-y-auto px-7 pb-6 pt-5'"
    >
      <p v-if="store.loading.value && !store.projects.value.length" class="text-[13px] ds-muted">
        正在读取项目数据…
      </p>
      <RecycleBin v-else-if="view === 'trash'" />
      <ProjectDetail v-else-if="detailActive" :project-id="projectId" @back="backToList" />
      <ProjectList v-else-if="tab === 'projects'" @open="openProject" />
      <AssetLibrary v-else />
    </div>
  </div>
</template>
