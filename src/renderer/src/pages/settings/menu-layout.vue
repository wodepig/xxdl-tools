<script setup lang="ts">
/** 设置 → 菜单栏显示：显示位置与显示方式，配置落 app_settings，改动即时生效。 */
import { onMounted } from 'vue'
import { useSettingsStore } from '../../stores/settingsStore'
import SettingsPageShell from '../../components/settings/SettingsPageShell.vue'
import MenuLayoutSettings from '../../components/workbench/config/MenuLayoutSettings.vue'

const settingsStore = useSettingsStore()

onMounted(() => {
  void settingsStore.loadSettings()
})
</script>

<template>
  <SettingsPageShell
    title="菜单栏显示"
    description="选择菜单栏的显示位置与显示方式。配置保存在 workbench.db 的 app_settings，切换后整个工作台立即生效。"
    badge="即时生效"
    narrow
  >
    <MenuLayoutSettings />
  </SettingsPageShell>
</template>
