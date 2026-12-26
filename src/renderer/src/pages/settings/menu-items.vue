<script setup lang="ts">
/** 设置 → 菜单项管理：菜单项的增删改、排序、显隐与上下级关系。 */
import { onMounted } from 'vue'
import { useWorkbenchStore } from '../../stores/workbenchStore'
import SettingsPageShell from '../../components/settings/SettingsPageShell.vue'
import MenuItemManager from '../../components/workbench/config/MenuItemManager.vue'

const workbench = useWorkbenchStore()

onMounted(() => {
  void workbench.ensureMenusLoaded()
})
</script>

<template>
  <SettingsPageShell
    title="菜单项管理"
    description="左侧 / 顶部 / 悬浮三种菜单栏共用一组菜单项。支持新增自定义入口、改名换图标、设置上下级、调整分组与顺序、控制显隐；内置项不可删除。左下角头像菜单中的个人资料与设置入口为固定入口，不在此列表内。"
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
      v-else-if="workbench.menuLoading.value && !workbench.menuItems.value.length"
      class="py-16 text-center text-[13px]"
      :style="{ color: 'var(--text-muted)' }"
    >
      正在加载菜单配置…
    </div>

    <MenuItemManager v-else />
  </SettingsPageShell>
</template>
