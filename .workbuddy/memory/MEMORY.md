# 项目长期笔记：xxdl-tools（工作台）

## 技术栈与目录
Electron 39 + Vue 3.5 + TS 5.9 + electron-vite 5 + @nuxt/ui v4 + tailwind v4，pnpm。内置 `node:sqlite` DatabaseSync（workbench.db），零原生模块。
- `main/`：index.ts 建窗；ipc/ 分模块；tools/ 每工具一个 handler；db/（连接/建表/仓储）；utils/。
- `shared/`：tools.ts=TOOL_IDS+TOOL_META 单一真源；types/ 类型与 *_IPC 常量；index.ts 只导出 types。
- `renderer/src/`：ipc/client.ts 聚合 → ipc/*.ts 工厂；stores/ 手写单例（无 Pinia）；components/{layout,workbench,settings,project,project/detail,desk,common}；pages/；assets/{main,desk,project,detail}.css 非 scoped。

## 关键约定
1. 新增工具：shared/tools.ts 注册（Record 全覆盖）→ main/tools/{id}.ts → tools/index.ts → pages/tools/{id}.vue。运行时以 DB tool_registry LEFT JOIN tool_state 为真源。
2. 数据根 {userData}/xxdl-tools-data-dir.json；工具配置 data:get/set（tool_config），set 整对象覆盖。
3. 发版：package.json version + 设置版本文字 → build:win → commit "update version to X.Y.Z"。
4. 主题 settingsStore → workbench_config.app_settings，靠 data-theme；**默认 light**；main/desk/project/detail.css 均 `:root`+`[data-theme='light']` 浅色、`[data-theme='dark']` 深色。
5. 既有大量 console.log，**不要顺手清理**。
6. 渲染层只用 UButton/UIcon + 原生表单控件，**禁用 UCheckbox/UInput/UTabs/UModal/USlider**；自动导入，别手写 import。
7. 全局 CSS 变量只有 9 个（--bg-base/card/card-hover/sidebar/topbar、--border、--text-primary/secondary/muted）；--bg-elevated/--bg-hover/--primary/--bg-input **未定义禁用**；独立设计系统 desk.css `--ds-*`、detail.css `--pd-*`、project.css `--pf-*` 均双主题，**别混用**；渐变/阴影硬编码 rgba()。
8. CSP 禁 file:，图片转 base64；图片只走 jimp 5（无 webp）。
9. IPC 传参禁响应式对象（ipcClient 已 toPlain()）。
10. 日志 utils/logger.ts（mlog/mwarn/merror），落盘 <根>/logs/；切目录后 resetLoggerCache()。
11. globalShortcut 聚焦窗口也回调：主进程+渲染层双保险要标志位让路（quick-phrase 用 registered）。
12. autocrlf=true：**禁止 git checkout -- 回退**；新文件 LF；inline style 压过 scoped :hover，需变色写 CSS 类、选中态 :class。
13. store 单例三件套 Internal/instance/use；`<script setup>` 不能 export interface；弹层 fixed inset-0 自定义遮罩。

## 工具（13）
timestamp/json-formatter/har-viewer/base64/yingdao-study/watermark-manager/watermark/file-rename/image-watermark/video-watermark/image-hosting/fenxi-tools/quick-phrase。
- video-watermark：ffmpeg 运行时下载 cdn.npmmirror.com binaries/ffmpeg-static/b6.1.1（**不要 @ffmpeg-installer**）；覆盖模式先写 .wm-tmp.mp4 成功才替换；PCM/AC3→AAC。
- fenxi-tools：mysql2 非依赖，按需下载 {工作目录}/_driver/node_modules（**不要 pnpm add**）；外部 CJS 用 createRequire(join(app.getAppPath(),'package.json'))。

## 水印预设不变量
预设带 items（≤8 组），type/content 是首项镜像；读取侧 normalizeWatermarkItems()；多组只在 tile 生效；文字水印渲染层 Canvas 预渲染，textImages:{index,path}[] 显式下标；维护只在 watermark-manager，工具页挂 Picker，文案 utils/watermark-preset-view.ts。

## SQLite 与数据契约
- initDataRoot→initDatabase（openConnection→ensureSchema→migrate）。**user_version=4 恒定** + schema_meta；新表只进 GLOBAL_DDL、seed 进 seedGlobal()，**migration 绝不建表**；新列 ensureColumn() 幂等补、索引须补列后建；**不升版本、不写迁移/升级记录**。
- 15 张全局+专属表 + project_* 7 张 + todo_item/project_lead/project_dict；v4 已 DROP 26 张。契约冻结：data:*/settings:*/水印预设数组/quick-phrase 返回结构。
- project_dict seed 31 项（6 类），INSERT OR IGNORE、builtin=1 customized=0 不覆盖用户项；project_link 只建表不读写；project.tags_json 用 ensureColumn 补。
- 目录历史 UNIQUE(tool_id,slot,path)，上限 max_history_records 默认 20。窗口状态防抖 300ms。切库 switchDatabase→resetLoggerCache→cancelFfmpegDownload→refreshHotkeys。ExperimentalWarning: SQLite 与 GPU disk cache ERROR 均非致命。

