# 项目长期笔记：xxdl-tools（筱筱的工具箱 · 个人工作台）

> **页面记忆准则**：新增/修改路由页面必须遵守 [页面状态记忆与菜单归位准则](../standards/page-memory.md)。同菜单再点回默认首页；去其他菜单再回来保留筛选/视图/编辑现场；新页面默认自动进入页面缓存，路由页面用 `usePageLifecycle` 刷新数据并清理隐藏副作用。

## 技术栈
Electron 39 + Vue 3.5 + TS 5.9 + electron-vite 5 + Vite 7 + @nuxt/ui v4 + tailwindcss v4，pnpm，electron-builder。
数据：Electron 39 内置 `node:sqlite` 的 `DatabaseSync`（真实 `workbench.db`），零原生模块依赖。

## 目录职责
- `src/main/`：`index.ts` 建窗；`ipc/` 分模块注册；`tools/` 每工具一个 handler；`db/` 连接/建表/迁移/仓储；`storage/` 是 `toolConfig` 薄门面；`utils/paths.ts` 数据根目录。
- `src/main/utils/`：纯工具（`fs-scan` / `image-meta` / `output-path` / `progress` / `watermark-engine` / `watermark-presets` / `quick-phrase-store` / `quick-phrase-hotkeys` / `logger` / `ipc-guard`）。
- `src/shared/`：`tools.ts` = `TOOL_IDS` 单一真源 + `TOOL_META` 展示默认值；`types/` 类型与 `*_IPC` 常量；`rename-engine.ts` / `quick-phrase-template.ts` 两层共用纯函数。**`index.ts` 只导出 types，纯函数按路径 import。**
- `src/preload/`：仅 electronAPI，业务全走 `window.electron.ipcRenderer`。
- `src/renderer/src/`：`ipc/client.ts` **纯聚合**（~55 行），按工具域分到 `ipc/{system,document-tools,image-hosting,file-rename,image-watermark,video-watermark,quick-phrase,fenxi-tools,workbench,workbench-menu}.ts` 工厂（底层 `ipc/transport.ts`）；`stores/` 手写单例（无 Pinia）；`composables/useBatchFileTool.ts` 三个批量工具页共用；`components/layout/` `components/workbench/` `components/workbench/config/` `components/settings/`；`pages/workbench/` 工作台页；`pages/settings/` 4 个设置子页；`pages/tools/{id}.vue` 工具页。
- `docs/` 原型 HTML；`.trae/specs/<feature>/` spec 三件套。

