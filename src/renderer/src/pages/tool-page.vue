<script setup lang="ts">
/**
 * 工具页路由壳：实际的多开/标签/分栏由 ToolWorkspace 负责。
 * 启用校验仍保留在 router.beforeEach；这里只渲染工作区。
 */
import ToolWorkspace from '../components/tools/workspace/ToolWorkspace.vue'
import '../assets/tool-workspace.css'
import '../assets/tool-responsive.css'
</script>

<template>
  <ToolWorkspace />
</template>
