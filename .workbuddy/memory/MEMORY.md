# 项目长期笔记：xxdl-tools（筱筱的工具箱 · 个人工作台）

## 技术栈
Electron 39 + Vue 3.5 + TS 5.9 + electron-vite 5 + Vite 7 + @nuxt/ui v4 + tailwindcss v4，pnpm，electron-builder。
数据：Electron 39 内置 `node:sqlite` 的 `DatabaseSync`（真实 `workbench.db`），零原生模块依赖。

## 目录职责
- `src/main/`：`index.ts` 建窗；`ipc/` 分模块注册；`tools/` 每工具一个 handler；`db/` 连接/建表/迁移/仓储；`storage/` 是 `toolConfig` 薄门面；`utils/paths.ts` 数据根目录。
- `src/main/utils/`：纯工具（`fs-scan` / `image-meta` / `output-path` / `progress` / `watermark-engine` / `watermark-presets` / `quick-phrase-store` / `quick-phrase-hotkeys` / `logger` / `ipc-guard`）。
- `src/shared/`：`tools.ts` = `TOOL_IDS` 单一真源 + `TOOL_META` 展示默认值；`types/` 类型与 `*_IPC` 常量；`rename-engine.ts` / `quick-phrase-template.ts` 两层共用纯函数。**`index.ts` 只导出 types，纯函数按路径 import。**
- `src/preload/`：仅 electronAPI，业务全走 `window.electron.ipcRenderer`。
- `src/renderer/src/`：`ipc/client.ts` 唯一封装（底层 `ipc/transport.ts`）；`stores/` 手写单例（无 Pinia）；`components/layout/` `components/workbench/` `components/workbench/config/`；`pages/workbench/` 工作台页；`pages/tools/{id}.vue` 工具页。
- `docs/` 原型 HTML；`.trae/specs/<feature>/` spec 三件套。

## 关键约定（改代码前必看）
1. **新增工具**：`shared/tools.ts` 注册（`TOOL_IDS` + `TOOL_META`，`Record<ToolId,ToolMeta>` 编译期全覆盖）→ `main/tools/{id}.ts` → `main/tools/index.ts` 加一行 → `pages/tools/{id}.vue`（路由自动，tool-page.vue 动态 import）。运行时清单以 DB `tool_registry LEFT JOIN tool_state` 为唯一真源，静态清单已删。
2. **SQLite**：数据根目录用户自选，指针 `{userData}/xxdl-tools-data-dir.json`；结构化数据在 `{根}/workbench.db`（WAL + -wal/-shm）；日志/导出/ffmpeg/业务图片留文件系统。工具私有配置走 `data:get/set`（`tool_<id>_config` 表），空返回 `{}`、set 整对象覆盖。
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
- 启动 `initDataRoot()` → `initDatabase()`（`openConnection → ensureSchema → migrate`），`will-quit` 关库。PRAGMA：WAL / foreign_keys=ON / synchronous=NORMAL / busy_timeout=5000。版本 `PRAGMA user_version`(=**2**) + `schema_meta`。
- **`ensureSchema()` 早于 `migrate()`**：新表一律由 `GLOBAL_DDL` 的 `CREATE TABLE IF NOT EXISTS` 建、seed 放 `seedGlobal()`，migration **绝不建表**。
- 表：`prefixOf(id)=tool_${id.replace(/-/g,'_')}`，每工具自动 `<prefix>_config` + `<prefix>_dir_history`（26 张）；全局 `schema_meta`/`workbench_config`/`tool_registry`/`tool_state`/`window_state`/`menu_items`/`menu_categories`；专属 6 表（watermark_presets / har_viewer_sessions / json_formatter_sessions / quick_phrase_{groups,items,item_stats}）。合计 **39 张**。
- 契约冻结：`data:get/set/delete`、`settings:get/set`、水印预设数组语义、quick-phrase 返回结构未变。HAR/JSON 把 `{sessions,activeId}` 整体交 `setToolData()` 拆表再读回。
- 目录历史：主动 `recordDir()` + 被动 `captureDirHistory()`（按 `DIR_SLOTS`）；`UNIQUE(tool_id,slot,path)`，按 `used_at DESC,id DESC` 裁剪；上限 `workbench_config.max_history_records`（默认 20），`tool_state.max_history_override` 可覆盖。
- `WORKBENCH_IPC` 12 channel / `ipcClient.workbench` 11 方法；`WORKBENCH_MENU_IPC` **7 channel 已正式注册**（`main/ipc/workbench-menu.ts`），`ipcClient.workbenchMenu` 7 方法。清空工具数据是主进程单事务，**不清** `workbench_config`/`tool_registry`/`window_state`/`schema_meta`/`menu_items`/`menu_categories`/`app_settings`。
- 窗口状态：`window_state` 恢复 bounds/maximized，`screen.getDisplayMatching()` 校验，move/resize/maximize/unmaximize/close 防抖 300ms。
- 切库：`switchDatabase(next)` → `resetLoggerCache()` → `cancelFfmpegDownload()` → `refreshHotkeys()`；渲染层还需 `ensureMenusLoaded(true)` / `workbench.refresh()` / `settingsStore.reloadSettings()`。
- `ExperimentalWarning: SQLite` 与 GPU disk cache ERROR 均非致命；不考虑旧 JSON 兼容；产品名/appId 未改。

