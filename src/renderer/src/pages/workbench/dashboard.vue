<script setup lang="ts">
/**
 * 工作台看板首页。
 *
 * 数据来自一次 dashboard:get-overview：项目侧（项目 / 任务 / 工作项 / 变更 / 资料）
 * 与工具侧（注册表 / 状态 / 分类 / 目录历史）在主进程聚合后一次性返回。
 * 图表全部是手写 SVG + CSS，不引入图表库；配色走 dashboard.css 的双主题变量。
 * 工具区沿用原有的搜索 / 分类 / 开关 / 置顶能力，占位卡已移除。
 */
import { computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useWorkbenchStore } from '../../stores/workbenchStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useDashboardOverview } from '../../composables/useDashboardOverview'
import { useToolFilter } from '../../composables/useToolFilter'
import { useToast } from '../../composables/useToast'
import { DASHBOARD_SERIES } from '../../../../shared/types/dashboard'
import type { DonutSegment, QuickLink, RankItem } from '../../components/dashboard/utils'
import LoadingState from '../../components/common/LoadingState.vue'
import CategoryTabs from '../../components/workbench/CategoryTabs.vue'
import ToolSearchInput from '../../components/workbench/ToolSearchInput.vue'
import ToolGrid from '../../components/workbench/ToolGrid.vue'
import RecentToolsList from '../../components/workbench/RecentToolsList.vue'
import BoardStatCard from '../../components/dashboard/BoardStatCard.vue'
import DonutChart from '../../components/dashboard/DonutChart.vue'
import ActivityChart from '../../components/dashboard/ActivityChart.vue'
import RankBarList from '../../components/dashboard/RankBarList.vue'
import ProjectProgressList from '../../components/dashboard/ProjectProgressList.vue'
import RecentChanges from '../../components/dashboard/RecentChanges.vue'
import QuickLinks from '../../components/dashboard/QuickLinks.vue'
import '../../assets/dashboard.css'

const router = useRouter()
const workbench = useWorkbenchStore()
const settingsStore = useSettingsStore()
const { notify } = useToast()
const { overview, loading, error, refresh: refreshOverview } = useDashboardOverview()
const { keyword, activeCategory, categories, filtered, selectCategory } =
  useToolFilter(workbench.tools)

const enabledFiltered = computed(() => filtered.value.filter((t) => t.enabled))
const pStats = computed(() => overview.value?.projects ?? null)
const tStats = computed(() => overview.value?.tools ?? null)

