import { computed, ref, watch } from 'vue'
import type { Ref } from 'vue'
import { useWorkbenchStore } from '../stores/workbenchStore'
import type { WorkbenchTool } from '../../../shared/types/workbench'

export interface ToolCategoryOption {
  id: string
  label: string
  count: number
}

/**
 * 工具管理页 / Dashboard 工具区共用的分类、搜索与「已开启·未开启」分段。
 * 分类标签、排序以 workbench.db 的 menu_categories 为唯一真源（workbenchStore.categories），
 * count 仍按工具 effectiveCategory 实时统计；虚拟「全部」永远排第一。
 */
export function useToolFilter(tools: Ref<WorkbenchTool[]>) {
  const workbench = useWorkbenchStore()
  const keyword = ref('')
  const activeCategory = ref<string>('all')

  const categories = computed<ToolCategoryOption[]>(() => {
    const counts = new Map<string, number>()
    for (const t of tools.value) {
      const id = t.effectiveCategory
      counts.set(id, (counts.get(id) ?? 0) + 1)
    }
    const list: ToolCategoryOption[] = [
      { id: 'all', label: '全部', count: tools.value.length }
    ]
    // 严格以分类表为唯一真源：按 sortOrder 排序、label 来自表；
    // showInMenu=false 的分类仍可在 tabs 里筛选，只是不进菜单栏。
    for (const c of workbench.categories.value
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code))) {
      list.push({ id: c.code, label: c.label, count: counts.get(c.code) ?? 0 })
    }
    return list
  })

  // 选中分类被删除 / 改名后自动回退到「全部」（只看分类表，不含虚拟「全部」以外的兜底项）
  watch(workbench.categories, () => {
    const valid = workbench.categories.value.some((c) => c.code === activeCategory.value)
    if (activeCategory.value !== 'all' && !valid) {
      activeCategory.value = 'all'
    }
  })

  const filtered = computed<WorkbenchTool[]>(() => {
    const kw = keyword.value.trim().toLowerCase()
    return tools.value.filter((t) => {
      if (activeCategory.value !== 'all' && t.effectiveCategory !== activeCategory.value) {
        return false
      }
      if (!kw) return true
      const haystack = [t.name, t.description, ...(t.tags ?? [])].join(' ').toLowerCase()
      return haystack.includes(kw)
    })
  })

  const enabledGroup = computed(() => filtered.value.filter((t) => t.enabled))
  const disabledGroup = computed(() => filtered.value.filter((t) => !t.enabled))

  function selectCategory(id: string): void {
    activeCategory.value = id
  }

  return {
    keyword,
    activeCategory,
    categories,
    filtered,
    enabledGroup,
    disabledGroup,
    selectCategory
  }
}
