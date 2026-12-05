<script setup lang="ts">
/** 设置 → 工具分类维护：分类展示元数据、是否进菜单栏、删除级联清理工具归属。 */
import { onMounted } from 'vue'
import { useWorkbenchStore } from '../../stores/workbenchStore'
import SettingsPageShell from '../../components/settings/SettingsPageShell.vue'
import ToolCategoryManager from '../../components/workbench/config/ToolCategoryManager.vue'

const workbench = useWorkbenchStore()

onMounted(() => {
  void workbench.ensureMenusLoaded()
})
</script>

<template>
  <SettingsPageShell
    title="工具分类维护"
    description="分类用于 Dashboard 与工具管理页的筛选，并可单独控制是否展示到菜单栏。删除自定义分类时，归属它的工具会恢复默认分类。"
    badge="数据库持久化"
  >
    <div
      v-if="workbench.menuError.value"
      class="rounded-xl border px-4 py-3 text-[13px]"
      style="border-color: rgba(239, 68, 68, 0.4); color: #ef4444; background-color: rgba(239, 68, 68, 0.08)"
    >
      菜单配置加载失败：{{ workbench.menuError.value }}
    </div>

    <div
      v-else-if="workbench.menuLoading.value && !workbench.categories.value.length"
      class="py-16 text-center text-[13px]"
      :style="{ color: 'var(--text-muted)' }"
    >
      正在加载工具分类…
    </div>

    <ToolCategoryManager v-else />
  </SettingsPageShell>
</template>
