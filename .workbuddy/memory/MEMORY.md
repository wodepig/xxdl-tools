# 项目长期笔记：xxdl-tools（筱筱的工具箱 · 个人工作台）

## 技术栈与目录
Electron 39 + Vue 3.5 + TS 5.9 + electron-vite 5 + @nuxt/ui v4 + tailwind v4，pnpm。数据用内置 `node:sqlite` DatabaseSync（workbench.db），零原生模块。
- `main/`：index.ts 建窗；ipc/ 分模块；tools/ 每工具一个 handler；db/（连接/建表/迁移/仓储）；utils/ 纯工具。
- `shared/`：tools.ts=TOOL_IDS+TOOL_META 单一真源；types/ 类型与 *_IPC 常量；**index.ts 只导出 types**。
- `renderer/src/`：ipc/client.ts 聚合 → ipc/*.ts 工厂；stores/ 手写单例（无 Pinia）；components/{layout,workbench,settings,project,ui}；pages/{workbench,settings,tools,project}；assets/project.css 非 scoped。

## 关键约定
1. 新增工具：shared/tools.ts 注册（Record 编译期全覆盖）→ main/tools/{id}.ts → tools/index.ts 一行 → pages/tools/{id}.vue。运行时以 DB tool_registry LEFT JOIN tool_state 为真源。
2. SQLite：数据根目录指针 {userData}/xxdl-tools-data-dir.json；工具配置 data:get/set（tool_config 表），set 整对象覆盖。
3. 发版：package.json version + 设置版本文字 → build:win → commit "update version to X.Y.Z"。
4. 主题：settingsStore → workbench_config.app_settings，靠 data-theme（dark/light/system）；**默认 light**（DevDesk 浅色工作台），main.css/desk.css/project.css 均以 `:root`+`[data-theme='light']` 为浅色、`[data-theme='dark']` 为深色。
5. 既有大量 console.log，**不要顺手清理**。
6. 渲染层只用 UButton/UIcon + 原生表单控件，**禁用 UCheckbox/UInput/UTabs/UModal/USlider**（Nuxt runtime 报错）；UIcon/UButton 自动导入，不要手写 import。
7. 全局 CSS 变量只有 9 个（--bg-base/card/card-hover/sidebar/topbar、--border、--text-primary/secondary/muted）；--bg-elevated/--bg-hover/--primary/--bg-input **未定义禁用**；渐变/阴影硬编码 rgba()。新样式另有 `assets/desk.css` 的 `--ds-*` 独立设计系统（浅/深双主题），别混用。
8. CSP 禁 file:，图片转 base64；图片只走 jimp 5（无 webp）。
9. IPC 传参禁响应式对象（ipcClient 已 toPlain()）；直接调 ipcRenderer.invoke 会 "could not be cloned"。
10. 日志 utils/logger.ts（mlog/mwarn/merror），落盘 <根>/logs/xxdl-tools-YYYYMMDD.log；切目录后 resetLoggerCache()。
11. globalShortcut 窗口聚焦时也回调：主进程+渲染层双保险要标志位让路（quick-phrase 用 registered）。
12. autocrlf=true：**禁止 git checkout -- 回退文件**；新文件 LF；inline style 压过 scoped :hover，需变色写 CSS 类、选中态 :class。
13. store 单例三件套 Internal/instance/use；`<script setup>` 不能 export interface；弹层 fixed inset-0 自定义遮罩。

## 工具（13 个）
timestamp/json-formatter/har-viewer/base64/yingdao-study/watermark-manager/watermark/file-rename/image-watermark/video-watermark/image-hosting/fenxi-tools/quick-phrase。
- video-watermark：ffmpeg 运行时下载 cdn.npmmirror.com binaries/ffmpeg-static/b6.1.1（**不要 @ffmpeg-installer**）；覆盖模式先写 .wm-tmp.mp4 成功才替换；PCM/AC3→AAC。
- fenxi-tools：mysql2 非依赖，按需下载 {工作目录}/_driver/node_modules（**不要 pnpm add**）；外部 CJS 用 createRequire(join(app.getAppPath(),'package.json'))。

## 水印预设不变量
- 预设带 items（≤8 组），type/content 是首项镜像；读取侧 normalizeWatermarkItems()；多组只在 tile 生效；文字水印渲染层 Canvas 预渲染，textImages:{index,path}[] 显式下标；维护只在 watermark-manager，工具页挂 Picker，文案 utils/watermark-preset-view.ts。

## SQLite 工作台
- initDataRoot→initDatabase（openConnection→ensureSchema→migrate）。user_version=4 + schema_meta。
- ensureSchema 先于 migrate：新表只进 GLOBAL_DDL、seed 进 seedGlobal()，**migration 绝不建表**；新列索引须在 ensureColumn() 后建；ensureSchema 不 seed 空行。
- 15 张全局+专属业务表 + project_* 7 张；v4 已 DROP 26 张。契约冻结：data:*/settings:*/水印预设数组/quick-phrase 返回结构。
- 目录历史 UNIQUE(tool_id,slot,path)，上限 max_history_records 默认 20。窗口状态防抖 300ms。切库 switchDatabase→resetLoggerCache→cancelFfmpegDownload→refreshHotkeys。
- ExperimentalWarning: SQLite 与 GPU disk cache ERROR 均非致命。

