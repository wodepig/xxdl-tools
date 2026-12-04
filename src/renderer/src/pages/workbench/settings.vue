<script setup lang="ts">
/**
 * 工作台设置页：菜单项管理 / 工具分类维护 / 菜单栏显示配置。
 * 入口由 menu_items 表的内置项 workbench-settings 驱动，不硬编码到侧栏。
 */
import { onMounted } from 'vue'
import { useWorkbenchStore } from '../../stores/workbenchStore'
import StepSection from '../../components/common/StepSection.vue'
import MenuItemManager from '../../components/workbench/config/MenuItemManager.vue'
import ToolCategoryManager from '../../components/workbench/config/ToolCategoryManager.vue'
import MenuLayoutSettings from '../../components/workbench/config/MenuLayoutSettings.vue'

const workbench = useWorkbenchStore()

onMounted(() => {
  void workbench.ensureMenusLoaded()
})
</script>

<template>
  <div class="h-full overflow-y-auto p-7" :style="{ color: 'var(--text-primary)' }">
    <div class="mx-auto flex max-w-5xl flex-col gap-6">
      <div class="flex items-end justify-between gap-4">
        <div>
          <h1 class="text-2xl font-bold" :style="{ color: 'var(--text-primary)' }">工作台设置</h1>
          <p class="mt-1.5 text-[13px]" :style="{ color: 'var(--text-secondary)' }">
            菜单项、工具分类与菜单栏布局都保存在 workbench.db，重启后不会被默认配置覆盖。
          </p>
        </div>
        <div
          class="shrink-0 rounded-full px-3 py-1.5 text-[11px]"
          :style="{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-muted)' }"
        >
          配置驱动 · 数据库持久化
        </div>
      </div>

      <div
        v-if="workbench.menuError.value"
        class="rounded-xl border px-4 py-3 text-[13px]"
        style="border-color: rgba(239, 68, 68, 0.4); color: #ef4444; background-color: rgba(239, 68, 68, 0.08)"
      >
        菜单配置加载失败：{{ workbench.menuError.value }}
      </div>

      <div v-if="workbench.menuLoading.value && !workbench.menuItems.value.length" class="py-16 text-center text-[13px]" :style="{ color: 'var(--text-muted)' }">
        正在加载工作台配置…
      </div>

      <template v-else>
        <StepSection
          :index="1"
          title="菜单项管理"
          description="左侧 / 顶部 / 悬浮三种菜单栏共用同一组菜单项。可新增自定义入口、改名换图标、调整分组与顺序、控制显隐；内置项不可删除。"
        >
          <MenuItemManager />
        </StepSection>

        <StepSection
          :index="2"
          title="工具分类维护"
          description="分类用于 Dashboard 与工具管理页的筛选，并可单独控制是否展示到菜单栏。删除自定义分类时，归属它的工具会恢复默认分类。"
        >
          <ToolCategoryManager />
        </StepSection>

        <StepSection
          :index="3"
          title="菜单栏显示配置"
          description="选择菜单栏的显示位置与显示方式，与「应用设置 → 菜单栏显示」共用同一份配置，改动即时生效。"
        >
          <MenuLayoutSettings />
        </StepSection>
      </template>
    </div>
  </div>
</template>
