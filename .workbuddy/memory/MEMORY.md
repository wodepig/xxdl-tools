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
4. 主题：settingsStore → workbench_config.app_settings，靠 data-theme（dark/light/system）。
5. 既有大量 console.log，**不要顺手清理**。
6. 渲染层只用 UButton/UIcon + 原生表单控件，**禁用 UCheckbox/UInput/UTabs/UModal/USlider**（Nuxt runtime 报错）；UIcon/UButton 自动导入，不要手写 import。
7. 全局 CSS 变量只有 9 个（--bg-base/card/card-hover/sidebar/topbar、--border、--text-primary/secondary/muted）；--bg-elevated/--bg-hover/--primary/--bg-input **未定义禁用**；渐变/阴影硬编码 rgba()。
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
- 菜单栏四组件；顶栏 drag 区域、菜单 no-drag；收起态二级菜单 flyout；横向容器别加 overflow-x-auto；wb-menu-active/wb-submenu 在 MenuBarContent scoped 里别删。

## 项目与工作管理
- 非 tool；菜单 project / task 均转正（**task=未绑定项目内容**）、todo 删；路由 projects(name project) + tasks(name task)。导航单轴：view(active/archived/trash) + Tab 固定 projects/assets；详情 detailActive 下钻，**2026-12-05 升级为三栏工作台**：顶部单行上下文条（面包屑+项目名+状态+描述）+ 任务 264px / 工作项 / 主提示词三栏各自 overflow-y-auto；index.vue 详情分支 overflow-hidden 提供固定高度。
- ProjectDetail.vue 参数化：`projectId=null`→未绑定项目模式（过滤 projectId===null、@ 用公共资料、写入 projectId=null）；undefined→项目页；string→指定项目。selected 按作用域过滤防串项。新页面 pages/task/index.vue 固定 active 视图、回收站复用 RecycleBin。无新表/新 IPC/迁移。
- 表 project_* 7 张（不加 p_ 前缀）；SCHEMA_VERSION 保持 4、不迁移不 seed；project_dict/link 只建表；枚举走 shared/types/project.ts TS 常量。
- 契约 PROJECT_IPC 26 channel；仓储软删除级联靠查询时 EXISTS；ipc 逐字段白名单。
- 主提示词 prompt 唯一真源**不自动组装**；输入 @ 由 PromptMention.vue 展示当前项目资料候选（本地搜索、手动插入 `名称 @路径`），不写 project_link、不读文件、不展开；跳转/反向链接仍不做；快捷短语走 QuickPhraseBridge；资料恢复 DELETE_ASSET restore:true。
- UI 约定：project.css 有 --pf-tone-*/--pf-accent*（dark/light 双主题）；语义状态 .pf-tone-{neutral,info,success,warning,danger,muted}（色点+文字）；进度条 .pf-progress；紧凑行 .pf-row(-selected)、行内悬停操作 .pf-row-tools、搜索 .pf-search、筛选 .pf-filter(-active)、上下文链接 .pf-crumb、提示词填满 .pf-prompt-fill；映射函数在 form-utils.ts。**别硬编码 #6366f1/#f59e0b**。
- 删除确认统一 ProjectConfirmDialog.vue（**不可命名 ConfirmDialog.vue**，与 workbench 同名被自动导入忽略）；purge 传 danger。
- 派生刷新：projectStore.dataVersion 每次 refresh 自增；ProjectList loadSummaries 靠 watch(dataVersion, immediate)，**不要 setup 一次性调用**。
- 详情工作项中栏：搜索+排序(updated/sort/status)+键盘 ↑↓ 选中（itemListRef + onItemListKeydown + scrollIntoView nearest）。

## 工作台看板（2026-12-05）
- 首页 `pages/workbench/dashboard.vue` 重写：6 KPI + 项目/工作项状态环图 + 14 天堆叠柱 + 项目进度下钻 + 工具排行/分类/最近打开，保留原工具区；三个「规划中」占位卡删除，旧 workbench 统计组件保留未删。
- 数据：`dashboard:get-overview` 单 channel 只读聚合（`main/db/repositories/dashboard.ts`），项目侧 active 视图 + 工具注册表/分类/目录历史；**不建表、不升版本、不迁移、不 seed**。渲染层 `ipc/dashboard.ts` + `composables/useDashboardOverview.ts` + `client.ts` 的 `dashboard` 分组。
- 图表纯手写 SVG（`DonutChart` 用 stroke-dasharray、`ActivityChart` 堆叠柱）+ CSS 条形，**不引图表库**；配色走 `assets/dashboard.css` 的 `--db-series-1..6`/`--db-tone-*` dark/light 双主题变量，SVG 段色必须用 `:style` 绑定 var()（attribute 不解析）。组件在 `components/dashboard/`，类型放 `utils.ts`（`<script setup>` 不 export interface）。
- 项目页支持 `?project=<id>` 下钻、`?tab=assets` 切 Tab；看板卡片跳 `/projects`、`/tasks`、`/tools/:id`。
- 口径：完成率=已完成工作项/全部工作项；趋势按**本地日期**分桶（不用 SQLite date()，UTC 会错一天），工具操作=tool_dir_history 记录数；工具排行只列 openCount>0；分类 label 查 menu_categories。

## 环境
- **`unset ELECTRON_RUN_AS_NODE && pnpm dev`**（否则 Electron 被当纯 Node）。
- build:win 不带镜像变量直接跑；偶发 ETIMEDOUT 直接 `pnpm exec electron-builder --win` 重试（缓存 %LOCALAPPDATA%\electron-builder\Cache）。
- Defender esbuild 抢锁已加 %LOCALAPPDATA%\Temp 排除。
- GPU disk cache 报错已用 disk-cache-size=0 + disable-gpu-cache 规避（main/index.ts，勿删）；自动更新 VITE_UPD_URL/SLUG 未配置自动禁用。