## 工作台 UI / DevDesk 外壳
- /=dashboard、/tools；设置拆 4 页共享 SettingsPageShell。参考 doubao.link「DevDesk」：浅色 #f4f6f8 + 白卡 + #4f6ef7 + 14px 圆角 + 228px 侧栏 + 12 栅格 Bento；CSS 落 desk.css（`--ds-*` 双主题、`.ds-*`）。
- `frame:false` 隐藏系统标题栏；UI 不再出现「筱筱的工具箱」。外壳 = DeskSidebar/DeskTopBar/DeskFloatingBar/DeskMenuContent + AppLayout 的 .ds-app/.ds-topbar/.ds-scroll；顶栏 drag、交互元素 no-drag。位置/密度以 app_settings.menuPosition/menuDensity 为真源。
- 顶栏 = 可点击面包屑（useBreadcrumbs）+ 全局搜索(Ctrl+K) + 铃铛「消息」+ 窗口控制；主题/设置按钮已取消。通知统一右下角：useToast 模块级 history(50)/panelOpen + MessagePanel.vue + AppToast（面板开时 right 让位 372px）。
- enabled 三链路：router.beforeEach（末尾 return true 防 TS7030）+ tool-page 校验 + AppLayout。tool_registry.meta_json/customized 用 ensureColumn 补。
- 菜单/分类：menu_items(13 内置两级)+menu_categories(6) INSERT OR IGNORE，customized=1 不覆盖；replace 整批 diff，normalizeParentLinks() 清孤儿；分类真源 workbenchStore.categories，**不要硬编码 LABELS/META**；虚拟「全部」=all 禁止入库。
- 侧栏收起靠 useSidebarState 的 `userExpanded` 优先态（清 narrow）+ `.ds-side-expand` 展开按钮；density computed 兜住 setMenuDensity 异步窗口。

## 首页看板（2026-12-05）
- dashboard.vue = 12 栅格 Bento（趋势/项目状态环图/4 stat/最近项目/今日动态/今日待办/工具排行/常用工具），**无「任务」入口**。
- `dashboard:get-overview` 单 channel 只读聚合（repositories/dashboard.ts），不升版本；图表纯手写 SVG（DeskDonut/DeskTrend），**不引图表库**；SVG 段色必须 `:style` 绑定 var()。
- 口径：完成率=已完成工作项/全部；趋势按**本地日期**分桶（不用 SQLite date()）；工具操作=tool_dir_history 记录数；排行只列 openCount>0。

