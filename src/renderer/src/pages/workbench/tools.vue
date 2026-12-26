<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useWorkbenchStore } from '../../stores/workbenchStore'
import { useToolFilter } from '../../composables/useToolFilter'
import { useToast } from '../../composables/useToast'
import {
  usePageActive,
  usePageLifecycle
} from '../../composables/layout/usePageLifecycle'
import WorkbenchConfigPanel from '../../components/workbench/WorkbenchConfigPanel.vue'
import CategoryTabs from '../../components/workbench/CategoryTabs.vue'
import ToolSearchInput from '../../components/workbench/ToolSearchInput.vue'
import ToolGroupSection from '../../components/workbench/ToolGroupSection.vue'
import ToolMetaEditor from '../../components/workbench/ToolMetaEditor.vue'
import type { WorkbenchTool, ToolMetaPatch } from '../../../../shared/types/workbench'

const route = useRoute()
const router = useRouter()
const workbench = useWorkbenchStore()
const { notify } = useToast()
const pageActive = usePageActive()
const { keyword, activeCategory, categories, enabledGroup, disabledGroup, selectCategory } =
  useToolFilter(workbench.tools)

// 侧栏分类入口跳转过来时带上 ?category=xxx
watch(
  () => route.query.category,
  (v) => {
    if (!pageActive.value) return
    if (typeof v === 'string') activeCategory.value = v
  },
  { immediate: true }
)
usePageLifecycle({
  onActivate: () => {
    const category = route.query.category
    if (typeof category === 'string') activeCategory.value = category
  }
})

// 分类被删除 / 失效时 useToolFilter 会回退到 all，这里同步清掉 URL 里的失效 query
watch(activeCategory, (v) => {
  const current = typeof route.query.category === 'string' ? route.query.category : ''
  const next = v === 'all' ? '' : v
  if (current !== next) {
    void router.replace({ name: 'tool-manage', query: next ? { category: next } : {} })
  }
})

/** 分类下拉：以 menu_categories 为唯一真源，保留「默认分类」空值 */
const categoryOptions = computed(() => [
  { id: '', label: '默认分类' },
  ...workbench.categories.value
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code))
    .map((c) => ({ id: c.code, label: c.label }))
])

function categoryLabel(code: string): string {
  return workbench.categories.value.find((c) => c.code === code)?.label ?? code
}

const editing = ref<WorkbenchTool | null>(null)
const editorOpen = ref(false)

function openTool(toolId: string): void {
  router.push(`/tools/${toolId}`)
}

async function toggleEnabled(toolId: string, enabled: boolean): Promise<void> {
  const ok = await workbench.setEnabled(toolId, enabled)
  notify(ok ? (enabled ? '已开启工具' : '已关闭工具') : '操作失败', ok ? 'success' : 'error')
  if (ok && !enabled && route.name === 'tool' && route.params.id === toolId) {
    router.replace('/')
  }
}

function openEditor(tool: WorkbenchTool): void {
  editing.value = tool
  editorOpen.value = true
}

async function submitMeta(patch: ToolMetaPatch): Promise<void> {
  if (!editing.value) return
  const ok = await workbench.setMeta(editing.value.toolId, patch)
  notify(ok ? '已保存展示信息' : '保存失败，请检查输入', ok ? 'success' : 'error')
  if (ok) editorOpen.value = false
}

async function restoreMeta(): Promise<void> {
  if (!editing.value) return
  const ok = await workbench.restoreMeta(editing.value.toolId)
  notify(ok ? '已恢复默认展示信息' : '恢复失败', ok ? 'success' : 'error')
  if (ok) editorOpen.value = false
}

async function changeCategory(tool: WorkbenchTool, value: string): Promise<void> {
  const ok = await workbench.setLayout(tool.toolId, {
    categoryOverride: value || null
  })
  notify(ok ? '分类已更新' : '分类更新失败', ok ? 'success' : 'error')
}

async function move(tool: WorkbenchTool, delta: number): Promise<void> {
  const next = tool.sortOrder + delta * 2
  const ok = await workbench.setLayout(tool.toolId, { sortOrder: Math.max(0, next) })
  if (!ok) notify('排序更新失败', 'error')
}
</script>

