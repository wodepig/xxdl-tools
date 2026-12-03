import type { ToolDefinition, CategorySection } from '../../../shared/types/tool'
import { ToolCategory } from '../../../shared/types/tool'
import { TOOL_IDS } from '../../../shared/tools'

export const tools: ToolDefinition[] = [
  {
    id: 'timestamp',
    name: '时间戳转换',
    description: 'Unix 时间戳与日期互转，支持多种格式输出',
    icon: 'i-heroicons-clock',
    category: ToolCategory.Development,
    accentColor: '#10b981',
    rating: 4.8,
    tags: ['开发']
  },
  {
    id: 'json-formatter',
    name: 'JSON 格式化',
    description: 'JSON 格式化、压缩、校验与语法高亮，支持多会话管理',
    icon: 'i-heroicons-braces',
    category: ToolCategory.Development,
    accentColor: '#6366f1',
    rating: 4.9,
    tags: ['开发']
  },
  {
    id: 'har-viewer',
    name: 'HAR 查看',
    description: '打开并解析 HAR 文件，多文件同时查看请求/响应详情与耗时瀑布',
    icon: 'i-heroicons-wifi',
    category: ToolCategory.Development,
    accentColor: '#06b6d4',
    rating: 4.8,
    tags: ['开发']
  },
  {
    id: 'base64',
    name: 'Base64 编解码',
    description: 'Base64 编码/解码，支持图片转 Base64',
    icon: 'i-heroicons-hashtag',
    category: ToolCategory.Security,
    accentColor: '#ec4899',
    rating: 4.7,
    tags: ['安全']
  },
  {
    id: 'yingdao-study',
    name: '影刀学习时长',
    description: '影刀学习时长回溯计算，自动生成请求并发送',
    icon: 'i-heroicons-play-circle',
    category: ToolCategory.Development,
    accentColor: '#f59e0b',
    rating: 4.5,
    tags: ['开发', '业务']
  },
  {
    id: 'watermark-manager',
    name: '水印管理',
    description: '集中维护水印预设：内容组、透明度、平铺间距、旋转与缩放，两处加水印工具共用',
    icon: 'i-heroicons-swatch',
    category: ToolCategory.Image,
    accentColor: '#06b6d4',
    rating: 4.5,
    tags: ['水印', '预设']
  },
  {
    id: 'watermark',
    name: 'DOCX/PPT 水印添加',
    description: '给 Word/PPT 文档中的图片批量添加文字或图片水印',
    icon: 'i-heroicons-photo',
    category: ToolCategory.Image,
    accentColor: '#06b6d4',
    rating: 4.0,
    tags: ['图片', '文档']
  },
  {
    id: 'file-rename',
    name: '文件批量重命名',
    description: '递归遍历目录批量改名，支持前后缀追加、变量模板重排、查找替换，带改前改后预览',
    icon: 'i-heroicons-pencil-square',
    category: ToolCategory.Image,
    accentColor: '#8b5cf6',
    rating: 4.5,
    tags: ['图片', '文件']
  },
  {
    id: 'image-watermark',
    name: '批量图片加水印',
    description: '递归遍历目录批量给图片加水印，复用 DOCX/PPT 水印预设，支持覆盖/复制/输出到新目录',
    icon: 'i-heroicons-paint-brush',
    category: ToolCategory.Image,
    accentColor: '#06b6d4',
    rating: 4.5,
    tags: ['图片', '水印']
  },
  {
    id: 'video-watermark',
    name: '批量视频加水印',
    description: '批量给视频加水印，复用同一份水印预设，支持平铺与全屏移动水印，输出统一 MP4',
    icon: 'i-heroicons-video-camera',
    category: ToolCategory.Image,
    accentColor: '#f43f5e',
    rating: 4.5,
    tags: ['视频', '水印']
  },
  {
    id: 'image-hosting',
    name: '图床工具',
    description: '配置阿里云 OSS，粘贴图片自动上传，查看最近上传列表',
    icon: 'i-heroicons-cloud-arrow-up',
    category: ToolCategory.Image,
    accentColor: '#06b6d4',
    rating: 4.0,
    tags: ['图片', '图床']
  },
  {
    id: 'fenxi-tools',
    name: '分析云素材工具',
    description:
      '五步走：选工作目录 → 配 .env 连库 → 导入清单建素材目录 → 编辑 req.json → 查库汇总输出占位符模板',
    icon: 'i-heroicons-circle-stack',
    category: ToolCategory.Data,
    accentColor: '#8b5cf6',
    rating: 4.5,
    tags: ['数据', '业务']
  },
  {
    id: 'quick-phrase',
    name: '快捷短语批量管理',
    description:
      '分组管理常用短语，支持变量占位符、热度排序、批量操作与导入导出，一个分组对应一个 JSON 文件',
    icon: 'i-heroicons-chat-bubble-left-right',
    category: ToolCategory.Text,
    accentColor: '#6366f1',
    rating: 4.8,
    tags: ['文本', '效率']
  }
]

export const categories: CategorySection[] = [
  {
    id: 'all',
    title: '全部工具',
    icon: 'i-heroicons-squares-2x2',
    color: '#6366f1',
    tools
  },
  {
    id: ToolCategory.Development,
    title: '开发工具',
    icon: 'i-heroicons-code-bracket',
    color: '#6366f1',
    tools: tools.filter(t => t.category === ToolCategory.Development)
  },
  {
    id: ToolCategory.Security,
    title: '安全加密',
    icon: 'i-heroicons-shield-check',
    color: '#ec4899',
    tools: tools.filter(t => t.category === ToolCategory.Security)
  },
  {
    id: ToolCategory.Data,
    title: '数据转换',
    icon: 'i-heroicons-arrows-right-left',
    color: '#8b5cf6',
    tools: tools.filter(t => t.category === ToolCategory.Data)
  },
  {
    id: ToolCategory.Image,
    title: '图片处理',
    icon: 'i-heroicons-photo',
    color: '#10b981',
    tools: tools.filter(t => t.category === ToolCategory.Image)
  },
  {
    id: ToolCategory.Text,
    title: '文本处理',
    icon: 'i-heroicons-document-text',
    color: '#06b6d4',
    tools: tools.filter(t => t.category === ToolCategory.Text)
  }
]

// 注册表一致性自检：漏注册会导致该工具没有数据表 / 没有 tool_registry 记录。
// 只告警不抛错，避免新增工具时整个首页白屏。
const displayedIds = new Set(tools.map((t) => t.id))
const missingInUi = TOOL_IDS.filter((id) => !displayedIds.has(id))
const extraInUi = tools
  .map((t) => t.id)
  .filter((id) => !(TOOL_IDS as readonly string[]).includes(id))
if (missingInUi.length || extraInUi.length) {
  console.error('[tools] TOOL_IDS 与展示清单不一致', { missingInUi, extraInUi })
}
