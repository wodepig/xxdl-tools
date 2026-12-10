import type { Component } from 'vue'

/** 工具页动态组件定义缓存（组件定义，不是实例；标签切换仍保留各自实例） */
const modules = import.meta.glob<{ default: Component }>('../pages/tools/*.vue')
const cache = new Map<string, Component>()

export async function loadToolComponent(toolId: string): Promise<Component | null> {
  const cached = cache.get(toolId)
  if (cached) return cached
  const loader = modules[`../pages/tools/${toolId}.vue`]
  if (!loader) return null
  const mod = await loader()
  cache.set(toolId, mod.default)
  return mod.default
}
