import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useProjectStore } from '../../stores/projectStore'
import { useWorkbenchStore } from '../../stores/workbenchStore'

/**
 * 顶栏面包屑：按当前目录（路由 + 项目页 URL query）生成层级路径。
 * 每一级带 routeName / query 的都可点击，最后一级是当前所在位置（不可点）。
 */
export interface Crumb {
  label: string
  routeName?: string
  query?: Record<string, string>
}

const PAGE_LABELS: Record<string, string> = {
  dashboard: '首页总览',
  'tool-manage': '工具管理',
  tool: '工具',
  project: '项目',
  todo: '待办',
  tasks: '任务',
  settings: '应用设置',
  'settings-menu-items': '菜单项管理',
  'settings-categories': '工具分类维护',
  'settings-layout': '菜单栏显示'
}

const SETTINGS_SUB = new Set([
  'settings-menu-items',
  'settings-categories',
  'settings-layout'
])

export function useBreadcrumbs() {
  const route = useRoute()
  const projectStore = useProjectStore()
  const workbench = useWorkbenchStore()

  const crumbs = computed<Crumb[]>(() => {
    const name = String(route.name ?? '')
    const out: Crumb[] = [{ label: '工作台', routeName: 'dashboard' }]

    if (name === 'tasks') {
      const tid = typeof route.query.task === 'string' ? route.query.task : ''
      if (tid) {
        const t = projectStore.tasks.value.find((x) => x.id === tid)
        // 任务详情收到 3 级：工作台 / 项目名 / 任务名（未绑定项目时用「任务」占位）
        if (t?.projectId) {
          const p = projectStore.projects.value.find((x) => x.id === t.projectId)
          out.push({
            label: p?.name ?? '项目详情',
            routeName: 'project',
            query: { view: 'active', tab: 'projects', project: t.projectId }
          })
        } else {
          out.push({ label: '任务', routeName: 'tasks' })
        }
        out.push({ label: t?.title ?? '工作项' })
      } else {
        out.push({ label: '任务列表' })
      }
      return out
    }

    if (name === 'project') {
      const view =
        route.query.view === 'archived' || route.query.view === 'trash'
          ? String(route.query.view)
          : 'active'
      const tab = route.query.tab === 'assets' ? 'assets' : 'projects'
      const pid = typeof route.query.project === 'string' ? route.query.project : ''
      const tid = typeof route.query.task === 'string' ? route.query.task : ''

      out.push({
        label: '项目',
        routeName: 'project',
        query: { view: 'active', tab: 'projects' }
      })
      if (pid) {
        const p = projectStore.projects.value.find((x) => x.id === pid)
        if (tid) {
          // 下钻到任务详情：项目名保持可点击，返回项目详情 6 Tab 界面
          out.push({
            label: p?.name ?? '项目详情',
            routeName: 'project',
            query: { view: 'active', tab: 'projects', project: pid }
          })
          const t = projectStore.tasks.value.find((x) => x.id === tid)
          out.push({ label: t?.title ?? '任务详情' })
        } else {
          out.push({ label: p?.name ?? '项目详情' })
        }
      } else if (view === 'archived') {
        out.push({ label: '归档', routeName: 'project', query: { view: 'archived', tab: 'projects' } })
      } else if (view === 'trash') {
        out.push({ label: '回收站', routeName: 'project', query: { view: 'trash', tab: 'projects' } })
      } else if (tab === 'assets') {
        out.push({ label: '资料库', routeName: 'project', query: { view: 'active', tab: 'assets' } })
      } else {
        out.push({ label: '项目列表', routeName: 'project', query: { view: 'active', tab: 'projects' } })
      }
      return out
    }

    if (name === 'tool') {
      const id = String(route.params.id ?? '')
      out.push({ label: '工具管理', routeName: 'tool-manage' })
      const tool = workbench.enabledTools.value.find((t) => t.toolId === id)
      out.push({ label: tool?.name ?? (id || '工具详情') })
      return out
    }

    if (SETTINGS_SUB.has(name)) {
      out.push({ label: '应用设置', routeName: 'settings' })
      out.push({ label: PAGE_LABELS[name] ?? name })
      return out
    }

    out.push({ label: PAGE_LABELS[name] ?? '工作台' })
    return out
  })

  return { crumbs }
}
