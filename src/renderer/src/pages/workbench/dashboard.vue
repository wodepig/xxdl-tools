<script setup lang="ts">
/**
 * 工作台首页看板（DevDesk Bento 风格）。
 *
 * 数据来自一次 dashboard:get-overview：项目侧、待办侧、工具侧在主进程聚合后一次返回。
 * 布局借鉴参考页：页头问候 + 12 栅格 Bento（趋势 / 分布 / 统计小卡 / 最近项目 /
 * 今日动态 / 今日待办 / 工具排行 / 常用工具）。图表全部手写 SVG，不引图表库。
 * 配色统一走 desk.css 的 --ds-* 变量（dark / light 双主题）。
 */
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useWorkbenchStore } from '../../stores/workbenchStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useDashboardOverview } from '../../composables/useDashboardOverview'
import { useToolFilter } from '../../composables/useToolFilter'
import { useToast } from '../../composables/useToast'
import { ipcClient } from '../../ipc/client'
import { PROJECT_STATUS_LABELS, CHANGE_TYPE_LABELS } from '../../../../shared/types/project'
import type { ProjectStatus } from '../../../../shared/types/project'
import DeskDonut from '../../components/desk/DeskDonut.vue'
import DeskTrend from '../../components/desk/DeskTrend.vue'

const router = useRouter()
const workbench = useWorkbenchStore()
const settingsStore = useSettingsStore()
const { notify } = useToast()
const { overview, loading, error, refresh } = useDashboardOverview()
const { keyword, activeCategory, categories, filtered, selectCategory } =
  useToolFilter(workbench.tools)

const pStats = computed(() => overview.value?.projects ?? null)
const tStats = computed(() => overview.value?.tools ?? null)
const todoStats = computed(() => overview.value?.todos ?? null)
const enabledFiltered = computed(() => filtered.value.filter((t) => t.enabled))

const PROJECT_COLORS: Record<string, string> = {
  planning: 'var(--ds-text-3)',
  active: 'var(--ds-accent)',
  completed: 'var(--ds-sky)',
  paused: 'var(--ds-amber)'
}
const STATUS_CLASS: Record<ProjectStatus, string> = {
  planning: 'plan',
  active: 'doing',
  completed: 'done',
  paused: 'hold'
}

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
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
})

const activeProjectCount = computed(
  () => pStats.value?.byStatus.find((s) => s.key === 'active')?.count ?? 0
)
const projectSegments = computed(() =>
  (pStats.value?.byStatus ?? []).map((s) => ({
    key: s.key,
    label: s.label,
    value: s.count,
    color: PROJECT_COLORS[s.key] ?? 'var(--ds-accent)'
  }))
)
const weekNewPrompts = computed(() =>
  (overview.value?.activity ?? []).slice(-7).reduce((n, p) => n + p.prompts, 0)
)
const weekUpdatedPrompts = computed(() =>
  (overview.value?.activity ?? []).slice(-7).reduce((n, p) => n + p.promptsUpdated, 0)
)
const recentProjects = computed(() => pStats.value?.recentProjects ?? [])
const recentChanges = computed(() => pStats.value?.recentChanges ?? [])
const homeTodos = computed(() => (overview.value?.recentTodos ?? []).slice(0, 6))
const toolRank = computed(() => (tStats.value?.topTools ?? []).filter((t) => t.openCount > 0).slice(0, 5))
const maxToolOpen = computed(() => Math.max(1, ...toolRank.value.map((t) => t.openCount)))

