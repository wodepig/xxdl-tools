<script setup lang="ts">
import { defineAsyncComponent, onMounted } from 'vue'
import PromptAssetPopover from './components/project/PromptAssetPopover.vue'

console.log('[App.vue] Script setup executing')

// 仅开发模式按需加载，生产构建会把整个开发工具 chunk 裁掉
const DevFloatingTools = import.meta.env.DEV
  ? defineAsyncComponent(() => import('./components/dev/DevFloatingTools.vue'))
  : null

onMounted(() => {
  console.log('[App.vue] Component mounted')
})
</script>

<template>
  <UApp>
    <router-view />
    <PromptAssetPopover />
    <component :is="DevFloatingTools" v-if="DevFloatingTools" />
  </UApp>
</template>
