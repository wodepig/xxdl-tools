<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useWorkbenchStore } from '../stores/workbenchStore'

const route = useRoute()
const router = useRouter()
const workbench = useWorkbenchStore()

const tool = computed(() =>
  workbench.tools.value.find(
    (t) => t.toolId === route.params.id && t.enabled
  )
)
const component = ref()

// 二次校验：防 HMR / store 被绕过时仍能把被禁工具拦在动态 import 之外
watch(
  () => route.params.id,
  async (raw) => {
    const id = typeof raw === 'string' ? raw : ''
    if (!id) return
    await workbench.ensureLoaded()
    if (!workbench.isEnabled(id)) {
      router.replace('/')
      return
    }
    try {
      const mod = await import(`./tools/${id}.vue`)
      component.value = mod.default
    } catch {
      router.replace('/')
    }
  },
  { immediate: true }
)
</script>

<template>
  <div v-if="tool" class="flex h-full flex-col overflow-hidden" :style="{ backgroundColor: 'var(--bg-base)' }">
    <div class="flex-1 overflow-y-auto px-7 py-6">
      <component :is="component" />
    </div>
  </div>
</template>