function initials(name: string): string {
  return name.trim().slice(0, 2).toUpperCase()
}
function formatRelative(ts: number): string {
  const diff = Date.now() - ts
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
  if (diff < 2 * 86_400_000) return '昨天'
  return `${Math.floor(diff / 86_400_000)} 天前`
}
function dueLabel(ts: number | null): string {
  if (ts === null) return '待定'
  const d = new Date(ts)
  const pad = (v: number): string => String(v).padStart(2, '0')
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function navigate(path: string): void {
  router.push(path)
}
function openProject(id: string): void {
  router.push({ path: '/projects', query: { project: id } })
}
function openTool(id: string): void {
  router.push(`/tools/${id}`)
}
function openChangeProject(projectId: string | null): void {
  router.push(projectId ? { path: '/projects', query: { project: projectId } } : { path: '/projects' })
}

const quickTitle = ref('')
const quickSaving = ref(false)
async function addQuickTodo(): Promise<void> {
  const title = quickTitle.value.trim()
  if (!title || quickSaving.value) return
  quickSaving.value = true
  const res = await ipcClient.todo.create({ title })
  quickSaving.value = false
  if (res.ok) {
    quickTitle.value = ''
    await refresh()
  } else {
    notify(res.error ?? '添加失败', 'error')
  }
}
async function toggleHomeTodo(id: string, done: boolean): Promise<void> {
  const res = await ipcClient.todo.toggle(id, done)
  if (res.ok) await refresh()
  else notify(res.error ?? '操作失败', 'error')
}
async function toggleEnabled(toolId: string, enabled: boolean): Promise<void> {
  await workbench.setEnabled(toolId, enabled)
  void refresh()
}
function togglePin(toolId: string): void {
  void settingsStore.toggleToolPinned(toolId)
}
async function refreshAll(): Promise<void> {
  await Promise.all([refresh(), workbench.refresh()])
  notify('看板数据已刷新')
}

onMounted(async () => {
  await workbench.ensureLoaded()
})
</script>

<template>
  <div class="ds-content">
    <!-- 页头 -->
    <header class="ds-page-head">
      <div>
        <h1 class="ds-page-title">{{ greeting }}</h1>
        <p class="ds-page-desc">
          今天有 {{ todoStats?.pending ?? 0 }} 项待办、{{ activeProjectCount }} 个进行中的项目，继续保持节奏。
          · {{ todayText }} · 数据生成于 {{ generatedText }}
        </p>
      </div>
      <div class="ds-page-actions">
        <button class="ds-btn primary" @click="navigate('/todos')">
          <UIcon name="i-heroicons-plus" :size="15" /> 新建待办
        </button>
        <button class="ds-btn" @click="navigate('/projects')">
          <UIcon name="i-heroicons-folder-plus" :size="15" /> 新建项目
        </button>
        <button class="ds-btn ghost" @click="refreshAll">
          <UIcon name="i-heroicons-arrow-path" :size="15" /> 刷新
        </button>
      </div>
    </header>

    <div v-if="loading && !overview" class="ds-card ds-empty">正在聚合项目、待办与工具数据…</div>

    <template v-else>
      <div v-if="error" class="ds-card !mb-4 text-[12px]" :style="{ color: 'var(--ds-rose)' }">
        读取看板数据失败：{{ error }}
      </div>

      <div class="ds-bento">
        <!-- 任务完成趋势 -->
        <div class="ds-card ds-span-8">
          <div class="ds-card-head">
            <div>
              <div class="ds-card-title">
                <UIcon name="i-heroicons-chart-bar" :size="16" :style="{ color: 'var(--ds-accent)' }" />
                任务完成趋势
              </div>
              <div class="ds-card-sub">近 14 天 · 新建提示词 / 更新提示词 / 工具操作，按本地日期堆叠</div>
            </div>
            <span class="ds-section-label">每日统计</span>
          </div>
          <DeskTrend :points="overview?.activity ?? []" />
          <div class="ds-grid-2 mt-4 border-t pt-3" :style="{ borderColor: 'var(--ds-line-soft)' }">
            <div class="ds-kv !border-b-0 !py-1">
              <span class="k">本周新增提示词</span><span class="v">{{ weekNewPrompts }}</span>
            </div>
            <div class="ds-kv !border-b-0 !py-1">
              <span class="k">本周更新提示词</span><span class="v">{{ weekUpdatedPrompts }}</span>
            </div>
          </div>
        </div>

        <!-- 项目进度分布 -->
        <div class="ds-card ds-span-4">
          <div class="ds-card-head">
            <div>
              <div class="ds-card-title">
                <UIcon name="i-heroicons-chart-pie" :size="16" :style="{ color: 'var(--ds-purple)' }" />
                项目状态分布
              </div>
              <div class="ds-card-sub">只统计「日常」视图下的项目</div>
            </div>
          </div>
          <DeskDonut :segments="projectSegments" center-label="个项目" empty-text="暂无项目" />
        </div>

        <!-- 4 张统计小卡 -->
        <div class="ds-stat ds-span-3">
          <div class="ds-stat-top">
            <span class="ds-stat-label">进行中项目</span>
            <span class="ds-stat-ico" :style="{ background: 'var(--ds-accent-soft)', color: 'var(--ds-accent)' }">
              <UIcon name="i-heroicons-folder-open" :size="17" />
            </span>
          </div>
          <div class="ds-stat-num">{{ activeProjectCount }}</div>
          <div class="ds-stat-trend">归档 {{ pStats?.archived ?? 0 }} · 回收站 {{ pStats?.trashed ?? 0 }}</div>
        </div>

        <div class="ds-stat ds-span-3">
          <div class="ds-stat-top">
            <span class="ds-stat-label">待办事项</span>
            <span class="ds-stat-ico" :style="{ background: 'rgba(245,158,11,.12)', color: 'var(--ds-amber)' }">
              <UIcon name="i-heroicons-check-circle" :size="17" />
            </span>
          </div>
          <div class="ds-stat-num">{{ todoStats?.pending ?? 0 }}</div>
          <div class="ds-stat-trend">{{ todoStats?.highPriority ?? 0 }} 项高优先级 · 今天到期 {{ todoStats?.dueToday ?? 0 }}</div>
        </div>

        <div class="ds-stat ds-span-3">
          <div class="ds-stat-top">
            <span class="ds-stat-label">本周完成</span>
            <span class="ds-stat-ico" :style="{ background: 'rgba(16,185,129,.12)', color: 'var(--ds-green)' }">
              <UIcon name="i-heroicons-check" :size="17" />
            </span>
          </div>
          <div class="ds-stat-num">{{ todoStats?.completedThisWeek ?? 0 }}</div>
          <div class="ds-stat-trend"><span class="up">任务完成率 {{ pStats?.completionRate ?? 0 }}%</span></div>
        </div>

        <div class="ds-stat ds-span-3">
          <div class="ds-stat-top">
            <span class="ds-stat-label">已启用工具</span>
            <span class="ds-stat-ico" :style="{ background: 'rgba(56,189,248,.12)', color: 'var(--ds-sky)' }">
              <UIcon name="i-heroicons-squares-2x2" :size="17" />
            </span>
          </div>
          <div class="ds-stat-num">{{ tStats?.enabled ?? 0 }}<span class="text-[14px]"> / {{ tStats?.total ?? 0 }}</span></div>
          <div class="ds-stat-trend">累计打开 {{ tStats?.totalOpenCount ?? 0 }} 次</div>
        </div>

        <!-- 最近项目 -->
        <div class="ds-card ds-span-8">
          <div class="ds-card-head">
            <div class="ds-card-title">
              <UIcon name="i-heroicons-rectangle-stack" :size="16" :style="{ color: 'var(--ds-accent)' }" />
              最近项目
            </div>
            <button class="ds-link" @click="navigate('/projects')">查看全部 →</button>
          </div>
          <div v-if="!recentProjects.length" class="ds-empty">暂无项目，点页头「新建项目」创建第一个。</div>
          <div
            v-for="p in recentProjects"
            :key="p.id"
            class="ds-row"
            @click="openProject(p.id)"
          >
            <span class="ds-row-avatar">{{ initials(p.name) }}</span>
            <div class="ds-row-main">
              <div class="ds-row-title">{{ p.name }}</div>
              <div class="ds-row-sub">
                <span class="ds-status" :class="STATUS_CLASS[p.status]">{{ PROJECT_STATUS_LABELS[p.status] }}</span>
                <span class="ml-2">{{ p.description || '暂无描述' }} · 更新于 {{ formatRelative(p.updatedAt) }}</span>
              </div>
            </div>
            <div class="ds-row-side">
              <div class="ds-row-pct">{{ p.progress }}%</div>
              <div class="ds-progress !w-24">
                <div class="ds-progress-bar"><i :style="{ width: p.progress + '%' }" /></div>
              </div>
            </div>
          </div>
        </div>

        <!-- 今日动态 -->
        <div class="ds-card ds-span-4">
          <div class="ds-card-head">
            <div class="ds-card-title">
              <UIcon name="i-heroicons-clock" :size="16" :style="{ color: 'var(--ds-green)' }" />
              今日动态
            </div>
            <span class="ds-section-label">最近 7 天</span>
          </div>
          <div class="ds-feed">
            <div v-for="(c, i) in recentChanges" :key="c.id" class="ds-feed-item" @click="openChangeProject(c.projectId)">
              <span
                class="ds-feed-dot"
                :style="{ backgroundColor: ['var(--ds-accent)', 'var(--ds-purple)', 'var(--ds-green)', 'var(--ds-amber)', 'var(--ds-sky)'][i % 5] }"
              />
              <div class="ds-feed-body">
                <div class="ds-feed-text">
                  <b>{{ c.projectName || '未绑定项目' }}</b> {{ c.taskTitle }} · {{ CHANGE_TYPE_LABELS[c.type] }}
                </div>
                <div class="ds-feed-time">{{ formatRelative(c.createdAt) }}</div>
              </div>
            </div>
            <div v-if="!recentChanges.length" class="ds-empty">最近没有提示词记录。</div>
          </div>
        </div>

        <!-- 今日待办（可勾选 + 快速添加） -->
        <div class="ds-card ds-span-6">
          <div class="ds-card-head">
            <div class="ds-card-title">
              <UIcon name="i-heroicons-check-circle" :size="16" :style="{ color: 'var(--ds-amber)' }" />
              今日待办
            </div>
            <button class="ds-link" @click="navigate('/todos')">查看全部 →</button>
          </div>
          <div v-for="t in homeTodos" :key="t.id" class="ds-task !py-3" :class="{ done: t.status === 'done' }">
            <button
              class="ds-check"
              :class="{ done: t.status === 'done' }"
              :title="t.status === 'done' ? '标记为待办' : '标记为已完成'"
              @click="toggleHomeTodo(t.id, t.status !== 'done')"
            >
              <UIcon v-if="t.status === 'done'" name="i-heroicons-check" :size="11" />
            </button>
            <div class="ds-task-main">
              <div class="ds-task-title">{{ t.title }}</div>
              <div class="ds-task-sub">
                <span class="ds-prio" :class="t.priority">{{ t.priority === 'high' ? '高' : t.priority === 'mid' ? '中' : '低' }}</span>
                <span class="ds-due">{{ dueLabel(t.dueAt) }}</span>
                <span v-if="t.projectName">{{ t.projectName }}</span>
              </div>
            </div>
          </div>
          <div v-if="!homeTodos.length" class="ds-empty">还没有待办，添加一条开始今天的工作。</div>
          <div class="ds-form-row mt-3 border-t pt-3" :style="{ borderColor: 'var(--ds-line-soft)' }">
            <input
              v-model="quickTitle"
              class="ds-input"
              placeholder="添加一条待办，回车即可保存…"
              maxlength="200"
              @keydown.enter="addQuickTodo"
            />
            <button class="ds-btn primary sm" :disabled="!quickTitle.trim() || quickSaving" @click="addQuickTodo">
              添加
            </button>
          </div>
        </div>

        <!-- 工具使用排行 -->
        <div class="ds-card ds-span-6">
          <div class="ds-card-head">
            <div>
              <div class="ds-card-title">
                <UIcon name="i-heroicons-fire" :size="16" :style="{ color: 'var(--ds-rose)' }" />
                工具使用排行
              </div>
              <div class="ds-card-sub">累计打开次数 Top 5，点击直接打开工具</div>
            </div>
          </div>
          <div v-for="(t, i) in toolRank" :key="t.toolId" class="ds-row" @click="openTool(t.toolId)">
            <span class="ds-row-avatar">{{ i + 1 }}</span>
            <div class="ds-row-main">
              <div class="ds-row-title">{{ t.name }}</div>
              <div class="ds-row-sub">{{ t.openCount }} 次打开 · {{ t.lastOpenedAt ? formatRelative(t.lastOpenedAt) : '暂无记录' }}</div>
              <div class="ds-progress !mt-2 !max-w-none">
                <div class="ds-progress-bar"><i :style="{ width: (t.openCount / maxToolOpen) * 100 + '%' }" /></div>
              </div>
            </div>
            <div class="ds-row-side"><div class="ds-row-pct">{{ t.openCount }}</div></div>
          </div>
          <div v-if="!toolRank.length" class="ds-empty">还没有工具使用记录，打开任意工具后开始计数。</div>
        </div>

        <!-- 常用工具 -->
        <div class="ds-card ds-span-12">
          <div class="ds-card-head">
            <div>
              <div class="ds-card-title">
                <UIcon name="i-heroicons-squares-2x2" :size="16" :style="{ color: 'var(--ds-accent)' }" />
                常用工具
              </div>
              <div class="ds-card-sub">共 {{ enabledFiltered.length }} 个可用 · 点击卡片进入工具，右上角可固定 / 开关</div>
            </div>
            <button class="ds-link" @click="navigate('/tools')">全部工具 →</button>
          </div>

          <div class="ds-inline-actions !mb-4">
            <input v-model="keyword" class="ds-input !w-64" placeholder="搜索工具名称、描述或标签…" />
            <div class="ds-chip-row !mb-0">
              <button
                v-for="c in categories"
                :key="c.id"
                class="ds-chip !py-1.5 !text-[12px]"
                :class="{ active: activeCategory === c.id }"
                @click="selectCategory(c.id)"
              >
                {{ c.label }} <span class="ds-muted">{{ c.count }}</span>
              </button>
            </div>
          </div>

          <div v-if="!enabledFiltered.length" class="ds-empty">没有匹配的工具，换个关键词或分类试试。</div>
          <div v-else class="ds-tool-grid">
            <div v-for="t in enabledFiltered" :key="t.toolId" class="ds-tool" @click="openTool(t.toolId)">
              <div class="ds-tool-actions" @click.stop>
                <button
                  :class="{ on: settingsStore.pinnedTools.value.includes(t.toolId) }"
                  :title="settingsStore.pinnedTools.value.includes(t.toolId) ? '取消固定' : '固定到侧栏'"
                  @click="togglePin(t.toolId)"
                >
                  <UIcon
                    :name="settingsStore.pinnedTools.value.includes(t.toolId) ? 'i-heroicons-bookmark-solid' : 'i-heroicons-bookmark'"
                    :size="13"
                  />
                </button>
                <button :title="t.enabled ? '关闭此工具' : '开启此工具'" @click="toggleEnabled(t.toolId, !t.enabled)">
                  <UIcon :name="t.enabled ? 'i-heroicons-check-circle' : 'i-heroicons-plus-circle'" :size="13" />
                </button>
              </div>
              <div
                class="ds-tool-ico"
                :style="{ color: t.accentColor || 'var(--ds-accent)', background: `${t.accentColor || '#4f6ef7'}18` }"
              >
                <UIcon :name="t.icon || 'i-heroicons-squares-2x2'" :size="19" />
              </div>
              <h4>{{ t.name }}</h4>
              <p>{{ t.description }}</p>
              <span class="ds-tool-tag">{{ t.tags?.[0] || '通用' }}</span>
            </div>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>