## 待办（2026-12-05 起，2026-12-06 优化）
- 独立 `todo_item` 表全链路：types/todo.ts(TODO_IPC 7) → repo → ipc 白名单 → renderer/ipc → client.todo → todoStore → pages/todo；软删除 + 回收站 purge。菜单/路由白名单 `task`→`todo`。
- 按参考页 #todos 优化：常驻快捷创建行（标题+优先级+项目，回车连续录入，「更多」展开截止/备注）、创建日期、项目 chip、优先级短标签、备注弱化、常显文字操作。
- **转任务**：真实 `createTask()` + 原待办软删进回收站（high/mid/low→3/2/1、dueAt→endAt、note→description），弹层可改项目/标题/描述；零新表/零 channel/零迁移。

## 项目与工作管理
- 非 tool；菜单 **project 转正、task 已删**（由「待办」取代）；路由 projects(name project) + todos(name todo) + tasks。**项目页无页头**：tab/view/detailActive 全部由 route.query 派生，watch(route.fullPath, immediate) 同步 store.setView() 与 selectProject()；项目不在当前视图时 replace 清 project。别加本地 tab/view ref。
- 项目二级菜单写进 menu_items：4 内置子项（parentId='project'）。`WorkbenchMenuItem.routeQuery?` → DB 列 route_query，seed 生成，WORKBENCH_MENU_CONFIG_VERSION=3；**不接受客户端写**。
- 表 project_* 7 张（不加 p_ 前缀）；枚举走 shared/types/project.ts TS 常量。契约 PROJECT_IPC 26+ channel；仓储软删除级联靠查询时 EXISTS；ipc 逐字段白名单。
- 主提示词 prompt 唯一真源**不自动组装**；@ 由 PromptMention.vue 展示资料候选（本地搜索、手动插入 `名称 @路径`），不写 project_link、不读文件；快捷短语走 QuickPhraseBridge。
- UI：project.css 的 --pf-tone-*/--pf-accent*、.pf-* 类；**别硬编码 #6366f1/#f59e0b**。删除确认统一 ProjectConfirmDialog.vue（**不可命名 ConfirmDialog.vue**）；purge 传 danger。
- 派生刷新：projectStore.dataVersion 每次 refresh 自增；ProjectList loadSummaries 靠 watch(dataVersion, immediate)，**不要 setup 一次性调用**。

## 项目详情页 6 Tab / 线索（2026-12-06）
- ProjectDetail.vue = 头部（DetailHead）+ 概览环图/4 指标/3 分布卡 + **6 Tab** + 300px 侧栏；点任务下钻 TaskWorkbench.vue。
- 6 Tab：看板/任务/线索/提示词汇总/资料库/动态（TabKey 用 task）。DetailList 任务 Tab 自带行内新建表单；DetailBoard 只读分组、无新增按钮。detail.css（`--pd-*` 双主题 + pd-* 类名）+ components/project/detail/ 9 组件。
- 线索：project_lead 表（GLOBAL_DDL，仍 v4）；shared/types/lead.ts（LEAD_IPC 8 + PROJECT_DICT_SEED）→ repo → ipc 白名单 → leadStore → DetailLeads.vue。`convertLead()` 事务内真实 createTask() 并回写 converted，high/mid/low→3/2/1，重复转化与回收站线索拒绝。
- 动态 Tab 从任务/工作项/资料/线索/变更时间戳派生，不建日志表。

## 一级「任务」菜单与 TaskWorkbench（2026-12-06 起）
- 一级菜单 tasks（main 组 sortOrder=3）+ todos；menu_items seed 生成，v4 不变。todo_item 待办完全独立。
- pages/tasks/index.vue：跨项目任务列表（active 项目任务 + 未绑定项目任务），页头新建 + chip + 项目下拉 + 搜索；`?task=<id>` 下钻。任务行有「收藏」按钮（复用 settingsStore.pinnedTasks/isTaskPinned/toggleTaskPinned，@click.stop），侧栏「收藏任务」区块从 projectStore 派生、**不写 menu_items**；文案统一「收藏」（工具固定仍叫「已固定」）。
- **TaskWorkbench.vue 两栏**（页面内下钻，props 仅 taskId）：任务信息头 + 左工作项（搜索/排序/↑↓/CRUD）+ 右提示词时间线。项目详情看板/任务 Tab 与任务页共用。
- **提示词模型零新表**：v1=`WorkItem.prompt`（手写主提示词，唯一真源，可编辑/复制/@/快捷短语），v2+=`WorkItemChange` 重要迭代（CRUD、标题可空）。GET_CHANGE_COUNTS 只读聚合（project_change GROUP BY work_item_id）→ projectStore.changeCounts；记录数 = 有 prompt 的工作项数 + 变更数。时间线倒序（最新在上、v1 沉底）。
- 记录迭代就地展开 `.tk-inline-form`（非弹窗，可选信息弱化、强调输入框），编辑仍走 ProjectModal，删除二次确认。样式 `.tk-*` 追加在 desk.css（用 `--ds-*` 双主题，别混用 --pd-*/--pf-*）；任务页显式 import desk.css + project.css。