## 工作台 UI
- /=dashboard、/tools；设置拆 4 页共享 SettingsPageShell。
- tool_registry.meta_json/customized 用 ensureColumn() 幂等补列；enabled 三链路：router.beforeEach（末尾 return true 防 TS7030）+ tool-page 校验 + AppLayout。
- 菜单/分类：menu_items(10 内置两级)+menu_categories(6 内置) INSERT OR IGNORE，customized=1 不覆盖；replaceMenuItems/replaceCategories 整批 diff，normalizeParentLinks() 清孤儿；删分类级联清 category_override。
- 布局真源=app_settings.menuPosition/menuDensity（left/top/floating × detailed/icons/text）；分类真源 workbenchStore.categories，**不要硬编码 LABELS/META**；虚拟「全部」=all 禁止入库。
- **2026-12-05 晚改为 DevDesk 外壳**：`frame:false`（main/index.ts）隐藏系统标题栏；AppTopBar/WorkbenchMenuBar/FloatingMenuBar/MenuBarContent 四个旧组件已删，改为 `DeskSidebar`/`DeskTopBar`/`DeskFloatingBar`/`DeskMenuContent` + `AppLayout` 的 `.ds-app/.ds-topbar/.ds-scroll`；顶栏 drag、交互元素 no-drag；细顶栏含面包屑 + 全局搜索(Ctrl+K) + 主题/设置/窗口控制。三种位置与密度仍以 app_settings 为真源。

## 项目与工作管理
- 非 tool；菜单 **project 转正、task 已删**（2026-12-05 晚由「待办」取代）；路由 `projects`(name project) + `todos`(name todo)。导航单轴：view(active/archived/trash) + Tab 固定 projects/assets；详情 detailActive 下钻，三栏工作台：顶部单行上下文条 + 任务 264px / 工作项 / 主提示词三栏各自 overflow-y-auto；index.vue 详情分支 overflow-hidden 提供固定高度。
- ProjectDetail.vue 参数化：`projectId=null`→未绑定项目模式（过滤 projectId===null、@ 用公共资料、写入 projectId=null）；undefined→项目页；string→指定项目。selected 按作用域过滤防串项。`pages/task/index.vue` 已删（unbound 参数化保留但无入口）。
- 表 project_* 7 张（不加 p_ 前缀）；SCHEMA_VERSION 保持 4、不迁移不 seed；project_dict/link 只建表；枚举走 shared/types/project.ts TS 常量。
- 契约 PROJECT_IPC 26 channel；仓储软删除级联靠查询时 EXISTS；ipc 逐字段白名单。
- 主提示词 prompt 唯一真源**不自动组装**；输入 @ 由 PromptMention.vue 展示当前项目资料候选（本地搜索、手动插入 `名称 @路径`），不写 project_link、不读文件、不展开；跳转/反向链接仍不做；快捷短语走 QuickPhraseBridge；资料恢复 DELETE_ASSET restore:true。
- UI 约定：project.css 有 --pf-tone-*/--pf-accent*（dark/light 双主题）；语义状态 .pf-tone-{neutral,info,success,warning,danger,muted}（色点+文字）；进度条 .pf-progress；紧凑行 .pf-row(-selected)、行内悬停操作 .pf-row-tools、搜索 .pf-search、筛选 .pf-filter(-active)、上下文链接 .pf-crumb、提示词填满 .pf-prompt-fill；映射函数在 form-utils.ts。**别硬编码 #6366f1/#f59e0b**。
- 删除确认统一 ProjectConfirmDialog.vue（**不可命名 ConfirmDialog.vue**，与 workbench 同名被自动导入忽略）；purge 传 danger。
- 派生刷新：projectStore.dataVersion 每次 refresh 自增；ProjectList loadSummaries 靠 watch(dataVersion, immediate)，**不要 setup 一次性调用**。
- 详情工作项中栏：搜索+排序(updated/sort/status)+键盘 ↑↓ 选中（itemListRef + onItemListKeydown + scrollIntoView nearest）。

