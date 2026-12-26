/** 固定项目快捷入口纯规则：只读取项目状态，不修改列表视图或业务数据。 */
export interface PinnedProjectState {
  id: string
  isArchived: boolean
  isDeleted: boolean
}

export interface PinnedProjectTarget {
  name: 'project'
  query: { view: 'active' | 'archived'; tab: 'projects'; project: string }
}

/** 任一固定分区超过 3 个条目时改为两列紧凑瓦片，3 个及以下保持单列完整行。 */
export function useDensePinnedGrid(count: number): boolean {
  return count > 3
}

export function pinnedProjectTarget(
  project: PinnedProjectState | null | undefined
): PinnedProjectTarget | null {
  if (!project || project.isDeleted) return null
  return {
    name: 'project',
    query: {
      view: project.isArchived ? 'archived' : 'active',
      tab: 'projects',
      project: project.id
    }
  }
}
