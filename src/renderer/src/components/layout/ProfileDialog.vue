<script setup lang="ts">
/** 左下角个人资料弹窗：复用 ProjectModal 外壳 + ProfileEditor。 */
import ProjectModal from '../project/ProjectModal.vue'
import ProfileEditor from '../settings/ProfileEditor.vue'

defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <ProjectModal
    :open="open"
    title="个人资料"
    subtitle="显示在左侧栏左下角；头像和名称会保存在当前工作台数据里。"
    width="480px"
    @close="emit('close')"
  >
    <ProfileEditor compact @saved="emit('close')" />
  </ProjectModal>
</template>