## 工作项界面布局切换（2026-12-07，持续调整）
- 顶部 `.tk-mode-switch`：列表模式（默认，左工作项/右提示词时间线）↔ 聚焦编辑模式（左栏隐藏、工作项改头部下拉）。
- **两布局共用同一份提示词模块 DOM**（内联表单/v2+ 卡片/v1 卡片只写一次，都在 `.tk-timeline`），只靠 `.tk-grid.is-focus` / `.tk-timeline.is-focus` 切 CSS + 少量 `v-if="isFocus"` 分支；列表模式 DOM 顺序与交互零回归。**不要抽组件或复制模板**。
- 偏好纯 UI，存 localStorage `xxdl-tools:task-workbench-layout`（readLayoutPref/persistLayoutPref 全程 try/catch）；**不写 app_settings / 不动 DB/IPC 契约**。
- **聚焦模式最新设计（2026-12-07）**：头部只留当前工作项下拉（状态下拉 + 记录提示词按钮**已取消**）；主区域拆**两个可折叠区块**，各一条 `.tk-history-toggle` 折叠栏：
  1. **提示词编辑器** = `.tk-inline-form` 常驻、flex 撑满主区域；内含 `.tk-meta-toggle`「可选信息」折叠开关（默认收起，标题/分类/排序）。
  2. **提示词历史** = `.tk-history-block`（v2+ 迭代 + **收回的 v1 初始提示词**），默认收起。
  偏好字段：`mode` / `editorOpen`(默认 true) / `historyOpen`(默认 false) / `metaOpen`(默认 false)；旧数据缺字段时 editorOpen 用 `!==false` 保证默认展开，其余 `===true` 默认收起。
- v1 收回历史后是**普通卡片**（不再 flex 撑满 / resize:none / accent 边框），但 textarea/@/短语/复制/保存全保留。记录迭代成功后聚焦模式 `resetChangeForm()` 清输入并保持编辑器展开（列表模式收起表单）；切换工作项时聚焦模式也清草稿防串项；表单「取消」在聚焦模式改「清空」。
- 新增 CSS 全部带 `.is-focus` 前缀或新类名，双主题走 `--ds-*`；`.tk-pv-init` 是 v1 卡片标识类；图标用项目已验证过的 heroicons 名，避免图标集缺项空白。
- **编辑器增强（2026-12-07）**：两个提示词编辑区（`.tk-inline-form .tk-textarea` + `.tk-prompt`）共用 `editorFontSize`（localStorage `xxdl-tools:prompt-editor-font`，10–28px，Ctrl/⌘+滚轮缩放并 `preventDefault` 挡浏览器缩放）+ `.tk-font-ctrl` 手动控件；零依赖手写 `renderMarkdown()`（转义优先、链接仅 http/https、v-html 安全、存储仍是纯文本）做「编辑/预览」切换 `.tk-md-switch` / `.tk-md-preview`。**自动保存分两种语义**：v1 主提示词防抖 800ms 自动 `updateWorkItem({prompt})`（pending 带 id 快照 + `flushPromptSave` + 并发补写 + `suppressPromptWatch`，`onBeforeUnmount` flush，复制改复制当前所见）；迭代表单草稿按工作项存 `localStorage:xxdl-tools:prompt-draft:<id>`（防抖 400ms、切换工作项恢复、提交/清空删除、编辑弹窗跳过）。全部纯 UI / 本地草稿，零表 / 零 IPC / 零依赖。**后续两处 textarea 已替换为 CM6 统一编辑器 `PromptEditor.vue`，见下节。**