## 关键约定（改代码前必看）
1. **新增工具**：`shared/tools.ts` 注册（`TOOL_IDS` + `TOOL_META`，`Record<ToolId,ToolMeta>` 编译期全覆盖）→ `main/tools/{id}.ts` → `main/tools/index.ts` 加一行 → `pages/tools/{id}.vue`（路由自动，tool-page.vue 动态 import）。运行时清单以 DB `tool_registry LEFT JOIN tool_state` 为唯一真源，静态清单已删。
2. **SQLite**：数据根目录用户自选，指针 `{userData}/xxdl-tools-data-dir.json`；结构化数据在 `{根}/workbench.db`（WAL + -wal/-shm）；日志/导出/ffmpeg/业务图片留文件系统。工具私有配置走 `data:get/set`（**v4 起统一 `tool_config` 表**，toolId 参数绑定），空返回 `{}`、set 整对象覆盖。
3. **发版**：`package.json` version + `settings.vue` 关于区版本文字同步 → `pnpm build:win` → commit `update version to X.Y.Z`。
4. **主题**：`settingsStore` 经 `settings:get/set` 写 `workbench_config.app_settings`，靠 `document.documentElement[data-theme]` 生效（dark/light/system）。
5. 项目既有大量 `console.log` 调试日志，**不要顺手清理**。
6. 渲染层只用 `UButton`/`UIcon` + 原生表单控件，**禁用 UCheckbox/UInput/UTabs/UModal/USlider**（会拉 Nuxt runtime 报错）；`settings.vue` 既有 `USelectMenu` 例外保留。
7. **CSS 变量只有 9 个**：`--bg-base` `--bg-card` `--bg-card-hover` `--bg-sidebar` `--bg-topbar` `--border` `--text-primary` `--text-secondary` `--text-muted`。`--bg-elevated`/`--bg-hover`/`--primary`/`--bg-input` 从未定义，**禁用**；渐变/阴影用硬编码 `rgba()`。
8. CSP 禁 `file:`，图片一律转 base64 data URL；图片只走 jimp 5 插件（bmp/gif/jpeg/png/tiff，**无 webp**）。
9. **IPC 传参禁止直接塞 Vue 响应式对象**：`invokeIpc`/`sendIpc` 已用 `toPlain()` 统一解包；但**绕过 `ipcClient` 直接调 `ipcRenderer.invoke()` 会踩 `An object could not be cloned`**。
10. **主进程日志用 `utils/logger.ts`**（`mlog/mwarn/merror`），console + 落盘 `<根>/logs/xxdl-tools-YYYYMMDD.log`（**无连字符**）。打包版只能靠落盘日志排查；切目录后 `resetLoggerCache()`。
11. **`UIcon`/`UButton` 由 `@nuxt/ui/vite` 自动导入，不要手写 import**（alias 重定向到本地 `components/ui/`）。
12. **`globalShortcut` 在窗口聚焦时同样回调**：主进程全局 + 渲染层 keydown 双保险会触发两次，必须用标志位让一方让路（quick-phrase 用 `registered`）。
13. `core.autocrlf=true`：**禁止 `git checkout -- <file>` 回退**（变 CRLF 且丢改动）；新文件统一 **LF**；`inline style` 会压过 scoped `:hover`，需变色的底色/描边写 CSS 类，选中态用 `:class`。

## 现有工具（13 个，`TOOL_IDS` 为准）
timestamp / json-formatter / har-viewer / base64 / yingdao-study / watermark-manager / watermark / file-rename / image-watermark / video-watermark / image-hosting / fenxi-tools / quick-phrase。
已删除 `seentao-record`、`cloud-drive-share`。
- `file-rename`/`image-watermark`：递归目录 + 三选一输出，预设与 watermark 共用。
- `video-watermark`：静态=全帧透明 PNG；移动=overlay 时间表达式三轨迹多组错相；ffmpeg 运行时从 `cdn.npmmirror.com/binaries/ffmpeg-static/b6.1.1/ffmpeg-{platform}-{arch}.gz` 下载（单文件 gzip + zlib，**不要用 @ffmpeg-installer**）；输出统一 MP4，PCM/AC3 转 AAC；覆盖模式必须写 `.wm-tmp.mp4` 成功才替换；SET_CONFIG 是合并写。

## fenxi-tools 两条
- **mysql2 不是依赖**，不写进 package.json；首次使用按需下载到 `{工作目录}/_driver/node_modules`。**不要 `pnpm add mysql2`**。
- 主进程加载外部 CJS 用 `createRequire(join(app.getAppPath(),'package.json'))`，不能用 `import.meta.url`（main 编译为 CJS）。

