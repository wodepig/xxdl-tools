import { ToolCategory } from './types/tool'

/**
 * 工具注册表 —— 整个应用的单一真源。
 *
 * 放在 src/shared/ 是因为主进程不能 import 渲染层的 data/tools.ts
 * （tsconfig.node.json 不含 renderer）。它同时驱动：
 *  - 主进程：自动建表、tool_registry seed、目录历史裁剪、清空全部工具数据
 *  - 渲染层：data/tools.ts 的 id 一致性断言
 *
 * 新增工具流程：先在这里加一行 → main/tools/{id}.ts 写 handler →
 * main/tools/index.ts 注册 → data/tools.ts 加展示定义 → pages/tools/{id}.vue 建页面。
 * 建表与 seed 由 TOOL_IDS 自动完成，无需手写 DDL。
 */
export const TOOL_IDS = [
  'timestamp',
  'json-formatter',
  'har-viewer',
  'base64',
  'yingdao-study',
  'watermark-manager',
  'watermark',
  'file-rename',
  'image-watermark',
  'video-watermark',
  'image-hosting',
  'fenxi-tools',
  'quick-phrase'
] as const

export type ToolId = (typeof TOOL_IDS)[number]

/** 表名前缀：连字符转下划线，统一 tool_ 前缀把工具命名空间与工作台全局表隔离 */
export function prefixOf(toolId: string): string {
  return `tool_${toolId.replace(/-/g, '_')}`
}

/** 工具默认分类（tool_registry seed 用；展示以 data/tools.ts 为准） */
export const CATEGORY_MAP: Record<ToolId, ToolCategory> = {
  timestamp: ToolCategory.Development,
  'json-formatter': ToolCategory.Development,
  'har-viewer': ToolCategory.Development,
  base64: ToolCategory.Security,
  'yingdao-study': ToolCategory.Development,
  'watermark-manager': ToolCategory.Image,
  watermark: ToolCategory.Image,
  'file-rename': ToolCategory.Image,
  'image-watermark': ToolCategory.Image,
  'video-watermark': ToolCategory.Image,
  'image-hosting': ToolCategory.Image,
  'fenxi-tools': ToolCategory.Data,
  'quick-phrase': ToolCategory.Text
}

/**
 * 目录历史「被动采集」点：配置对象里哪些路径是目录。
 * 支持 `a.b` 嵌套与 `a[].b` 数组两种写法。
 * 主动上报（用户每次选目录）由 workbench:record-dir 负责，两者互补。
 */
export const DIR_SLOTS: Partial<Record<ToolId, string[]>> = {
  'file-rename': ['lastRootDir', 'lastOutput.outputDir'],
  'image-watermark': ['lastRootDir', 'lastOutput.outputDir'],
  'video-watermark': ['lastRootDir', 'lastOutput.outputDir'],
  'quick-phrase': ['dataDir', 'lastImportDir', 'lastExportDir'],
  'fenxi-tools': ['workDir', 'driverDir', 'lastDirs[]'],
  'har-viewer': ['sessions[].path']
}

/** 供运行期自检：前缀必须唯一且只含 [a-z0-9_] */
export function validateToolIds(): string[] {
  const problems: string[] = []
  const seen = new Set<string>()
  for (const id of TOOL_IDS) {
    if (!/^[a-z0-9-]+$/.test(id)) problems.push(`非法 id: ${id}`)
    const p = prefixOf(id)
    if (seen.has(p)) problems.push(`前缀重复: ${p}`)
    seen.add(p)
  }
  return problems
}