## 工作台 UI（2026-12 改版 + 菜单转正）
- `/`=dashboard.vue（真实统计 + 占位卡），`/tools`=tools.vue（启用/分类/排序/元数据/恢复默认/max_history_records），`/settings` 应用级设置，`/workbench-settings`=workbench/settings.vue（菜单项/分类/布局维护）。路由 `workbench-settings` **必须声明在 `tools/:id` 之前**。
- `tool_registry` 有 `meta_json`/`customized` 两列（`ensureColumn()` 幂等补列，不升 user_version）；seed 的 ON CONFLICT 不写 `enabled`，展示元数据只回填 `customized=0` 行。
- `enabled` 三链路：`router.beforeEach`（末尾显式 `return true`，否则 TS7030）+ `tool-page.vue` 二次校验 + `AppLayout` 上报前判断。
- **菜单/分类转正**：`menu_items`(7 内置) + `menu_categories`(6 内置) 两表，`INSERT OR IGNORE` seed，内置不可删、用户编辑后 `customized=1` seed 不覆盖；`replaceMenuItems`/`replaceCategories` 整批 diff（`id:''`/`code:''` = 新建，主进程生成 id）；删自定义分类级联清 `tool_state.category_override`（`tool_registry.category` 不动）。
- **布局单一真源 = `app_settings.menuPosition/menuDensity`**（`left/top/floating` × `detailed/icons/text`）；`GET_MENUS` 只读聚合 layout，写入走 `settings:set`；`sidebarCollapsed` 仅双向兼容派生（= `density==='icons'`）。`settingsStore` 统一归一化/setter，`useAppTheme` 不再重复 getSettings。
- 分类唯一真源 = `workbenchStore.categories`；`useToolFilter`/`tools.vue`/菜单栏全消费它，**不要再硬编码 CATEGORY_LABELS/CATEGORY_META**；虚拟「全部」=`all` 禁止入库。
- 三种菜单栏：`WorkbenchMenuBar.vue`(left/top 占流) / `FloatingMenuBar.vue`(fixed 毛玻璃脱离流、工具页常驻) / `MenuBarContent.vue`(与位置无关，由 orientation+density 驱动) / `WindowControls.vue`。`AppLayout` 按 position 选容器。顶栏整行 `-webkit-app-region: drag`，菜单/按钮/表单 `no-drag`。
- 手写单例 store 三件套 `useXxxStoreInternal()` + `let instance` + `useXxxStore()`；`<script setup>` 不能 `export interface`；弹层用 `fixed inset-0` 自定义遮罩。

## 水印预设三条不变量
- 预设可带 `items:{type,content}[]`（≤8 组），**`type`/`content` 是首项镜像**，`finalizeWatermarkPreset()` 同步；读取侧一律 `normalizeWatermarkItems()`（缺 items 退化单项，老数据零迁移）。
- 多组只在 `position==='tile'` 生效，逐行循环、行高/步长按当行尺寸算、跨行不对齐；非平铺只画第 1 组。
- 文字水印由渲染层 Canvas 预渲染，贴图用**显式下标** `textImages:{index,path}[]` 传主进程（别靠数组位置）；`prepareWatermarkSources()` 结果可跨图复用，批量只算一次。
- 预设 UI 三件套：维护只在 watermark-manager（`WatermarkPresetForm.vue`），两个加水印工具只挂 `WatermarkPresetPicker.vue`，**别再往工具页加编辑入口**；文案走 `utils/watermark-preset-view.ts`。

## 环境注意
- **`unset ELECTRON_RUN_AS_NODE && pnpm dev`**（WorkBuddy 会话继承该变量会把 Electron 当纯 Node 跑）。
- **`pnpm build:win` 不带任何镜像变量直接跑**（约 1–2 分钟）；加 `ELECTRON_BUILDER_BINARIES_MIRROR` 会绕过本地缓存卡满 10 分钟 `Timeout awaiting 'request'`。缓存：`%LOCALAPPDATA%\electron-builder\Cache`、`%LOCALAPPDATA%\electron\Cache`。若偶发 `connect ETIMEDOUT 20.205.243.166:443`（GitHub 校验抖动），缓存其实齐全，直接 `pnpm exec electron-builder --win` 重试一次即可成功，不要放开镜像。
- 打包报 `remove %TEMP%\esbuild-<hash>: Access is denied` = Defender 抢锁，非代码问题，已加 `Add-MpPreference -ExclusionPath "$env:LOCALAPPDATA\Temp"`。
- GPU 磁盘缓存报错已在 `main/index.ts` 用 `disk-cache-size=0` + `disable-gpu-cache` 规避，勿删；自动更新依赖 `VITE_UPD_URL`/`VITE_UPD_SLUG`，未配置自动禁用。