<template>
  <div class="ds-content">
    <!-- 页头 -->
    <div class="ds-page-head">
      <div>
        <h1 class="ds-page-title">工具管理</h1>
        <p class="ds-page-desc">工具清单、分类与启用状态都来自工作台数据库；修改后立即写入，重启不丢失。</p>
      </div>
      <div class="ds-page-actions">
        <button class="ds-btn" @click="router.push('/')">
          <UIcon name="i-heroicons-arrow-left" :size="15" /> 返回工作台
        </button>
      </div>
    </div>

    <div v-if="workbench.loading.value && !workbench.tools.value.length" class="ds-card ds-empty">
      正在读取工具注册表…
    </div>

    <template v-else>
      <div class="!mb-6"><WorkbenchConfigPanel /></div>

      <!-- 搜索 + 分类 -->
      <div class="ds-card !mb-6">
        <div class="ds-inline-actions !mb-4">
          <div class="w-72 max-w-full"><ToolSearchInput v-model="keyword" /></div>
          <span class="ml-auto text-[12px] ds-muted">
            已开启 {{ enabledGroup.length }} · 未开启 {{ disabledGroup.length }}
          </span>
        </div>
        <CategoryTabs
          :categories="categories"
          :model-value="activeCategory"
          @update:model-value="selectCategory"
        />
      </div>

      <!-- 已开启 -->
      <ToolGroupSection
        class="!mb-6"
        title="已开启"
        icon="i-heroicons-check-circle"
        description="悬停卡片右上角可直接切换开关"
        :tools="enabledGroup"
        switchable
        empty-title="没有已开启的工具"
        empty-description="换个筛选条件，或在下方开启工具。"
        @open="openTool"
        @toggle-enabled="toggleEnabled"
      >
        <template #footer="{ tool }">
          <div class="ds-inline-actions border-t pt-3" :style="{ borderColor: 'var(--ds-line-soft)' }">
            <AppSelect
              :model-value="tool.categoryOverride ?? ''"
              :options="categoryOptions.map((c) => ({ value: c.id, label: c.label }))"
              size="sm"
              class="!w-auto !max-w-[132px]"
              title="修改分类归属"
              @click.stop
              @update:model-value="(v) => changeCategory(tool, String(v))"
            />
            <button class="ds-icon-btn !h-7 !w-7 !rounded-lg" title="上移" @click.stop="move(tool, -1)">
              <UIcon name="i-heroicons-arrow-up" :size="13" />
            </button>
            <button class="ds-icon-btn !h-7 !w-7 !rounded-lg" title="下移" @click.stop="move(tool, 1)">
              <UIcon name="i-heroicons-arrow-down" :size="13" />
            </button>
            <button class="ds-btn ghost sm ml-auto" title="编辑展示信息" @click.stop="openEditor(tool)">
              <UIcon name="i-heroicons-pencil-square" :size="13" /> 编辑
            </button>
          </div>
        </template>
      </ToolGroupSection>

      <!-- 未开启 -->
      <ToolGroupSection
        class="!mb-6"
        title="未开启"
        icon="i-heroicons-x-circle"
        description="关闭的工具在所有入口都不可见，也不会被计入首页工具区"
        :tools="disabledGroup"
        switchable
        empty-title="没有未开启的工具"
        empty-description="所有工具都处于开启状态。"
        @open="openTool"
        @toggle-enabled="toggleEnabled"
      >
        <template #footer="{ tool }">
          <div class="border-t pt-3 text-[11px] ds-muted" :style="{ borderColor: 'var(--ds-line-soft)' }">
            默认分类：{{ categoryLabel(tool.effectiveCategory) }} · 点卡片右上角可重新开启
          </div>
        </template>
      </ToolGroupSection>
    </template>

    <ToolMetaEditor
      :open="editorOpen"
      :tool="editing"
      @close="editorOpen = false"
      @submit="submitMeta"
      @restore="restoreMeta"
    />
  </div>
</template>