## SQLite 工作台架构
- 启动 `initDataRoot()` → `initDatabase()`（`openConnection → ensureSchema → migrate`），`will-quit` 关库。PRAGMA：WAL / foreign_keys=ON / synchronous=NORMAL / busy_timeout=5000。版本 `PRAGMA user_version`(=**4**) + `schema_meta`。
- **`ensureSchema()` 早于 `migrate()`**：新表一律由 `GLOBAL_DDL` 的 `CREATE TABLE IF NOT EXISTS` 建、seed 放 `seedGlobal()`，migration **绝不建表**；新列的索引必须等 `ensureColumn()` 之后再建，否则老库启动报 `no such column`。
- 表（**v4 收敛后 15 张业务表**）：全局 9 张（`schema_meta`/`workbench_config`/`tool_registry`/`tool_state`/`window_state`/`menu_items`/`menu_categories` + **统一 `tool_config` / `tool_dir_history`**）；专属 6 表（watermark_presets / har_viewer_sessions / json_formatter_sessions / quick_phrase_{groups,items,item_stats}）。
- **v4 表收敛**：旧的每工具 `<prefix>_config` + `<prefix>_dir_history`（26 张）已废弃并 DROP；`prefixOf(id)` 仅剩 v4 迁移里引用旧表名。`ensureSchema()` 建统一表但**不 seed 空行**（否则 v4 的 `INSERT OR IGNORE` 会丢迁移数据）。v4 迁移单事务搬运旧表数据→DROP 旧表，旧表不存在时安全跳过。toolId 现在是参数绑定，**SQL 注入面已消除**。
- 契约冻结：`data:get/set/delete`、`settings:get/set`、水印预设数组语义、quick-phrase 返回结构未变。HAR/JSON 把 `{sessions,activeId}` 整体交 `setToolData()` 拆表再读回。
- **quick-phrase 三表已列化（2026-12-09）**：`tool_quick_phrase_{groups,items,item_stats}` 无 `data_json`，`pinned`/`favorite`/`last_edited_at`/`last_copied_at` 都是列；`ensureSchema()` 里「表存在且有 `data_json`」才 DROP 重建（同时清 `tool_config`/`tool_dir_history` 的 quick-phrase 行），幂等不会二次清空。备份文件为 **v2 扁平格式**（`schemaVersion:2` + `groups[]`/`items[]`，一行一条短语带统计），v1 信封与 `<分组名>.json + .meta.json` 目录只保留兼容导入。详见 `docs/plans/17_2026-12-09_快捷短语列化与扁平备份.md`。
- **HAR / JSON 会话表已去 `data_json`（2026-12-09）**：`tool_har_viewer_sessions` / `tool_json_formatter_sessions` 只留真实列，`ensureSchema()` 同样按「有 `data_json` 才 DROP」清空旧会话并清这两个工具的 `tool_config`/`tool_dir_history`；`sessions.ts` 读改写列。**`tool_config.data_json`（通用配置容器）与 `tool_watermark_presets.data_json`（唯一存储 + 嵌套 items）是设计保留，不要动。** 详见 `docs/plans/18_2026-12-09_会话表去data_json.md`。
- 目录历史：主动 `recordDir()` + 被动 `captureDirHistory()`（按 `DIR_SLOTS`）；`UNIQUE(tool_id,slot,path)`，按 `used_at DESC,id DESC` 裁剪；上限 `workbench_config.max_history_records`（默认 20），`tool_state.max_history_override` 可覆盖。
- `WORKBENCH_IPC` 12 channel / `ipcClient.workbench` 11 方法；`WORKBENCH_MENU_IPC` **7 channel 已正式注册**（`main/ipc/workbench-menu.ts`），`ipcClient.workbenchMenu` 7 方法。清空工具数据是主进程单事务，**不清** `workbench_config`/`tool_registry`/`window_state`/`schema_meta`/`menu_items`/`menu_categories`/`app_settings`。
- 窗口状态：`window_state` 恢复 bounds/maximized，`screen.getDisplayMatching()` 校验，move/resize/maximize/unmaximize/close 防抖 300ms。
- 切库：`switchDatabase(next)` → `resetLoggerCache()` → `cancelFfmpegDownload()` → `refreshHotkeys()`；渲染层还需 `ensureMenusLoaded(true)` / `workbench.refresh()` / `settingsStore.reloadSettings()`。
- `ExperimentalWarning: SQLite` 与 GPU disk cache ERROR 均非致命；不考虑旧 JSON 兼容；产品名/appId 未改。

