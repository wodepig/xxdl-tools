import { inject, onActivated, onDeactivated, ref, type InjectionKey, type Ref } from 'vue'

/** 由页面缓存外壳提供：缓存页面当前是否处于激活状态。 */
export const PAGE_ACTIVE_KEY: InjectionKey<Ref<boolean>> = Symbol('page-active')

export function usePageActive(): Ref<boolean> {
  return inject(PAGE_ACTIVE_KEY, ref(true))
}

/**
 * 缓存页面的激活/隐藏钩子；首次挂载不重复触发 onActivate。
 * 页面激活时刷新外部数据，隐藏时停止会影响全局路由/焦点的副作用。
 */
export function usePageLifecycle(hooks: {
  onActivate?: () => void | Promise<void>
  onDeactivate?: () => void | Promise<void>
}): void {
  let wasDeactivated = false
  onDeactivated(() => {
    wasDeactivated = true
    void hooks.onDeactivate?.()
  })
  onActivated(() => {
    if (!wasDeactivated) return
    wasDeactivated = false
    void hooks.onActivate?.()
  })
}
