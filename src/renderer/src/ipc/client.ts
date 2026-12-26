import { invokeIpc } from './transport'
import { createWorkbenchApi } from './workbench'
import { createWorkbenchMenuApi } from './workbench-menu'
import { createProjectApi } from './project'
import { createTodoApi } from './todo'
import { createLeadApi } from './lead'
import { createDashboardApi } from './dashboard'
import { createSearchApi } from './search'
import { createBackupApi } from './backup'
import { createSystemApi } from './system'
import { createDocumentToolsApi } from './document-tools'
import { createImageHostingApi } from './image-hosting'
import { createFileRenameApi } from './file-rename'
import { createImageWatermarkApi } from './image-watermark'
import { createVideoWatermarkApi } from './video-watermark'
import { createQuickPhraseApi } from './quick-phrase'
import { createFenxiApi } from './fenxi-tools'
import { jwtKeyApi } from './jwt-key'

/**
 * 渲染层 IPC 唯一入口（纯聚合层）。
 *
 * 每个工具域的实现各自独立成文件，签名与 channel 不变：
 *  - system.ts         窗口 / 设置 / 数据目录 / 工具数据 / 通用调用 / 更新
 *  - document-tools.ts 影刀 / DOCX-PPT 水印 / JSON 格式化 / HAR
 *  - image-hosting.ts  图床
 *  - file-rename.ts    批量重命名
 *  - image-watermark.ts / video-watermark.ts 两个批量水印（含进度监听）
 *  - quick-phrase.ts   快捷短语
 *  - fenxi-tools.ts    分析云
 *  - workbench / workbench-menu 工作台与菜单
 *  - project.ts      项目与工作管理（项目 / 任务 / 工作项 / 变更 / 资料库）
 *  - todo.ts         工作台待办（todo_item 新表的轻量勾选清单）
 *  - dashboard.ts    工作台看板（项目 + 待办 + 工具的一次性只读聚合）
 *
 * 所有 invoke 经 transport 的 toPlain 解包；调用方仍只认 window.electron.ipcRenderer 这一条桥。
 */
export const ipcClient = {
  jwtKey: jwtKeyApi,
  // 系统级（窗口 / 设置 / 数据目录 / 工具数据 / 通用 invoke/send/on / 自动更新）
  ...createSystemApi(invokeIpc),

  // 影刀学习时长（顶层单方法）
  ...createDocumentToolsApi(invokeIpc),

  // 工作台：配置 / 工具状态 / 目录历史 / Dashboard / 工具管理（11 个方法，无菜单方法）
  workbench: createWorkbenchApi(invokeIpc),

  // 工作台菜单项 / 工具分类（7 个方法；显示位置与密度走 setSettings）
  workbenchMenu: createWorkbenchMenuApi(invokeIpc),

  // 项目与工作管理（项目 / 任务 / 工作项 / 变更 / 资料库）
  project: createProjectApi(invokeIpc),

  // 工作台待办（独立 todo_item 表）
  todo: createTodoApi(invokeIpc),

  // 项目线索（独立 project_lead 表）+ 分类/标记字典
  lead: createLeadApi(invokeIpc),

  // 工作台看板（只读聚合，单一方法）
  dashboard: createDashboardApi(invokeIpc),

  // 全局内容搜索（项目/任务/提示词/待办/线索/资料）
  search: createSearchApi(invokeIpc),

  // 数据备份 / 恢复 / JSON 导出
  backup: createBackupApi(invokeIpc),

  // 图床工具
  imageHosting: createImageHostingApi(invokeIpc),

  // 文件批量重命名
  fileRename: createFileRenameApi(invokeIpc),

  // 批量图片加水印（预设复用 watermark.getPresets / savePreset / deletePreset）
  imageWatermark: createImageWatermarkApi(invokeIpc),

  // 批量视频加水印（预设复用 watermark.getPresets）
  videoWatermark: createVideoWatermarkApi(invokeIpc),

  // 快捷短语批量管理
  quickPhrase: createQuickPhraseApi(invokeIpc),

  // 分析云工具（素材目录 + req.json 编排）
  fenxiTools: createFenxiApi(invokeIpc)
}