## CodeMirror 6 统一编辑器（2026-12-07）
- 用户从 4 方案选 A · CM6（md-editor-v3 自带 UI 割裂、Monaco 需放宽 CSP + 1.2MB + worker、自研增强达不到真编辑器）。**源码编辑非 WYSIWYG**，贴合长提示词 + Markdown + 代码块 + 原样复制。
- 依赖：`codemirror` + `@codemirror/{view,state,commands,language,search,autocomplete,lang-markdown}` + `@lezer/highlight`；围栏语言按需内置 13 个 `@codemirror/lang-*`，**不要 `@codemirror/language-data`**（全量懒加载分块增大安装包）。零 Worker / 零 CDN / 零 CSP 改动。
- `PromptEditor.vue`：EditorView 生命周期（onMounted 建 / onBeforeUnmount destroy）、`basicSetup` + `markdown({base,codeLanguages})` + `HighlightStyle`/`syntaxHighlighting` + `EditorView.theme` 双主题映射 `--ds-*`；v-model 外部同步用 `syncingExternal` 防光标跳动；`fontResize` 事件把 Ctrl/⌘+滚轮交父级共享字号；工具栏 / 状态栏 / 暴露 `focus()/insertText()/getView()`；`@` 提及从手写浮层 `PromptMention.vue` 改为 `autocompletion({override:[mentionSource]})`（复用 form-utils 的 assetMentionText/assetRefLabel/scoreProjectAsset）。
- `TaskWorkbench.vue` 两处 textarea 换 `PromptEditor`；删 `promptRef`/`createContentRef`/`applyPromptReplacement`，短语插入改 `insertText()`；字号 / 预览 / 自动保存 / 草稿 / 两布局共用 DOM 全保留；编辑弹窗小 textarea 不动。存储契约不变：`WorkItem.prompt`/`WorkItemChange.content` 仍是纯文本 Markdown 源文。
- **CM6 去重事实**：`basicSetup` 已含 `autocompletion()`，再加带 `override` 的实例安全——`flatten()` 用 `seen Map` 按扩展实例去重，StateField/ViewPlugin/keymap 只留一个；facet 里 `override` 后覆盖前、`defaultKeymap` 用 `a&&b`（设 false 仅关 config 自带 keymap，`basicSetup` 显式 `completionKeymap` 仍生效）。**不要为此改成 minimalSetup**（且 `@codemirror/lint` 不是直接依赖）。
- `desk.css` 新增 `.pe-*` 双主题（`--ds-*`），聚焦态 `.cm-editor{height:100%}` 撑满、历史卡片编辑器固定 min-height；列表模式零回归。project 分块约 1.27MB 未压缩（CM6 + 13 语言包），仅项目页按需加载。

## 环境
- **`unset ELECTRON_RUN_AS_NODE && pnpm dev`**（否则 Electron 被当纯 Node）。
- build:win 不带镜像变量直接跑；偶发 ETIMEDOUT 直接 `pnpm exec electron-builder --win` 重试（缓存 %LOCALAPPDATA%\electron-builder\Cache）。
- 常规 `pnpm build` 会被沙箱 `SAFE_DELETE_BULK_CONFIRM_REQUIRED` 拦，改用 `electron-vite build --outDir <全新临时目录>`。
- Defender esbuild 抢锁已加 %LOCALAPPDATA%\Temp 排除；GPU disk cache 报错已用 disk-cache-size=0 + disable-gpu-cache 规避（勿删）；`wmic.exe` 被安全策略黑名单拦，勿重试；GUI 因 `GPU process isn't usable` 无法目检。自动更新 VITE_UPD_URL/SLUG 未配置自动禁用。
