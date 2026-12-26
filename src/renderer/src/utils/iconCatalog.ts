import { isIconName } from '../../../shared/icons'
import { resolveIcon } from './icons'

export interface CatalogIcon {
  name: string
  keywords: string[]
}

export interface CatalogSection {
  id: string
  label: string
  icons: CatalogIcon[]
}

function icons(entries: [string, string][]): CatalogIcon[] {
  return entries.map(([name, keywords]) => ({
    name,
    keywords: keywords.split(/\s+/).filter(Boolean)
  }))
}

/** 面向项目的精选图标；更完整的集合可通过选择器搜索访问。 */
export const ICON_CATALOG_SECTIONS: CatalogSection[] = [
  {
    id: 'common',
    label: '常用推荐',
    icons: icons([
      ['i-heroicons-folder', '文件夹 项目 目录'],
      ['i-lucide-folder-kanban', '文件夹 看板 分组'],
      ['i-lucide-rocket', '火箭 启动 发布 增长'],
      ['i-heroicons-star', '星标 重点 收藏'],
      ['i-lucide-target', '目标 靶心 计划'],
      ['i-lucide-lightbulb', '灯泡 灵感 想法'],
      ['i-lucide-layers', '图层 分层 模块'],
      ['i-lucide-briefcase-business', '公文包 商务 工作'],
      ['i-lucide-sparkles', '闪耀 智能 创意'],
      ['i-lucide-layout-dashboard', '看板 仪表盘 面板']
    ])
  },
  {
    id: 'development',
    label: '开发技术',
    icons: icons([
      ['i-lucide-code-xml', '代码 开发 编程'],
      ['i-lucide-terminal', '命令行 终端 脚本'],
      ['i-lucide-bug', '缺陷 调试 测试'],
      ['i-lucide-cpu', '芯片 处理器 硬件'],
      ['i-lucide-database', '数据库 数据存储'],
      ['i-lucide-server', '服务器 后端 部署'],
      ['i-lucide-git-branch', '分支 版本 仓库'],
      ['i-lucide-workflow', '流程 工作流 自动化'],
      ['i-lucide-blocks', '组件 积木 架构'],
      ['i-lucide-monitor', '电脑 桌面 前端'],
      ['i-lucide-smartphone', '手机 移动端 应用'],
      ['i-lucide-network', '网络 拓扑 连接']
    ])
  },
  {
    id: 'documents',
    label: '文档内容',
    icons: icons([
      ['i-lucide-file-text', '文件 文本 文档'],
      ['i-lucide-files', '文件 资料 多文档'],
      ['i-lucide-notebook-pen', '笔记 记录 写作'],
      ['i-lucide-book-open', '书籍 阅读 手册'],
      ['i-lucide-clipboard-list', '清单 任务 列表'],
      ['i-lucide-list-checks', '清单 勾选 检查'],
      ['i-lucide-newspaper', '新闻 资讯 报刊'],
      ['i-lucide-scroll-text', '卷轴 文稿 历史'],
      ['i-heroicons-document-text', '文档 文本 说明'],
      ['i-lucide-library', '资料库 图书馆 收藏']
    ])
  },
  {
    id: 'business',
    label: '数据与商业',
    icons: icons([
      ['i-lucide-chart-no-axes-column-increasing', '柱形图 统计 数据'],
      ['i-lucide-chart-line', '折线图 趋势 增长'],
      ['i-lucide-calculator', '计算 财务 预算'],
      ['i-lucide-presentation', '演示 汇报 幻灯片'],
      ['i-lucide-banknote', '现金 资金 财务'],
      ['i-lucide-handshake', '合作 商务 客户'],
      ['i-lucide-megaphone', '营销 宣传 推广'],
      ['i-lucide-shopping-bag', '商店 电商 购物'],
      ['i-lucide-wallet', '钱包 账户 资产'],
      ['i-lucide-receipt', '票据 账单 报销'],
      ['i-heroicons-arrow-trending-up', '趋势 上升 增长'],
      ['i-lucide-store', '门店 商店 零售']
    ])
  },
  {
    id: 'creative',
    label: '设计与创意',
    icons: icons([
      ['i-lucide-palette', '调色板 设计 色彩'],
      ['i-lucide-brush', '画笔 绘画 艺术'],
      ['i-lucide-pen-tool', '钢笔 矢量 设计'],
      ['i-lucide-image', '图片 图像 视觉'],
      ['i-lucide-camera', '相机 摄影 拍摄'],
      ['i-lucide-video', '视频 影像 媒体'],
      ['i-lucide-music', '音乐 音频 声音'],
      ['i-lucide-film', '电影 影视 剪辑'],
      ['i-lucide-clapperboard', '场记板 影片 制作'],
      ['i-lucide-paintbrush', '刷子 绘制 艺术'],
      ['i-lucide-mic-vocal', '麦克风 配音 录音'],
      ['i-lucide-headphones', '耳机 音频 播客']
    ])
  },
  {
    id: 'team',
    label: '组织与生活',
    icons: icons([
      ['i-lucide-users', '用户 团队 成员'],
      ['i-lucide-user-round', '个人 用户 人物'],
      ['i-lucide-graduation-cap', '学习 教育 毕业'],
      ['i-lucide-school', '学校 校园 教育'],
      ['i-lucide-heart', '喜欢 健康 爱心'],
      ['i-lucide-house', '家庭 首页 房屋'],
      ['i-lucide-map', '地图 地点 路线'],
      ['i-lucide-plane', '飞机 旅行 出差'],
      ['i-lucide-coffee', '咖啡 休息 生活'],
      ['i-lucide-trophy', '奖杯 成就 比赛'],
      ['i-lucide-compass', '指南针 方向 探索'],
      ['i-lucide-globe', '全球 世界 国际化']
    ])
  },
  {
    id: 'productivity',
    label: '工具与效率',
    icons: icons([
      ['i-lucide-wrench', '扳手 工具 维护'],
      ['i-lucide-hammer', '锤子 构建 修复'],
      ['i-lucide-settings-2', '设置 配置 齿轮'],
      ['i-lucide-package', '包裹 产品 交付'],
      ['i-lucide-archive', '归档 存档 收纳'],
      ['i-lucide-clock', '时间 时钟 进度'],
      ['i-lucide-calendar-days', '日历 计划 日程'],
      ['i-lucide-kanban', '看板 任务 敏捷'],
      ['i-lucide-shield-check', '安全 防护 校验'],
      ['i-lucide-key-round', '钥匙 权限 密钥'],
      ['i-lucide-mail', '邮件 消息 联系'],
      ['i-lucide-puzzle', '拼图 扩展 组件']
    ])
  },
  {
    id: 'tabler',
    label: 'Tabler 扩展',
    icons: icons([
      ['i-tabler-building-skyscraper', '大楼 企业 办公 楼宇'],
      ['i-tabler-building-bank', '银行 金融 机构'],
      ['i-tabler-briefcase-2', '公文包 商务 项目'],
      ['i-tabler-rocket', '火箭 启动 发布 增长'],
      ['i-tabler-bulb', '灵感 灯泡 创意'],
      ['i-tabler-target-arrow', '目标 箭靶 计划'],
      ['i-tabler-folder-star', '星标文件夹 重点项目'],
      ['i-tabler-notebook', '笔记本 记录 文档'],
      ['i-tabler-file-description', '说明文档 合同 描述'],
      ['i-tabler-terminal-2', '终端 命令行 开发'],
      ['i-tabler-server-2', '服务器 机房 后端'],
      ['i-tabler-chart-pie', '饼图 统计 占比'],
      ['i-tabler-report-analytics', '分析 报表 数据'],
      ['i-tabler-businessplan', '商业计划 方案 计划'],
      ['i-tabler-device-laptop', '笔记本电脑 设备 前端'],
      ['i-tabler-robot', '机器人 自动化 智能'],
      ['i-tabler-brain', '大脑 思考 智能'],
      ['i-tabler-topology-star-3', '拓扑 架构 网络'],
      ['i-tabler-api', '接口 API 开发'],
      ['i-tabler-palette', '调色板 设计 色彩'],
      ['i-tabler-camera', '相机 摄影 视觉'],
      ['i-tabler-users-group', '团队 成员 协作'],
      ['i-tabler-school', '学校 教育 学习'],
      ['i-tabler-heart', '爱心 喜欢 健康'],
      ['i-tabler-trophy', '奖杯 成就 荣誉'],
      ['i-tabler-settings', '设置 齿轮 配置'],
      ['i-tabler-package', '包裹 产品 交付'],
      ['i-tabler-world', '全球 世界 国际化'],
      ['i-tabler-diamond', '钻石 精品 品质'],
      ['i-tabler-presentation', '演示 汇报 分享']
    ])
  }
]

const CURATED_NAMES = new Set(
  ICON_CATALOG_SECTIONS.flatMap((section) => section.icons.map((icon) => icon.name))
)

export interface CatalogSearchResult {
  items: CatalogIcon[]
  total: number
}

/** 搜索只在精选目录内进行：匹配图标名称与中文关键词，不提供完整大图标库。 */
export function searchIconCatalog(rawQuery: string): CatalogSearchResult {
  const q = rawQuery.trim().toLowerCase()
  if (!q) return { items: [], total: 0 }
  const matched: CatalogIcon[] = []
  const seen = new Set<string>()
  for (const section of ICON_CATALOG_SECTIONS) {
    for (const icon of section.icons) {
      if (seen.has(icon.name)) continue
      const hit =
        icon.name.toLowerCase().includes(q) || icon.keywords.some((word) => word.includes(q))
      if (hit) {
        seen.add(icon.name)
        matched.push(icon)
      }
    }
  }
  return { items: matched, total: matched.length }
}

export function curatedIconCount(): number {
  return [...CURATED_NAMES].filter((name) => isIconName(name) && resolveIcon(name)).length
}
