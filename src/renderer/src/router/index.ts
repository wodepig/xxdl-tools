import { createRouter, createWebHashHistory } from 'vue-router'
import AppLayout from '../components/layout/AppLayout.vue'
import { useWorkbenchStore } from '../stores/workbenchStore'

console.log('[router] Creating router instance')

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    {
      path: '/',
      component: AppLayout,
      children: [
        {
          path: '',
          name: 'dashboard',
          component: () => {
            console.log('[router] Loading workbench/dashboard.vue')
            return import('../pages/workbench/dashboard.vue')
          }
        },
        {
          // 必须声明在 tools/:id 之前，否则 'tools' 会被当成工具 id
          path: 'tools',
          name: 'tool-manage',
          component: () => import('../pages/workbench/tools.vue')
        },
        {
          // 工作台设置页：入口由 menu_items 表的 workbench-settings 项驱动，不硬编码到侧栏
          path: 'workbench-settings',
          name: 'workbench-settings',
          component: () => import('../pages/workbench/settings.vue')
        },
        {
          path: 'tools/:id',
          name: 'tool',
          component: () => {
            console.log('[router] Loading tool-page.vue')
            return import('../pages/tool-page.vue')
          }
        },
        {
          path: 'settings',
          name: 'settings',
          component: () => {
            console.log('[router] Loading settings.vue')
            return import('../pages/settings.vue')
          }
        },
        { path: ':pathMatch(.*)*', redirect: '/' }
      ]
    }
  ]
})

/**
 * 全局生效的启用开关：被关闭的工具在组件解析 / 懒加载 chunk 之前就拦截。
 * ensureLoaded() 带 loadPromise 去重，避免守卫里并发发多次 IPC。
 */
router.beforeEach(async (to) => {
  console.log('[router] Navigating to:', to.path, 'name:', to.name)
  if (to.name === 'tool') {
    const store = useWorkbenchStore()
    await store.ensureLoaded()
    const id = String(to.params.id ?? '')
    if (!store.isEnabled(id)) return { name: 'dashboard' }
  }
  return true
})

router.afterEach((to) => {
  console.log('[router] Navigation completed:', to.path)
})

export default router