## 工作台看板（2026-12-05）
- 首页 `pages/workbench/dashboard.vue` 已按 DevDesk 参考页重写为 **12 栅格 Bento**：趋势 span8 / 项目状态环图 span4 / 4 张 stat / 最近项目 span8 / 今日动态 span4 / 今日待办 span6（可勾选+快加）/ 工具排行 span6 / 常用工具 span12（搜索+分类 chip+固定/开关）。**不再有「任务」入口**；项目页/工具管理/待办页统一用 `desk.css` 的 `.ds-*`。
- 数据：`dashboard:get-overview` 单 channel 只读聚合（`main/db/repositories/dashboard.ts`），项目侧 active 视图 + 工具注册表/分类/目录历史 + **`todos: TodoStats` 与 `recentTodos`**（来自新 `todo_item` 表）；**不升版本、不迁移、不 seed**。渲染层 `ipc/dashboard.ts` + `useDashboardOverview.ts` + `client.ts.dashboard`。
- 图表纯手写 SVG（`components/desk/DeskDonut.vue` stroke-dasharray、`DeskTrend.vue` 堆叠柱）+ CSS 条形，**不引图表库**；配色走 `desk.css` 的 `--ds-*` 双主题变量，SVG 段色必须用 `:style` 绑定 var()（attribute 不解析）。旧 `components/dashboard/` 与 `dashboard.css` 保留未删但未引用。
- 项目页支持 `?project=<id>` 下钻、`?tab=assets` 切 Tab；看板卡片跳 `/projects`、`/todos`、`/tools/:id`。
- 口径：完成率=已完成工作项/全部工作项；趋势按**本地日期**分桶（不用 SQLite date()，UTC 会错一天），工具操作=tool_dir_history 记录数；工具排行只列 openCount>0；分类 label 查 menu_categories。

## DevDesk 样式与待办新表（2026-12-05）
- 参考页 = doubao.link 的「DevDesk · 个人项目工作台」：浅色 `#f4f6f8` + 白卡 + `#4f6ef7` + 14px 圆角 + 228px 侧栏 + 细 sticky 顶栏 + 12 栅格 Bento；抓取的 CSS 落在 `assets/desk.css`（`--ds-*` 双主题、`.ds-app/.ds-card/.ds-stat/.ds-chip/.ds-proj/.ds-tool/.ds-task/.ds-feed` 等）。
- `frame:false` 去掉系统标题栏；`index.html` title 与设置页关于文案改为「工作台」；UI 不再出现「筱筱的工具箱」。
- **待办 = 独立 `todo_item` 新表**（GLOBAL_DDL，SCHEMA_VERSION 仍 4、无迁移/seed）：`shared/types/todo.ts`(TODO_IPC 7 channel) → `main/db/repositories/todo.ts` → `main/ipc/todo.ts`(白名单) → `renderer/src/ipc/todo.ts` + `client.ts.todo` → `stores/todoStore.ts` → `pages/todo/index.vue`。软删除 + 回收站 purge；`seedGlobal()` 幂等删 `menu_items.id='task' AND customized=0`。
- 菜单/路由白名单 `task`→`todo`（待办 / todos）；`useToolNavigation`、WorkbenchMenuRouteName、DEFAULT 项同步；当前库已一次性改名并备份。
- 列表页改 ds：ProjectList 用 `.ds-proj`，tools.vue 与 ToolCard/ToolGrid/ToolGroupSection/CategoryTabs/ToolSearchInput/WorkbenchConfigPanel 全换 ds；项目详情三栏与设置页只随全局配色变化。

## 环境
- **`unset ELECTRON_RUN_AS_NODE && pnpm dev`**（否则 Electron 被当纯 Node）。
- build:win 不带镜像变量直接跑；偶发 ETIMEDOUT 直接 `pnpm exec electron-builder --win` 重试（缓存 %LOCALAPPDATA%\electron-builder\Cache）。
- Defender esbuild 抢锁已加 %LOCALAPPDATA%\Temp 排除。
- GPU disk cache 报错已用 disk-cache-size=0 + disable-gpu-cache 规避（main/index.ts，勿删）；自动更新 VITE_UPD_URL/SLUG 未配置自动禁用。

