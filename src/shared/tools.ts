import { ToolCategory } from './types/tool'
import type { ToolMeta } from './types/tool'

/**
 * 工作台注册表 —— 整个应用的单一真源。
 *
 * 放在 src/shared/ 是因为主、渲染两个 tsconfig 都 include 它，一份常量两处共用。
 * 它同时驱动：
 *  - 主进程：工具路由与注册表读取、目录历史裁剪、清空全部工具数据
 *  - 渲染层：工作台工具清单运行时以 workbench.db 为唯一真源，本文件提供默认值参考
 *
 * 新增工具流程：先在 TOOL_IDS 加一行 + TOOL_META 补一条展示信息，并新增 SQL 迁移
 * 写入 tool_registry / tool_state 等默认数据 → main/tools/{id}.ts 写 handler →
 * main/tools/index.ts 注册 → pages/tools/{id}.vue 建页面。不再自动建表或 seed；
 * TOOL_META 用 Record<ToolId, ToolMeta> 强制编译期全覆盖，漏一条直接报错。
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
  'quick-phrase',
  'url-formatter',
  'encoding-converter',
  'jwt-key'
] as const

export type ToolId = (typeof TOOL_IDS)[number]

/** 表名前缀：连字符转下划线，统一 tool_ 前缀把工具命名空间与工作台全局表隔离 */
export function prefixOf(toolId: string): string {
  return `tool_${toolId.replace(/-/g, '_')}`
}

/**
 * 工具展示元数据：工作台注册表默认值参考（初始行固化在 sql/001init.sql）。
 * 运行时清单以数据库为唯一真源；用户在工具管理页编辑后 customized=1。
 */
export const TOOL_META: Record<ToolId, ToolMeta> = {
  timestamp: {
    name: '时间戳转换',
    description: 'Unix 时间戳与日期互转，支持多种格式输出',
    icon: 'i-heroicons-clock',
    category: ToolCategory.Development,
    accentColor: '#10b981',
    rating: 4.8,
    tags: ['开发']
  },
  'json-formatter': {
    name: 'JSON 格式化',
    description: 'JSON 格式化、压缩、校验与语法高亮，支持多会话管理',
    icon: 'i-heroicons-braces',
    category: ToolCategory.Development,
    accentColor: '#6366f1',
    rating: 4.9,
    tags: ['开发']
  },
  'har-viewer': {
    name: 'HAR 查看',
    description: '打开并解析 HAR 文件，多文件同时查看请求/响应详情与耗时瀑布',
    icon: 'i-heroicons-wifi',
    category: ToolCategory.Development,
    accentColor: '#06b6d4',
    rating: 4.8,
    tags: ['开发']
  },
  base64: {
    name: 'Base64 编解码',
    description: 'Base64 编码/解码，支持图片转 Base64',
    icon: 'i-heroicons-hashtag',
    category: ToolCategory.Security,
    accentColor: '#ec4899',
    rating: 4.7,
    tags: ['安全']
  },
  'yingdao-study': {
    name: '影刀学习时长',
    description: '影刀学习时长回溯计算，自动生成请求并发送',
    icon: 'i-heroicons-play-circle',
    category: ToolCategory.Development,
    accentColor: '#f59e0b',
    rating: 4.5,
    tags: ['开发', '业务']
  },
  'watermark-manager': {
    name: '水印管理',
    description: '集中维护水印预设：内容组、透明度、平铺间距、旋转与缩放，两处加水印工具共用',
    icon: 'i-heroicons-swatch',
    category: ToolCategory.Image,
    accentColor: '#06b6d4',
    rating: 4.5,
    tags: ['水印', '预设']
  },
  watermark: {
    name: 'DOCX/PPT 水印添加',
    description: '给 Word/PPT 文档中的图片批量添加文字或图片水印',
    icon: 'i-heroicons-photo',
    category: ToolCategory.Image,
    accentColor: '#06b6d4',
    rating: 4.0,
    tags: ['图片', '文档']
  },
  'file-rename': {
    name: '文件批量重命名',
    description: '递归遍历目录批量改名，支持前后缀追加、变量模板重排、查找替换，带改前改后预览',
    icon: 'i-heroicons-pencil-square',
    category: ToolCategory.Image,
    accentColor: '#8b5cf6',
    rating: 4.5,
    tags: ['图片', '文件']
  },
  'image-watermark': {
    name: '批量图片加水印',
    description: '递归遍历目录批量给图片加水印，复用 DOCX/PPT 水印预设，支持覆盖/复制/输出到新目录',
    icon: 'i-heroicons-paint-brush',
    category: ToolCategory.Image,
    accentColor: '#06b6d4',
    rating: 4.5,
    tags: ['图片', '水印']
  },
  'video-watermark': {
    name: '批量视频加水印',
    description: '批量给视频加水印，复用同一份水印预设，支持平铺与全屏移动水印，输出统一 MP4',
    icon: 'i-heroicons-video-camera',
    category: ToolCategory.Image,
    accentColor: '#f43f5e',
    rating: 4.5,
    tags: ['视频', '水印']
  },
  'image-hosting': {
    name: '图床工具',
    description: '配置阿里云 OSS，粘贴图片自动上传，查看最近上传列表',
    icon: 'i-heroicons-cloud-arrow-up',
    category: ToolCategory.Image,
    accentColor: '#06b6d4',
    rating: 4.0,
    tags: ['图片', '图床']
  },
  'fenxi-tools': {
    name: '分析云素材工具',
    description:
      '五步走：选工作目录 → 配 .env 连库 → 导入清单建素材目录 → 编辑 req.json → 查库汇总输出占位符模板',
    icon: 'i-heroicons-circle-stack',
    category: ToolCategory.Data,
    accentColor: '#8b5cf6',
    rating: 4.5,
    tags: ['数据', '业务']
  },
  'quick-phrase': {
    name: '快捷短语批量管理',
    description:
      '分组管理常用短语，支持变量占位符、热度排序、批量操作与导入导出，一个分组对应一个 JSON 文件',
    icon: 'i-heroicons-chat-bubble-left-right',
    category: ToolCategory.Text,
    accentColor: '#6366f1',
    rating: 4.8,
    tags: ['文本', '效率']
  },
  'url-formatter': {
    name: 'URL 格式化工具',
    description: '解析 URL 结构、格式化查询参数，并支持百分号编码与解码互转',
    icon: 'i-heroicons-link',
    category: ToolCategory.Text,
    accentColor: '#0ea5e9',
    rating: 4.7,
    tags: ['文本', 'URL', '开发']
  },
  'encoding-converter': {
    name: '字符转码工具',
    description: '文本与 Base64、Unicode 转义、ISO-8859-1 字节互转，支持图片与 Base64 互转',
    icon: 'i-heroicons-language',
    category: ToolCategory.Text,
    accentColor: '#14b8a6',
    rating: 4.7,
    tags: ['文本', '编码', 'Base64']
  },
  'jwt-key': {
    name: 'JWT 密钥工具',
    description: '本地生成 HMAC/RSA/EC 密钥，签发和验证 JWT，不上传密钥',
    icon: 'i-heroicons-key',
    category: ToolCategory.Text,
    accentColor: '#f59e0b',
    rating: 4.6,
    tags: ['文本', 'JWT', '密钥']
  }
}

/** 工具默认分类：由 TOOL_META 派生，消灭第二套分类真源 */
export const CATEGORY_MAP: Record<ToolId, ToolCategory> = Object.fromEntries(
  TOOL_IDS.map((id) => [id, TOOL_META[id].category])
) as Record<ToolId, ToolCategory>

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
