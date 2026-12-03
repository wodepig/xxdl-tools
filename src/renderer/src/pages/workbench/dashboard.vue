<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useWorkbenchStore } from '../../stores/workbenchStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useDashboard } from '../../composables/useDashboard'
import { useToolFilter } from '../../composables/useToolFilter'
import DashboardHero from '../../components/workbench/DashboardHero.vue'
import StatGrid from '../../components/workbench/StatGrid.vue'
import PlaceholderCard from '../../components/workbench/PlaceholderCard.vue'
import RecentToolsList from '../../components/workbench/RecentToolsList.vue'
import CategoryTabs from '../../components/workbench/CategoryTabs.vue'
import ToolSearchInput from '../../components/workbench/ToolSearchInput.vue'
import ToolGrid from '../../components/workbench/ToolGrid.vue'
import LoadingState from '../../components/common/LoadingState.vue'

const router = useRouter()
const workbench = useWorkbenchStore()
const settingsStore = useSettingsStore()
const { stats, loading, error, refresh } = useDashboard()
const { keyword, activeCategory, categories, filtered, selectCategory } =
  useToolFilter(workbench.tools)

const enabledFiltered = computed(() => filtered.value.filter((t) => t.enabled))

function openTool(toolId: string): void {
  router.push(`/tools/${toolId}`)
}

async function toggleEnabled(toolId: string, enabled: boolean): Promise<void> {
  await workbench.setEnabled(toolId, enabled)
  void refresh()
}

function togglePin(toolId: string): void {
  void settingsStore.toggleToolPinned(toolId)
}
</script>

<template>
  <div class="mx-auto max-w-[1240px] space-y-6 px-7 py-6">
    <DashboardHero
      :tool-count="stats?.toolTotal ?? 0"
      :enabled-count="stats?.enabledCount ?? 0"
    />

    <LoadingState v-if="loading && !stats" label="正在读取工作台数据…" />

    <template v-else>
      <div
        v-if="error"
        class="rounded-xl px-4 py-3 text-[12px]"
        :style="{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', color: '#ef4444' }"
      >
        读取工作台数据失败：{{ error }}
      </div>

      <!-- 真实统计区 -->
      <StatGrid :stats="stats" />

      <!-- 后续功能占位（不建表、不写业务逻辑） -->
      <section class="flex flex-col gap-3">
        <div class="flex items-center gap-2">
          <UIcon name="i-heroicons-sparkles" size="16" :style="{ color: '#8b5cf6' }" />
          <h2 class="text-[15px] font-semibold" :style="{ color: 'var(--text-primary)' }">
            规划中的功能
          </h2>
          <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">后续上线</span>
        </div>
        <div class="grid gap-4 sm:grid-cols-3">
          <PlaceholderCard
            title="今日待办"
            icon="i-heroicons-check-circle"
            description="把今天要做的事收在一处，配合工具入口快速开工。"
          />
          <PlaceholderCard
            title="任务"
            icon="i-heroicons-clipboard-document-list"
            description="按项目拆解任务、跟踪状态，与工作台数据打通。"
          />
          <PlaceholderCard
            title="项目"
            icon="i-heroicons-folder"
            description="以项目为单位组织素材、目录历史与常用工具。"
          />
        </div>
      </section>

      <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <!-- 工具区：来源于数据库配置，只显示已启用工具 -->
        <section class="flex flex-col gap-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-2">
              <UIcon name="i-heroicons-squares-2x2" size="17" :style="{ color: '#6366f1' }" />
              <h2 class="text-[15px] font-semibold" :style="{ color: 'var(--text-primary)' }">工具区</h2>
              <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
                共 {{ enabledFiltered.length }} 个可用
              </span>
            </div>
            <div class="w-56">
              <ToolSearchInput v-model="keyword" />
            </div>
          </div>

          <CategoryTabs
            :categories="categories"
            :model-value="activeCategory"
            @update:model-value="selectCategory"
          />

          <ToolGrid
            :tools="enabledFiltered"
            switchable
            show-pin
            :pinned-ids="settingsStore.pinnedTools.value"
            empty-title="没有匹配的工具"
            empty-description="换个关键词或分类试试，也可以到工具管理页开启更多工具。"
            @open="openTool"
            @toggle-enabled="toggleEnabled"
            @toggle-pin="togglePin"
          />
        </section>

        <aside class="flex flex-col gap-4">
          <RecentToolsList :tools="stats?.recentTools ?? []" />
          <div
            class="rounded-2xl p-5"
            :style="{
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--border)',
              boxShadow: '0 6px 18px rgba(0,0,0,0.10)'
            }"
          >
            <div class="mb-2 flex items-center gap-2">
              <UIcon name="i-heroicons-information-circle" size="15" :style="{ color: '#06b6d4' }" />
              <h3 class="text-[13px] font-semibold" :style="{ color: 'var(--text-primary)' }">
                关于工具开关
              </h3>
            </div>
            <p class="text-[12px] leading-relaxed" :style="{ color: 'var(--text-muted)' }">
              关闭后工具会从首页、侧栏一并隐藏，直接输入地址也打不开。启用状态与分类、排序、展示信息都存在
              <code class="font-mono">workbench.db</code>，重启不会丢失；清空工具数据也不会影响这些配置。
            </p>
            <UButton
              class="mt-3"
              color="primary"
              variant="outline"
              @click="router.push('/tools')"
            >
              前往工具管理
            </UButton>
          </div>
        </aside>
      </div>
    </template>
  </div>
</template>
