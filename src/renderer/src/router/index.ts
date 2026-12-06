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
          path: 'tools/:id',
          name: 'tool',
          component: () => {
            console.log('[router] Loading tool-page.vue')
            return import('../pages/tool-page.vue')
          }
        },
        {
          // 项目与工作管理：一级单入口，项目列表 / 详情 / 资料库 / 回收站都在页内 Tab
          path: 'projects',
          name: 'project',
          component: () => import('../pages/project/index.vue')
        },
        {
          // 工作台待办：独立 todo_item 表，与项目内工作项解耦
          path: 'todos',
          name: 'todo',
          component: () => import('../pages/todo/index.vue')
        },
        {
          // 跨项目任务列表：project_task 表，页面内用 ?task=<id> 下钻工作项界面
          path: 'tasks',
          name: 'tasks',
          component: () => import('../pages/tasks/index.vue')
        },
        {
          // 设置类页面：入口统一由 menu_items 表的 settings 父子项驱动
          path: 'settings',
          name: 'settings',
          component: () => import('../pages/settings/app.vue')
        },
        {
          path: 'settings/menu-items',
          name: 'settings-menu-items',
          component: () => import('../pages/settings/menu-items.vue')
        },
        {
          path: 'settings/categories',
          name: 'settings-categories',
          component: () => import('../pages/settings/categories.vue')
        },
        {
          path: 'settings/menu-layout',
          name: 'settings-layout',
          component: () => import('../pages/settings/menu-layout.vue')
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
