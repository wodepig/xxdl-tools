export interface CornerMenuItem {
  id: 'layout' | 'categories' | 'menu-items' | 'app-settings' | 'profile'
  label: string
  icon: string
  routeName: 'settings' | 'settings-menu-items' | 'settings-categories' | 'settings-layout' | null
}

/**
 * 左下角悬浮菜单的视觉顺序（自上而下）。
 * 菜单整体锚定在入口上方、从下向上展开；个人资料紧邻底部快捷按钮。
 */
export const CORNER_MENU_ITEMS: readonly CornerMenuItem[] = [
  {
    id: 'layout',
    label: '菜单栏显示',
    icon: 'i-heroicons-adjustments-horizontal',
    routeName: 'settings-layout'
  },
  {
    id: 'categories',
    label: '工具分类维护',
    icon: 'i-heroicons-tag',
    routeName: 'settings-categories'
  },
  {
    id: 'menu-items',
    label: '菜单项管理',
    icon: 'i-heroicons-bars-3-bottom-left',
    routeName: 'settings-menu-items'
  },
  { id: 'app-settings', label: '应用设置', icon: 'i-heroicons-cog-6-tooth', routeName: 'settings' },
  { id: 'profile', label: '个人资料', icon: 'i-heroicons-user-circle', routeName: null }
]
