<script setup lang="ts">
/** 路由页面缓存宿主：新页面默认按规范化完整路由自动记忆。 */
import { RouterView } from 'vue-router'
import type { Component, VNode } from 'vue'
import type { MenuPageMemoryController } from '../../composables/layout/menuPageMemory'
import { pageComponentProps, pageMemoryWrapper } from '../../composables/layout/pageMemoryComponent'

const props = defineProps<{ memory: MenuPageMemoryController }>()
const MAX_CACHED_PAGES = 64

function frameKey(route: Parameters<MenuPageMemoryController['cacheKey']>[0]): string {
  const key = props.memory.cacheKey(route)
  // 单例工作区跨子路由复用同一实例，其余页面每个规范化位置一份缓存。
  return `${key}@${props.memory.cacheVersion(key)}`
}
function wrappedType(component: VNode): Component {
  return pageMemoryWrapper(component.type as Component)
}
</script>

<template>
  <RouterView v-slot="{ Component, route: currentRoute }">
    <KeepAlive :max="MAX_CACHED_PAGES">
      <component
        :is="wrappedType(Component)"
        v-if="Component"
        :key="frameKey(currentRoute)"
        :route-snapshot="currentRoute"
        :live-route="memory.isLiveRoute(currentRoute)"
        :page-props="pageComponentProps(Component)"
      />
    </KeepAlive>
  </RouterView>
</template>