## 工作台 UI（2026-12 改版 + 菜单转正）
- `/`=dashboard.vue（真实统计 + 占位卡），`/tools`=tools.vue（启用/分类/排序/元数据/恢复默认/max_history_records）；设置拆为 4 个独立页：`/settings`=pages/settings/app.vue、`/settings/menu-items`、`/settings/categories`、`/settings/menu-layout`，统一套 `SettingsPageShell.vue`。旧 `pages/settings.vue` 与 `pages/workbench/settings.vue` 已删。
- `tool_registry` 有 `meta_json`/`customized` 两列（`ensureColumn()` 幂等补列，不升 user_version）；seed 的 ON CONFLICT 不写 `enabled`，展示元数据只回填 `customized=0` 行。
- `enabled` 三链路：`router.beforeEach`（末尾显式 `return true`，否则 TS7030）+ `tool-page.vue` 二次校验 + `AppLayout` 上报前判断。
- **菜单/分类转正**：`menu_items`(**14 内置**，含 `parent_id` 两级结构) + `menu_categories`(6 内置) 两表，`INSERT OR IGNORE` seed，内置不可删、用户编辑后 `customized=1` seed 不覆盖；`settings` 是纯父节点，4 个子项分别在 `settings-app`/`settings-menu-items`/`settings-categories`/`settings-layout`；旧 `workbench-settings` 已下线（v3 迁移清理）。`replaceMenuItems`/`replaceCategories` 整批 diff（`id:''`/`code:''` = 新建，主进程生成 id），`normalizeParentLinks()` 清三级/成环/孤儿；删自定义分类级联清 `tool_state.category_override`（`tool_registry.category` 不动）。
- **布局单一真源 = `app_settings.menuPosition/menuDensity`**（`left/top/floating` × `detailed/icons/text`）；`GET_MENUS` 只读聚合 layout，写入走 `settings:set`；`sidebarCollapsed` 仅双向兼容派生（= `density==='icons'`）。`settingsStore` 统一归一化/setter，`useAppTheme` 不再重复 getSettings。同类还有 `app_settings.showToolCategories`（默认 true，菜单栏工具分类总开关，无需升 schema 版本，浅合并兼容老库）；关闭时 `visibleCategories=[]` 且菜单栏整块分类区隐藏，单个分类 `showInMenu` 仍是二级开关。
- 分类唯一真源 = `workbenchStore.categories`；`useToolFilter`/`tools.vue`/菜单栏全消费它，**不要再硬编码 CATEGORY_LABELS/CATEGORY_META**；虚拟「全部」=`all` 禁止入库。
- 三种菜单栏：`WorkbenchMenuBar.vue`(left/top 占流) / `FloatingMenuBar.vue`(fixed 毛玻璃脱离流、工具页常驻) / `MenuBarContent.vue`(与位置无关，由 orientation+density 驱动) / `WindowControls.vue`。`AppLayout` 按 position 选容器。顶栏整行 `-webkit-app-region: drag`，菜单/按钮/表单 `no-drag`。二级菜单：竖栏展开态内联手风琴，**收起态（icons）从侧栏右侧 flyout 弹出**（64px 里内联缩进必溢出），横栏/悬浮条下拉；横向容器别加 `overflow-x-auto` 否则裁切下拉。`activeParentIds` watch 会在命中子页路由时自动展开父项并回显高亮；`wb-menu-active` / `wb-submenu` 样式定义在 MenuBarContent.vue 的 scoped style 里，别删。
- 菜单管理页层级：`MenuItemManager.sortDraft()` 让二级项紧跟父项，`restoreHierarchy()` 在 reorder 后把子项整块跟回父项；`SortableList` 的 `resolveTarget()` 让一级项跳过子块换位、二级项只在同父兄弟内移动。别把二级项平铺成一级项。
- 手写单例 store 三件套 `useXxxStoreInternal()` + `let instance` + `useXxxStore()`；`<script setup>` 不能 `export interface`；弹层用 `fixed inset-0` 自定义遮罩。

## 工作台 P0（2026-12-09）

