<script setup lang="ts">
/**
 * 「任务」一级菜单：只呈现未绑定项目（project_id IS NULL）的任务与工作项。
 *
 * 与项目详情共用 ProjectDetail 的 unbound 模式（projectId=null），任务 / 工作项的
 * CRUD、主提示词、快捷短语、@ 提及、重要变更都复用同一套组件与 projectStore，
 * 不新增 IPC、不新增表。视图固定为 active；回收站沿用全库统一的 RecycleBin。
 */
import { computed, onMounted, ref } from 'vue'
import { useProjectStore } from '../../stores/projectStore'
import { useToast } from '../../composables/useToast'
import ProjectDetail from '../../components/project/ProjectDetail.vue'
import RecycleBin from '../../components/project/RecycleBin.vue'
import '../../assets/project.css'

const store = useProjectStore()
const { notify } = useToast()
const showRecycle = ref(false)

const taskCount = computed(() => store.tasks.value.filter((t) => t.projectId === null).length)
const itemCount = computed(() => store.workItems.value.filter((w) => w.projectId === null).length)

onMounted(async () => {
  // store.view 是全局单轴：从项目页的归档 / 回收站切回来时复位到日常视图
  if (store.view.value !== 'active') await store.setView('active')
  else await store.refresh()
  if (store.error.value) notify(store.error.value, 'error')
})

async function toggleRecycle(): Promise<void> {
  showRecycle.value = !showRecycle.value
  await store.setView(showRecycle.value ? 'trash' : 'active')
  if (store.error.value) notify(store.error.value, 'error')
}
</script>

<template>
  <div class="flex h-full flex-col" :style="{ color: 'var(--text-primary)' }">
    <!-- 页头 -->
    <div class="flex flex-wrap items-end justify-between gap-3 border-b px-7 py-5" :style="{ borderColor: 'var(--border)' }">
      <div>
        <h1 class="text-[22px] font-bold">任务</h1>
        <p class="mt-1 text-[12px]" :style="{ color: 'var(--text-muted)' }">
          不属于任何项目的任务与工作项；主提示词手写，复制时原样输出，不自动组装。
        </p>
      </div>
      <div class="flex items-center gap-2">
        <span class="text-[12px]" :style="{ color: 'var(--text-muted)' }">
          {{ taskCount }} 个独立任务 · {{ itemCount }} 个独立工作项
        </span>
        <button
          class="pf-tab !py-1.5 !text-[12px]"
          :class="{ 'pf-tab-active': showRecycle }"
          @click="toggleRecycle"
        >
          {{ showRecycle ? '返回任务' : '回收站' }}
        </button>
      </div>
    </div>

    <p
      v-if="store.loading.value && !store.workItems.value.length"
      class="px-7 py-6 text-[13px]"
      :style="{ color: 'var(--text-muted)' }"
    >
      正在读取任务数据…
    </p>
    <div v-else-if="showRecycle" class="min-h-0 flex-1 overflow-y-auto px-7 py-6">
      <p class="mb-4 text-[12px]" :style="{ color: 'var(--text-muted)' }">
        回收站为全库统一视图，包含项目内记录；在此恢复或彻底删除。
      </p>
      <RecycleBin />
    </div>
    <div v-else class="min-h-0 flex-1 overflow-hidden">
      <ProjectDetail :project-id="null" />
    </div>
  </div>
</template>
