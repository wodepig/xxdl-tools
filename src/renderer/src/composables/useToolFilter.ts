import { computed, ref } from 'vue'
import type { Ref } from 'vue'
import type { WorkbenchTool } from '../../../shared/types/workbench'

export interface ToolCategoryOption {
  id: string
  label: string
  count: number
}

const CATEGORY_LABELS: Record<string, string> = {
  development: '开发工具',
  image: '图片处理',
  text: '文本处理',
  security: '安全加密',
  data: '数据转换',
  design: '设计创作'
}

/** 工具管理页 / Dashboard 工具区共用的分类、搜索与「已开启·未开启」分段 */
export function useToolFilter(tools: Ref<WorkbenchTool[]>) {
  const keyword = ref('')
  const activeCategory = ref<string>('all')

  const categories = computed<ToolCategoryOption[]>(() => {
    const map = new Map<string, number>()
    for (const t of tools.value) {
      const id = t.effectiveCategory
      map.set(id, (map.get(id) ?? 0) + 1)
    }
    const list: ToolCategoryOption[] = [
      { id: 'all', label: '全部', count: tools.value.length },
      ...Array.from(map.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([id, count]) => ({
          id,
          label: CATEGORY_LABELS[id] ?? id,
          count
        }))
    ]
    return list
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