- **提示词可回收**：`project_prompt` 新增 `is_deleted` / `deleted_at`（`ensureColumn`，不升 `SCHEMA_VERSION`）；`deletePrompt` 改为软删除，`listPrompts({view:'trash'})` 返回回收站（JOIN 出 `taskTitle`），`setPromptFlags` 负责恢复/purge。所有提示词统计（`getPromptCounts`、`getProjectSummary`、dashboard、项目详情）必须同时排除已删除提示词与已删除任务，漏一处会出现“列表没了但计数还在”。
- **任务可删**：`TaskWorkbench` 头部 `⋯` → 删除任务 → `setTaskFlags({deleted:true})`；`ProjectDetail` 在任务详情关闭时 `refreshAll()`。任务软删除时其提示词隐藏，恢复任务后一起回来；彻底删除任务仍物理清提示词。
- **待办提醒**：`todo_item.reminded_at` + `idx_todo_item_due`；`main/utils/todo-reminders.ts` 用**单 setTimeout 事件驱动**（不做 60 秒轮询），09:00 后提醒当天到期、逾期立即提醒，同一天按本地日期去重。Windows 用 Electron `Notification`（原生 Toast），AUMID 必须与 `electron-builder.yml` 的 `appId` 一致（当前 `com.electron.app`）。设置项 `app_settings.todoReminders`。
- **全局搜索**：`main/ipc/search.ts` 的 `search:query` 只读聚合项目/任务/提示词/待办/线索/资料，每类 5 条；`LIKE` 需转义 `%`/`_`/`\`，snippet 在主进程生成。渲染层 `GlobalSearch.vue` 由 `Ctrl/⌘+K` 打开；项目内搜索改为 `Ctrl/⌘+F`，避免双开。
- **备份/恢复/导出**：`main/ipc/backup.ts`；备份用 `VACUUM INTO` + 临时文件改名；恢复先用只读 `DatabaseSync` 校验 `integrity_check` 与 `user_version`，自动写 `workbench.pre-restore-<时间>.db`，失败回滚；JSON 导出工作台域表，不含 `tool_*`。
- **列表检索**：项目列表支持名称/描述/类别/标签搜索 + 状态/类别筛选 + 排序，偏好存 `xxdl-tools:project-list-filters`；待办页支持 8 个筛选 chip + 搜索 + 项目筛选，统计从全量 active 计算（修复原先服务端 status 过滤导致统计错误）。

## 待办看板与截止时间（2026-12-09）

- `todo_item` 新增 `due_has_time`（`ensureColumn`，不升版本）：0 = 仅日期（`due_at` 当天 00:00，当天全天有效、次日算逾期、09:00 提醒）；1 = 精确到分钟（过点即逾期、按点提醒）。
- **时间口径单一真源**：`shared/todo-time.ts` 提供本地日/周边界、`isTodoOverdue`、`todoBucketOf`、`todoDueSortKey`、`todoReminderAt`、`todoDueToParts/FromParts`、`formatTodoDue`。主进程提醒与页面/首页都调这里，别在页面另写一套。
- 看板六列：已逾期 / 今天 / 本周 / 以后 / 待定 / 已完成；列表同桶分组，已完成默认折叠。看板列宽 260，横向滚动，列内容独立纵向滚动。
- 拖拽：今天/本周/以后 分别落到今天 00:00、本周日 00:00、下周一 00:00（原有时分保留），待定清空，已完成勾选；已逾期列拒绝拖入。看板同时支持列头 ＋ 预填日期。
- 仓储：`updateTodo` 改 `dueAt/dueHasTime` 时必须清 `reminded_at`，否则同一天改到新时间会被旧提醒吞掉；`listTodos` 按有效截止排序（仅日期按当天 23:59）。
- 组件：`components/todo/{TodoCard,TodoEditForm,TodoBoard}.vue` + `assets/todo.css`；页面只做编排。列表/看板编辑共用 `TodoEditForm`。
- 提醒：`todoReminderAt` = 有时间 `dueAt` / 仅日期当天 09:00；`listEligible` 查询带 `due_has_time`。

## 个人资料与主题配色（2026-12-09）

- `app_settings` 新增 `profile`（`displayName/signature/avatar` data URL）、`accentColor`（null=主题默认）、`surfaceTone`（neutral/warm/cool）；`getAppSettings` 对 profile 深合并，`settings:set` 校验名称/签名长度、头像 data URL ≤200KB、hex、枚举。
- 左下角 `.ds-profile`：图片/首字头像 + 名称 + 签名；点击开 `ProfileDialog`（ProjectModal + ProfileEditor）。`.ds-side` 是滚动容器，`.ds-side-foot` 必须 `sticky bottom:0` 才能常驻左下角；资料块与操作按钮分两行，否则 228px 侧栏文字被挤成省略号。
- 表面色调：`assets/theme-palettes.css` 的 `:root[data-theme][data-surface]` 同时覆盖 `--ds-*` 与旧 `--bg-*`，否则设置页/工具页与工作台两套颜色。
- 强调色：`useAppTheme` 写 `--ds-accent` + 按亮度写 `--ds-accent-fg`；`--ds-accent-soft` 用 `color-mix`；`project.css --pf-accent*` 从 accent 派生；`UButton.primary` 用 accent + accent-fg + color-mix。
- 主题图标按 `theme` 模式显示 sun/moon/computer；`system` 模式监听 `prefers-color-scheme` 变化。
- 重置：`resetAppearance()` 只重置 theme/accent/surface，保留个人资料。
- 头像：`utils/avatar.ts` 用 FileReader→Image→Canvas 256×256 JPEG；CSP 只允许 `data:` 图片，不能用 blob:。

## 任务类型与点选表单（2026-12-09）

- `project_task.kind` 固定枚举：`task/feature/bug/improvement/tech`（普通任务/功能/Bug/增强/技术）；新库 CHECK，老库 `ensureColumn` 默认 `task`；`ProjectTask/Draft.kind` 必填，所有转换入口默认 `task`。
- 任务类型与模块正交：模块是功能域；提示词 `type` 是“提示词变更类型”，不要混用。
- 点选组件 `components/project/TaskChips.vue`：支持 string/number（优先级 0..3）、icon/color、disabled、wrap、aria-pressed；新表单类型/优先级/模块都用它。
- 项目详情 `DetailList` 新建表单：描述 textarea + 类型/优先级/模块 chips + 状态下拉；任务页新建/编辑弹窗同构；TaskWorkbench 编辑弹窗补类型/模块 chips。
- 展示/筛选：任务列表、项目列表、看板、任务头都带类型 badge；任务页和项目详情有类型筛选；`taskKindTone` 用 `pf-tone-*`。
- `pd-badge` 改为 inline-flex（图标），任务页需要引入 `detail.css` 才有徽标样式。

## 提示词选中浮层修复（2026-12-10）

- `desk.css` 中段混入 U+FEFF 会让 CSS 解析器丢弃其后的规则；`.tk-sel-actions` 因此失去 `position:fixed/display:flex/z-index`，Teleport 浮层退回文档流躺在页面底部，表现为“选中后不弹菜单”。
- 已清除 `desk.css` 的 U+FEFF（文件里 2 个，其中一个是行首 BOM）；`detail.css` 开头的 U+FEFF 是正常 BOM，不要误删。
- 浮层按钮改为「插入 ↑ N / 加入资料库」；宽度估算 170。
- `AppSelect .as-panel` 的 z-index 必须高于业务浮层：资料弹窗 `.tk-asset-pop` 是 210、行内菜单 220，所以 `.as-panel` 用 300；否则下拉能渲染但被弹窗盖住点不到。
- 新增/编辑 CSS 后扫一遍 U+FEFF；中段脏字符很难用肉眼发现。

## 提示词 @ 补全（2026-12-10）

- CM6 `autocompletion` 在 `defaultKeymap:false` 下必须自带补全 keymap：↑/↓/PageUp/PageDown/Enter，全部用 `completionStatus(state)==='active'` 守卫，避免拦截普通编辑键。
- Tab 选第一条：先 `view.dispatch({effects: setSelectedCompletion(0)})`，再 `acceptCompletion`；否则只会确认当前高亮项。
- 无资料时 `CompletionSource` 不要返回 `null`（会静默关闭面板）；返回一条信息项（label「暂无本项目资料」/「没有匹配的资料」，detail 提示去资料库，apply 空操作），面板位置最贴近输入。
- 验证时注意草稿：旧 `prompt-draft:<taskId>` 会保留上一次的 `@`，测试前清 localStorage 才能确认替换范围干净。

## @ 资料库筛选查询（2026-12-10）

- `@` 后到行尾（允许空格，遇换行/下一个 @ 停止）作为 query，交给 `scoreProjectAsset` 搜索名称/正文/备注/分类；多词 AND。
- **CM6 关键约束**：`filter:false` 不能配 `validFor`。否则输入后 CM6 认为旧结果仍有效、不重新调用 source，列表永远是空 query 的全量结果。应给 `CompletionResult.update` 同步重算 options + section。
- 结果用 `<completion-section>` 显示 `搜索「query」 · N 条` / `本项目资料 · N 条`；超过 60 条标注“显示前 60”。
- Esc 关闭面板并保留 `@query`；↑↓/PageUp/PageDown/Enter/Tab 保留。
- 允许空格后，未选中需 Esc 结束补全。

## 提示词行复制（2026-12-10）

- `.tk-rec-acts` 默认 opacity 0 会让展开/复制不可发现；高频操作改为常显，更多菜单仍保留低频操作。
- 菜单项模板里不能先 `closeMenu()` 再读 `menuEntry.content`：关闭会把 ref 置空，表达式抛空指针，表现为“点复制没反应”。先捕获 entry，再关菜单，再复制。
- 剪贴板不要只依赖 `navigator.clipboard`（Electron 下可能 resolve 但不写系统剪贴板）。preload 暴露 `api.copyText` 调 Electron `clipboard.writeText`，再降级 navigator / execCommand。
- 测试剪贴板用主进程 `clipboard.readText()` 验证，不要只看 toast。

## 工作台品牌与版本更新（2026-12-10）

- 左上角工作台品牌与左下角个人身份分开：`workspaceName/workspaceAvatar` vs `displayName/signature/avatar`；都存 `app_settings.profile`，老库深合并补默认。
- 版本号唯一真源 `package.json.version`，由 `electron.vite.config.ts` 读取后 define `__APP_VERSION__`；左上角、设置页关于、资料预览共用。改版本必须重新构建。
- 版本号是 button（品牌块 `-webkit-app-region: drag`，按钮必须 no-drag）；点击走 `useUpdateCheck` → 既有 `update:check`；有更新交给 `UpdateDialog`，无更新/错误/超时用 toast。
- `useUpdateCheck` 用模块级 checking 防连点，监听器是一次性并在结束/30s 超时后清理。

## 头像存储与任务栏图标（2026-12-10）

- 工作台/个人头像都存 `workbench_config.app_settings.profile`（`workspaceAvatar` / `avatar`），是 data URL，不是文件；随当前 workbench.db。
- 工作台头像变化通过 `src/main/utils/app-icon.ts` 的 `nativeImage.createFromDataURL` + `BrowserWindow.setIcon` 同步窗口/任务栏；null 回退 `resources/icon.png`。
- 接入点：启动创建窗口、`settings:set` 比较 workspaceAvatar 变化、切换数据目录后。个人头像不驱动任务栏。
- Windows：运行中窗口可实时更新；固定到任务栏/开始菜单的快捷方式图标来自安装包资源，运行时通常不改，需取消固定重固定或重新打包。

## 提示词编辑空行行号（2026-12-10）

- CodeMirror 每个逻辑行都会生成行号；本次 8 行含 3 空行的测试中 DOM 行号 1..8 均在，高度 22.75 对齐。
- 防“特定字体/缩放/首次测量时空行 gutter 高度塌陷”：PromptEditor 主题给 `.cm-line` 和 `.cm-lineNumbers .cm-gutterElement` 加 `min-height:1.75em`、`line-height:1.75`；首个 0 高 spacer 保持 min-height 0。
- 行内编辑从菜单打开时，`nextTick` 聚焦后补一次 `refresh()`（requestMeasure），避免同帧挂载测量不完整。

## 提示词全选作用域（2026-12-10）

- 展开提示词后 Ctrl+A 会默认选整页：在 TaskWorkbench document keydown 里按优先级处理 Ctrl/Cmd+A：输入控件/`.cm-editor` 放行 → editing → expanded → recordOpen → 默认。
- 展开内容选中用 Range + Selection 选 `.tk-full[data-entry]`；PromptEditor 暴露 `selectAll()` 给工具栏/行内按钮。
- `.tk-full` 加 `tabindex=0` 与 focus-visible；行内「全选」只在展开/编辑时显示。

## 工具页面多开（2026-12-10）

- `/tools/:id` 现在由 `ToolWorkspace` 承载：标签页/双栏两模式；标签/active/焦点栏/分栏比例存 localStorage `xxdl-tools:tool-workspace:v1`，恢复时按 enabled 清理。
- 同一工具只一个标签；标签页模式下右栏隐藏但保持挂载（v-show），状态不丢；侧栏打开隐藏右栏工具会自动切分栏。
- `ToolPane` 每标签用 `v-show` 宿主并首激活才动态 import；`toolComponents.ts` 用 `import.meta.glob` 缓存定义。
- 路由表示焦点栏 active 工具；标签/焦点切换用 `router.replace`，侧栏打开仍 `router.push`；全关回首页。
- 工具图标可能不存在（如 JSON 的 braces），`heroicons.ts` 检查后回退 wrench，避免标签出现 `?`。

## 分类点击右侧工具列表（2026-12-10）

- 工具页侧栏分类点击不再跳工具管理，而是 `router.replace('/tools/id?category=xxx')`；`ToolWorkspace` watch query 打开右侧 `ToolPicker`。
- ToolPicker 覆盖式抽屉：分类工具列表/搜索/已开角标；点工具 `router.push('/tools/id')` 清 query 并关闭；关闭按钮删 category query。
- 工具管理页的分类筛选仍走原 `tool-manage` 路由。

## 水印预设三条不变量
- 预设可带 `items:{type,content}[]`（≤8 组），**`type`/`content` 是首项镜像**，`finalizeWatermarkPreset()` 同步；读取侧一律 `normalizeWatermarkItems()`（缺 items 退化单项，老数据零迁移）。
- 多组只在 `position==='tile'` 生效，逐行循环、行高/步长按当行尺寸算、跨行不对齐；非平铺只画第 1 组。
- 文字水印由渲染层 Canvas 预渲染，贴图用**显式下标** `textImages:{index,path}[]` 传主进程（别靠数组位置）；`prepareWatermarkSources()` 结果可跨图复用，批量只算一次。
- 预设 UI 三件套：维护只在 watermark-manager（`WatermarkPresetForm.vue`），两个加水印工具只挂 `WatermarkPresetPicker.vue`，**别再往工具页加编辑入口**；文案走 `utils/watermark-preset-view.ts`。

## 环境注意
- **`unset ELECTRON_RUN_AS_NODE && pnpm dev`**（WorkBuddy 会话继承该变量会把 Electron 当纯 Node 跑）。
- **`pnpm dev` 报 `Error during dependency optimization: Failed to write to output file ... Access is denied`** = `node_modules` 里的原生二进制（`esbuild.exe` 等）被打了 **Low 完整性级别** 标签，Low IL 进程写不了 Medium 项目目录。修：`pnpm fix:integrity`（`icacls <exe> /setintegritylevel medium`，已接入 `predev`/`prebuild`/`postinstall` 自愈，脚本 `scripts/fix-native-integrity.mjs`；node_modules 是 pnpm store 的硬链接，存量用 `pnpm fix:integrity --store` 清）。**别再去改缓存目录或关 sourcemap**（见 `10_2026-12-08.md`）。
- **`pnpm build:win` 不带任何镜像变量直接跑**（约 1–2 分钟）；加 `ELECTRON_BUILDER_BINARIES_MIRROR` 会绕过本地缓存卡满 10 分钟 `Timeout awaiting 'request'`。缓存：`%LOCALAPPDATA%\electron-builder\Cache`、`%LOCALAPPDATA%\electron\Cache`。若偶发 `connect ETIMEDOUT 20.205.243.166:443`（GitHub 校验抖动），缓存其实齐全，直接 `pnpm exec electron-builder --win` 重试一次即可成功，不要放开镜像。
- 打包报 `remove %TEMP%\esbuild-<hash>: Access is denied` = Defender 抢锁，非代码问题，已加 `Add-MpPreference -ExclusionPath "$env:LOCALAPPDATA\Temp"`。
- GPU 磁盘缓存报错已在 `main/index.ts` 用 `disk-cache-size=0` + `disable-gpu-cache` 规避，勿删；自动更新依赖 `VITE_UPD_URL`/`VITE_UPD_SLUG`，未配置自动禁用。