const todayText = computed(() => {
  const d = new Date()
  const week = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()]
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日 · 星期${week}`
})

const greeting = computed(() => {
  const h = new Date().getHours()
  if (h < 6) return '夜深了，注意休息'
  if (h < 11) return '早上好，开始今天的工作吧'
  if (h < 14) return '中午好，稍作休息'
  if (h < 18) return '下午好，保持节奏'
  return '晚上好，收个尾吧'
})

const generatedText = computed(() => {
  if (!overview.value) return '—'
  const d = new Date(overview.value.generatedAt)
  const pad = (v: number): string => String(v).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
})

const activeProjectCount = computed(
  () => pStats.value?.byStatus.find((s) => s.key === 'active')?.count ?? 0
)
const completedWorkItemCount = computed(
  () => pStats.value?.byWorkStatus.find((s) => s.key === 'completed')?.count ?? 0
)

/** 图表配色一律是 CSS 变量字符串，随 data-theme 切换 */
function seriesColor(i: number): string {
  return `var(${DASHBOARD_SERIES[i % DASHBOARD_SERIES.length]})`
}

const PROJECT_COLORS: Record<string, string> = {
  planning: 'var(--db-series-3)',
  active: 'var(--db-series-2)',
  completed: 'var(--db-series-1)',
  paused: 'var(--db-series-4)'
}
const WORK_COLORS: Record<string, string> = {
  pending: 'var(--db-series-5)',
  in_progress: 'var(--db-series-3)',
  completed: 'var(--db-series-2)',
  cancelled: 'var(--db-series-4)'
}

const projectSegments = computed<DonutSegment[]>(() =>
  (pStats.value?.byStatus ?? []).map((s) => ({
    key: s.key,
    label: s.label,
    value: s.count,
    color: PROJECT_COLORS[s.key] ?? seriesColor(0)
  }))
)
const workSegments = computed<DonutSegment[]>(() =>
  (pStats.value?.byWorkStatus ?? []).map((s) => ({
    key: s.key,
    label: s.label,
    value: s.count,
    color: WORK_COLORS[s.key] ?? seriesColor(0)
  }))
)

/** 只排有使用记录的工具；全部为 0 时交给列表显示空态，避免一屏 0 值条形 */
const toolRank = computed<RankItem[]>(() =>
  (tStats.value?.topTools ?? [])
    .filter((tool) => tool.openCount > 0)
    .map((tool, i) => ({
      key: tool.toolId,
      label: tool.name,
      value: tool.openCount,
      icon: tool.icon || 'i-heroicons-squares-2x2',
      accentColor: tool.accentColor || undefined,
      color: seriesColor(i),
      suffix: ' 次'
    }))
)
const categoryRank = computed<RankItem[]>(() =>
  (tStats.value?.byCategory ?? []).map((c, i) => ({
    key: c.key,
    label: c.label,
    value: c.count,
    color: seriesColor(i),
    suffix: ' 个'
  }))
)
const changeRank = computed<RankItem[]>(() =>
  (pStats.value?.changeByType ?? []).map((c, i) => ({
    key: c.key,
    label: c.label,
    value: c.count,
    color: seriesColor(i),
    suffix: ' 条'
  }))
)

const quickLinks = computed<QuickLink[]>(() => [
  {
    key: '/projects',
    label: '项目管理',
    description: '项目、任务与手写主提示词',
    icon: 'i-heroicons-folder',
    tone: 'accent',
    count: pStats.value?.active ?? 0
  },
  {
    key: '/projects?tab=assets',
    label: '资料库',
    description: '按位置索引维护项目资料',
    icon: 'i-heroicons-bookmark-square',
    tone: 'info',
    count: pStats.value?.assetTotal ?? 0
  },
  {
    key: '/tasks',
    label: '独立任务',
    description: '未绑定项目的工作项',
    icon: 'i-heroicons-clipboard-document-list',
    tone: 'warning',
    count:
      (pStats.value?.unboundTaskCount ?? 0) + (pStats.value?.unboundWorkItemCount ?? 0)
  },
  {
    key: '/tools',
    label: '工具管理',
    description: '启用状态、分类与展示信息',
    icon: 'i-heroicons-squares-2x2',
    tone: 'success',
    count: tStats.value?.enabled ?? 0
  }
])

onMounted(async () => {
  await workbench.ensureLoaded()
})

function navigate(path: string): void {
  router.push(path)
}

function openProject(id: string): void {
  router.push({ path: '/projects', query: { project: id } })
}

function openChangeProject(projectId: string | null): void {
  router.push(projectId ? { path: '/projects', query: { project: projectId } } : { path: '/tasks' })
}

function openTool(toolId: string): void {
  router.push(`/tools/${toolId}`)
}

async function toggleEnabled(toolId: string, enabled: boolean): Promise<void> {
  await workbench.setEnabled(toolId, enabled)
  void refreshOverview()
}

function togglePin(toolId: string): void {
  void settingsStore.toggleToolPinned(toolId)
}

async function refreshAll(): Promise<void> {
  await Promise.all([refreshOverview(), workbench.refresh()])
  notify('看板数据已刷新')
}
</script>

<template>
  <div class="mx-auto max-w-[1240px] space-y-5 px-7 py-6">
    <!-- 页头 -->
    <header class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <div class="flex items-center gap-2">
          <span class="db-tone db-tone-accent"><span class="db-tone-dot" />工作台看板</span>
          <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
            项目进度与工具使用一览
          </span>
        </div>
        <h1 class="mt-2 text-[26px] font-bold leading-tight">{{ greeting }}</h1>
        <p class="mt-1 text-[12px]" :style="{ color: 'var(--text-secondary)' }">
          {{ todayText }} · 数据生成于 {{ generatedText }}
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        <UButton color="primary" variant="outline" @click="refreshAll">
          <UIcon name="i-heroicons-arrow-path" :size="14" /> 刷新
        </UButton>
        <UButton color="neutral" variant="outline" @click="navigate('/projects')">
          <UIcon name="i-heroicons-folder" :size="14" /> 项目
        </UButton>
        <UButton color="neutral" variant="outline" @click="navigate('/tasks')">
          <UIcon name="i-heroicons-clipboard-document-list" :size="14" /> 任务
        </UButton>
        <UButton color="neutral" variant="outline" @click="navigate('/tools')">
          <UIcon name="i-heroicons-squares-2x2" :size="14" /> 工具管理
        </UButton>
      </div>
    </header>

    <LoadingState v-if="loading && !overview" label="正在聚合项目与工具数据…" />

    <template v-else>
      <div
        v-if="error"
        class="db-card text-[12px]"
        :style="{ color: 'var(--db-tone-danger)' }"
      >
        读取看板数据失败：{{ error }}
      </div>

      <!-- KPI 区 -->
      <section class="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <BoardStatCard
          label="进行中项目"
          :value="activeProjectCount"
          icon="i-heroicons-folder-open"
          tone="success"
          :hint="`日常 ${pStats?.active ?? 0} · 归档 ${pStats?.archived ?? 0} · 回收站 ${pStats?.trashed ?? 0}`"
        />
        <BoardStatCard
          label="工作项总数"
          :value="pStats?.workItemTotal ?? 0"
          icon="i-heroicons-clipboard-document-list"
          tone="info"
          :hint="`任务 ${pStats?.taskTotal ?? 0} 个 · 独立 ${pStats?.unboundWorkItemCount ?? 0} 个工作项`"
        />
        <BoardStatCard
          label="工作项完成率"
          :value="`${pStats?.completionRate ?? 0}%`"
          icon="i-heroicons-chart-bar"
          tone="accent"
          :hint="`已完成 ${completedWorkItemCount} / ${pStats?.workItemTotal ?? 0}`"
          :progress="pStats?.completionRate ?? 0"
        />
        <BoardStatCard
          label="重要变更"
          :value="pStats?.changeTotal ?? 0"
          icon="i-heroicons-light-bulb"
          tone="warning"
          :hint="`资料库 ${pStats?.assetTotal ?? 0} 条位置索引`"
        />
        <BoardStatCard
          label="已启用工具"
          :value="`${tStats?.enabled ?? 0} / ${tStats?.total ?? 0}`"
          icon="i-heroicons-squares-2x2"
          tone="success"
          :hint="`累计打开 ${tStats?.totalOpenCount ?? 0} 次 · ${tStats?.disabled ?? 0} 个未启用`"
        />
        <BoardStatCard
          label="工具分类"
          :value="tStats?.categoryCount ?? 0"
          icon="i-heroicons-rectangle-group"
          tone="neutral"
          :hint="`目录历史 ${tStats?.dirHistoryCount ?? 0} 条`"
        />
      </section>

      <!-- 状态分布 -->
      <section class="grid gap-4 lg:grid-cols-2">
        <div class="db-card">
          <div class="db-card-head">
            <div>
              <div class="db-card-title">
                <UIcon name="i-heroicons-chart-pie" :size="16" :style="{ color: 'var(--db-series-1)' }" />
                项目状态分布
              </div>
              <div class="db-card-sub mt-1">只统计「日常」视图下的项目</div>
            </div>
            <span class="db-section-label">{{ pStats?.active ?? 0 }} 个项目</span>
          </div>
          <DonutChart :segments="projectSegments" center-label="个项目" empty-text="暂无项目" />
        </div>

        <div class="db-card">
          <div class="db-card-head">
            <div>
              <div class="db-card-title">
                <UIcon name="i-heroicons-chart-pie" :size="16" :style="{ color: 'var(--db-series-3)' }" />
                工作项状态分布
              </div>
              <div class="db-card-sub mt-1">含未绑定项目的独立工作项</div>
            </div>
            <span class="db-section-label">{{ pStats?.workItemTotal ?? 0 }} 个工作项</span>
          </div>
          <DonutChart :segments="workSegments" center-label="个工作项" empty-text="暂无工作项" />
        </div>
      </section>

      <!-- 活跃趋势 -->
      <section class="db-card">
        <div class="db-card-head">
          <div>
            <div class="db-card-title">
              <UIcon name="i-heroicons-calendar-days" :size="16" :style="{ color: 'var(--db-series-2)' }" />
              近 14 天活跃趋势
            </div>
            <div class="db-card-sub mt-1">工作项 / 重要变更新建量与工具操作记录数，按本地日期堆叠</div>
          </div>
          <span class="db-section-label">每日统计</span>
        </div>
        <ActivityChart :points="overview?.activity ?? []" />
      </section>

      <!-- 项目进度与工具排行 -->
      <section class="grid gap-4 lg:grid-cols-2">
        <div class="db-card">
          <div class="db-card-head">
            <div class="db-card-title">
              <UIcon name="i-heroicons-rectangle-stack" :size="16" :style="{ color: 'var(--db-series-1)' }" />
              项目进度
            </div>
            <button class="text-[11px]" :style="{ color: 'var(--db-accent)' }" @click="navigate('/projects')">
              查看全部 →
            </button>
          </div>
          <ProjectProgressList
            :rows="pStats?.recentProjects ?? []"
            @open="openProject"
            @create="navigate('/projects')"
          />
        </div>

        <div class="db-card">
          <div class="db-card-head">
            <div>
              <div class="db-card-title">
                <UIcon name="i-heroicons-fire" :size="16" :style="{ color: 'var(--db-series-4)' }" />
                工具使用排行
              </div>
              <div class="db-card-sub mt-1">累计打开次数 Top 6（已启用工具），点击可直接打开</div>
            </div>
          </div>
          <RankBarList
            :items="toolRank"
            empty-text="还没有工具使用记录，打开任意工具后开始计数。"
            selectable
            @select="openTool"
          />
        </div>
      </section>

      <!-- 分布明细 -->
      <section class="grid gap-4 lg:grid-cols-2">
        <div class="db-card">
          <div class="db-card-head">
            <div class="db-card-title">
              <UIcon name="i-heroicons-light-bulb" :size="16" :style="{ color: 'var(--db-series-5)' }" />
              重要变更类型
            </div>
            <span class="db-section-label">共 {{ pStats?.changeTotal ?? 0 }} 条</span>
          </div>
          <RankBarList :items="changeRank" empty-text="暂无重要变更" :show-rank="false" />
        </div>

        <div class="db-card">
          <div class="db-card-head">
            <div class="db-card-title">
              <UIcon name="i-heroicons-rectangle-group" :size="16" :style="{ color: 'var(--db-series-6)' }" />
              工具分类分布
            </div>
            <span class="db-section-label">分类名来自工作台分类表</span>
          </div>
          <RankBarList :items="categoryRank" empty-text="暂无工具分类" :show-rank="false" />
        </div>
      </section>

      <!-- 最近动态 -->
      <section class="grid gap-4 lg:grid-cols-2">
        <div class="db-card">
          <div class="db-card-head">
            <div class="db-card-title">
              <UIcon name="i-heroicons-clock" :size="16" :style="{ color: 'var(--db-series-2)' }" />
              最近重要变更
            </div>
            <span class="db-section-label">跟随工作项</span>
          </div>
          <RecentChanges :rows="pStats?.recentChanges ?? []" @open="openChangeProject" />
        </div>

        <RecentToolsList :tools="tStats?.recentTools ?? []" />
      </section>

      <!-- 工具区：沿用数据库配置，只显示已启用工具 -->
      <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section class="flex flex-col gap-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-2">
              <UIcon name="i-heroicons-squares-2x2" :size="17" :style="{ color: 'var(--db-series-1)' }" />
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
          <div class="db-card">
            <div class="db-card-head !mb-3">
              <div class="db-card-title">
                <UIcon name="i-heroicons-bolt" :size="16" :style="{ color: 'var(--db-accent)' }" />
                快捷入口
              </div>
            </div>
            <QuickLinks :items="quickLinks" @navigate="navigate" />
          </div>

          <div class="db-card">
            <div class="db-card-head !mb-2">
              <div class="db-card-title">
                <UIcon name="i-heroicons-information-circle" :size="16" :style="{ color: 'var(--db-series-3)' }" />
                统计口径
              </div>
            </div>
            <div class="db-note-line">
              <span>·</span>
              <span>项目侧只统计「日常」视图：归档、回收站及随项目归档的子记录均排除。</span>
            </div>
            <div class="db-note-line">
              <span>·</span>
              <span>完成率 = 已完成工作项 / 全部工作项；项目进度按各自工作项完成率计算。</span>
            </div>
            <div class="db-note-line">
              <span>·</span>
              <span>活跃趋势按本地日期分桶；「工具操作」取目录历史记录数，不含推测数据。</span>
            </div>
            <div class="db-note-line">
              <span>·</span>
              <span>工具开关关闭后首页、侧栏与直接输入地址均隐藏，配置保存在 workbench.db。</span>
            </div>
          </div>
        </aside>
      </div>
    </template>
  </div>
</template>