## 项目详情 6 Tab 与线索（2026-12-06）
- 详情页**不再是三栏**：`ProjectDetail.vue` 重写为参考页形态（头部 + 概览环图/4 指标/3 分布卡 + 6 Tab + 300px 侧栏）；旧 900 行三栏整体复制为 `TaskWorkbench.vue`，看板/列表点任务下钻，主提示词手写 / @ 提及 / 重要变更 / 快捷短语全部不变。
- 6 Tab：看板 / 列表 / 线索 / 提示词汇总 / 资料库 / 动态；新增 `assets/detail.css`（独立 `--pd-*` 双主题语义色 + `pd-*` 类名，**别混用 --ds-* 与全局 9 变量**）与 `components/project/detail/` 9 组件。SVG 段色走 CSS class / `:style` 的 `var()`（attribute 不解析）。
- 线索：新表 `project_lead`（GLOBAL_DDL，仍 `SCHEMA_VERSION=4`、不迁移不升级记录）；`shared/types/lead.ts`（`LEAD_IPC` 8 channel + 枚举 + `PROJECT_DICT_SEED`）→ `repositories/lead.ts` → `ipc/lead.ts`（白名单）→ `renderer/ipc/lead.ts` + `client.ts.lead` → `stores/leadStore.ts`（含字典读取）→ `DetailLeads.vue`。`convertLead()` 事务内真实 `createTask()` 并回写 converted，优先级 high/mid/low→3/2/1，重复转化与回收站线索拒绝。
- **`project_dict` 已启用并 seed 31 项**（6 类：lead_source/lead_status/lead_priority/project_tag/asset_category/asset_tag），`seedGlobal()` 用 `INSERT OR IGNORE`、`builtin=1 customized=0` 不覆盖用户项；`PROJECT_IPC.GET_DICTS` 只读。`project` 表用 `ensureColumn()` 幂等补 `tags_json`，`Project`/`ProjectDraft` 加 `tags: string[]`，详情页头部标签可增删。
- 动态 Tab 从任务/工作项/资料/线索/变更时间戳派生，不建日志表。新增表单统一原生控件 + UButton/UIcon（禁用 UInput/UCheckbox 等）。

## 项目导航与消息中心（2026-12-06 中午）
- **项目页无页头**：`pages/project/index.vue` 删除整块 `ds-page-head`（标题/视图 chip/项目列表·资料库 Tab），列表页与详情页都不渲染。`tab`/`view`/`detailActive` **全部由 `route.query` 派生**（`view=active|archived|trash`、`tab=projects|assets`、`project=<id>`），`watch(route.fullPath, immediate)` 同步 `store.setView()`（真正按视图查归档/回收站）与 `selectProject()`；项目不在当前视图时 `replace` 清 `project`。别再加本地 tab/view ref。
- **项目二级菜单写进 `menu_items`**：4 个内置子项 `project-list`/`project-assets`/`project-archived`/`project-trash`（`parentId='project'`，`group='main'`，sortOrder 0-3），共 13 行。`WorkbenchMenuItem.routeQuery?: Record<string,string>|null` → DB 列 `menu_items.route_query`（`ensureColumn` 幂等补，JSON），`seedWorkbenchMenus()` INSERT OR IGNORE 幂等生成，`WORKBENCH_MENU_CONFIG_VERSION=3`，`SCHEMA_VERSION` 仍 4。**不接受客户端写**：`MenuItemInput`/IPC 白名单无此字段，`replaceMenuItems` 的 ON CONFLICT 不更新该列（保留现值），`resetMenuItems` 用 DEFAULT 回填；菜单项管理页 `{...m}` 提交不会清 `parentId`。
- **navigate 带 query**：`DeskMenuContent`→DeskSidebar/DeskTopBar/DeskFloatingBar→AppLayout 全用 `(n,q)=>nav.navigate(n,q)`；`isActive()` 对带 routeQuery 子项按 `route.query` 规范化比对（view 默认 active / tab 默认 projects），详情页子项全不高亮；父项「项目」从别处/详情页点击时展开并顺带回默认列表。
- **详情页**：`ProjectDetail.vue` 删「项目列表/项目详情」面包屑；`DetailHead.vue` 操作 = 刷新 + 编辑（`ProjectModal`）+ 归档/恢复（`setProjectFlags` 后 `emit('archived')` → 父级 `emit('back')` 回列表）。
- **面包屑**：`composables/layout/useBreadcrumbs.ts` 生成 `Crumb[]`（工作台→页面→项目视图/项目名；工具页/设置子页有层级），`DeskTopBar` 渲染可点击 `.ds-crumb-link`，最后一级不可点。
- **顶栏右上**：去掉主题/设置按钮，加铃铛「消息」图标（`emit('toggleMessages')`）；侧栏底部主题按钮**保留**，设置仍从侧栏「设置」进。`DeskFloatingBar` 同样加消息按钮 + 可点击品牌回首页。
- **消息通知统一右下角**：`useToast` 模块级加 `history`(50 条上限, 最新在前)/`panelOpen`/`toggleMessages`/`closePanel`/`clearHistory`；`MessagePanel.vue` 固定 `right:20px bottom:20px` 340px 面板；`AppToast` 由右上改右下，面板开时 right 让位 372px。样式在 `desk.css` 的 `.ds-msg-*` / `.ds-crumb-link`。
