<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useWorkbenchStore } from '../../stores/workbenchStore'
import { useToolFilter } from '../../composables/useToolFilter'
import { useToast } from '../../composables/useToast'
import WorkbenchConfigPanel from '../../components/workbench/WorkbenchConfigPanel.vue'
import CategoryTabs from '../../components/workbench/CategoryTabs.vue'
import ToolSearchInput from '../../components/workbench/ToolSearchInput.vue'
import ToolGroupSection from '../../components/workbench/ToolGroupSection.vue'
import ToolMetaEditor from '../../components/workbench/ToolMetaEditor.vue'
import LoadingState from '../../components/common/LoadingState.vue'
import type { WorkbenchTool, ToolMetaPatch } from '../../../../shared/types/workbench'

const route = useRoute()
const router = useRouter()
const workbench = useWorkbenchStore()
const { notify } = useToast()
const { keyword, activeCategory, categories, enabledGroup, disabledGroup, selectCategory } =
  useToolFilter(workbench.tools)

// 侧栏分类入口跳转过来时带上 ?category=xxx
watch(
  () => route.query.category,
  (v) => {
    if (typeof v === 'string') activeCategory.value = v
  },
  { immediate: true }
)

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
  <div class="mx-auto max-w-[1240px] space-y-6 px-7 py-6">
    <!-- 页头 -->
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="text-[22px] font-bold" :style="{ color: 'var(--text-primary)' }">工具管理</h1>
        <p class="mt-1 text-[12px]" :style="{ color: 'var(--text-muted)' }">
          工具清单、分类与启用状态都来自工作台数据库；修改后立即写入，重启不丢失。
        </p>
      </div>
      <UButton color="neutral" variant="outline" @click="router.push('/')">
        返回工作台
      </UButton>
    </div>

    <LoadingState v-if="workbench.loading.value && !workbench.tools.value.length" label="正在读取工具注册表…" />

    <template v-else>
      <WorkbenchConfigPanel />

      <!-- 搜索 + 分类 -->
      <div class="flex flex-col gap-3">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="w-72">
            <ToolSearchInput v-model="keyword" placeholder="搜索工具名称、描述或标签…" />
          </div>
          <span class="text-[12px]" :style="{ color: 'var(--text-muted)' }">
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
          <div
            class="mt-3 flex flex-wrap items-center gap-1.5 border-t pt-3"
            :style="{ borderColor: 'var(--border)' }"
          >
            <select
              :value="tool.categoryOverride ?? ''"
              class="h-7 max-w-[110px] cursor-pointer rounded-lg border px-1.5 text-[11px] outline-none"
              :style="{ backgroundColor: 'var(--bg-base)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }"
              title="修改分类归属"
              @click.stop
              @change="changeCategory(tool, ($event.target as HTMLSelectElement).value)"
            >
              <option v-for="c in categoryOptions" :key="c.id" :value="c.id">{{ c.label }}</option>
            </select>
            <button
              class="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-card-hover)]"
              :style="{ color: 'var(--text-muted)' }"
              title="上移"
              @click.stop="move(tool, -1)"
            >
              <UIcon name="i-heroicons-arrow-up" size="13" />
            </button>
            <button
              class="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-card-hover)]"
              :style="{ color: 'var(--text-muted)' }"
              title="下移"
              @click.stop="move(tool, 1)"
            >
              <UIcon name="i-heroicons-arrow-down" size="13" />
            </button>
            <button
              class="ml-auto flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2 text-[11px] transition-colors hover:bg-[var(--bg-card-hover)]"
              :style="{ color: '#6366f1' }"
              title="编辑展示信息"
              @click.stop="openEditor(tool)"
            >
              <UIcon name="i-heroicons-pencil-square" size="13" />
              编辑
            </button>
          </div>
        </template>
      </ToolGroupSection>

      <!-- 未开启 -->
      <ToolGroupSection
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
          <div class="mt-3 border-t pt-3 text-[11px]" :style="{ borderColor: 'var(--border)', color: 'var(--text-muted)' }">
            默认分类：{{ categoryLabel(tool.effectiveCategory) }} · 悬停卡片右上角可重新开启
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
