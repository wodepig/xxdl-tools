export enum ToolCategory {
  Development = 'development',
  Image = 'image',
  Text = 'text',
  Security = 'security',
  Data = 'data',
  Design = 'design'
}

export interface ToolDefinition {
  id: string
  name: string
  description: string
  icon: string
  category: ToolCategory
  accentColor: string
  route?: string
  rating?: number
  tags?: string[]
  configurable?: boolean
}

export interface CategorySection {
  id: string
  title: string
  icon: string
  color: string
  tools: ToolDefinition[]
}

/**
 * 工具展示元数据 —— 只用于 workbench.db 的 tool_registry 首次 seed。
 * 运行时唯一真源是数据库；本类型的意义是让 `Record<ToolId, ToolMeta>`
 * 在编译期强制每个工具都有完整展示信息，杜绝清单漂移。
 */
export interface ToolMeta {
  name: string
  description: string
  icon: string
  category: ToolCategory
  accentColor: string
  rating?: number
  tags?: string[]
}
