# 项目长期笔记：xxdl-tools（筱筱的工具箱 → 定位「个人工作台」）

## 技术栈
Electron 39 + Vue 3.5 + TypeScript 5.9 + electron-vite 5 + Vite 7 + @nuxt/ui v4 + tailwindcss v4。
包管理器 pnpm。构建：electron-builder（`electron-builder.yml`）。
数据存储：Electron 39 内置 `node:sqlite`（真实 `.db` 文件），零原生模块依赖。

## 目录职责
- `src/main/` — 主进程。`index.ts` 建窗（1200x800、无边框菜单栏、preload sandbox:false）；`ipc/` 分模块注册 handler；`tools/` 每个工具一个 handler 文件；`db/` SQLite 连接/建表/迁移/仓储；`storage/` 是 `db/repositories/toolConfig` 的薄门面；`utils/paths.ts` 数据根目录。
- `src/main/utils/` — 非 IPC 的纯工具：`fs-scan.ts`（异步递归目录扫描，两工具共用）、`image-meta.ts`（图片 header 解析宽高，零依赖）、`output-path.ts`（输出路径/冲突消解/批处理执行器）、`progress.ts`（进度推送+CancelToken）、`watermark-engine.ts`（jimp 水印绘制+缩略图）、`watermark-presets.ts`（水印预设数组语义门面，底层 SQL）、`quick-phrase-store.ts`（快捷短语库 SQL 版：分组/条目/统计三表 + 事务）、`quick-phrase-hotkeys.ts`（全局快捷键：accelerator 校验/globalShortcut 注册/触发）、`logger.ts`（mlog/mwarn/merror）。
- `src/shared/` — 主/渲染共享。`types/` 是类型与 `*_IPC` 常量；`tools.ts` 是工具 ID 单一真源 `TOOL_IDS` + 展示默认值 `TOOL_META`；`rename-engine.ts`、`quick-phrase-template.ts` 是两层共用的纯函数（后者因全局快捷键要在主进程渲染模板而抽出）。**`index.ts` 只导出 types，纯函数模块按路径直接 import。**
- `src/preload/` — 仅暴露 `@electron-toolkit/preload` 的 electronAPI，业务 API 全部走 `window.electron.ipcRenderer`。
- `src/renderer/src/` — Vue 前端。`ipc/client.ts` 是唯一的 IPC 调用封装（ipcClient，底层拆到 `ipc/transport.ts`）；`stores/` 手写单例 store（非 Pinia）；`components/layout/` 布局；`pages/workbench/` 工作台页；`pages/tools/{id}.vue` 工具页面。
- `src/shared/types/` — 主/渲染共享类型，多数工具在此定义 `*_IPC` channel 常量对象。
- `docs/` — 原型 HTML（工具概念稿）。`.trae/specs/<feature>/` — spec/tasks/checklist 三件套。

## 关键约定
1. **新增工具**：先在 `src/shared/tools.ts` 注册（`TOOL_IDS` 加 id → 自动建表 + seed；`TOOL_META` 补展示信息，`Record<ToolId, ToolMeta>` 编译期强制全覆盖），再走四步：`src/main/tools/{id}.ts` 写 handler → `src/main/tools/index.ts` 的 `registerToolHandlers()` 加一行 → `src/renderer/src/pages/tools/{id}.vue` 建页面 → 路由无需改（`tool-page.vue` 动态 import）。运行时清单以 `workbench.db` 的 `tool_registry LEFT JOIN tool_state` 为唯一真源，静态清单 `data/tools.ts` 已删除。若需要 IPC，在 `src/renderer/src/ipc/client.ts` 加方法、`src/shared/types/` 加类型。
2. **数据存储（SQLite）**：根目录由用户自选，指针文件 `{userData}/xxdl-tools-data-dir.json`；结构化数据统一在 `{数据根目录}/workbench.db`（WAL，另有 -wal/-shm）。日志、导出文件、ffmpeg、业务图片等仍留文件系统。工具私有配置仍走 `data:get` / `data:set`（底层 `tool_<id>_config` 表），空返回 `{}`、set 整对象覆盖。详见下方「SQLite 工作台架构」。
3. **发版**：`package.json` version + `settings.vue` 版本文字同步，再 `pnpm build:win`，commit 文案 `update version to X.Y.Z`。
4. **主题**：`settingsStore` 单例，经 `settings:get/set` 写入 `workbench_config.app_settings`，通过 `document.documentElement[data-theme]` 生效，支持 dark/light/system。
5. 代码里保留了大量 `console.log` 调试日志（router / main.ts / stores），属于项目既有风格，不要顺手清理。
6. 渲染层只用 `UButton` / `UIcon`（本地 alias 实现）+ 原生表单控件，**不要用 UCheckbox/UInput/UTabs/UModal/USlider**（会拉 Nuxt runtime 依赖报错）。
7. CSS 变量只有 9 个真实存在：`--bg-base` `--bg-card` `--bg-card-hover` `--bg-sidebar` `--bg-topbar` `--border` `--text-primary` `--text-secondary` `--text-muted`。`--bg-elevated`/`--bg-hover`/`--primary`/`--bg-input` 被老代码引用但**从未定义**，新代码禁用。
8. CSP 禁 `file:`，图片一律转 base64 data URL。
9. 图片只能走 jimp 已有的 5 个插件（bmp/gif/jpeg/png/tiff），**没有 webp**。
10. **IPC 传参禁止直接塞 Vue 响应式对象**：`ref/reactive/computed` 的 `.value` 是 Proxy，结构化克隆会抛 `An object could not be cloned`。`src/renderer/src/ipc/client.ts` 已用 `toPlain()`（`src/renderer/src/utils/plain.ts`）在 `invokeIpc`/`sendIpc` 层统一解包，业务代码无需手动 `toRaw`。但**绕过 `ipcClient` 直接调 `window.electron.ipcRenderer.invoke()` 会踩同一个坑**，别这么写。
11. **主进程日志用 `src/main/utils/logger.ts`**（`mlog/mwarn/merror`），同时 console + 落盘到 `<数据根目录>/logs/xxdl-tools-YYYYMMDD.log`（**无连字符**，如 `xxdl-tools-20261203.log`）。打包版看不到 console，排查问题必须靠落盘日志。`logFilePath()` 可取路径；切换数据目录后须调 `resetLoggerCache()`。
12. **`UIcon` / `UButton` 由 `@nuxt/ui/vite` 插件自动导入，不要手写 import**（`electron.vite.config.ts` 里 alias 重定向到了本地 `components/ui/`）。在任意 .vue 里直接用 `<UIcon>` / `<UButton>` 即可，手写成 `import UIcon from '.../UIcon.vue'` 反而会因为路径不对报错。
13. **全局快捷键（`globalShortcut`）在应用窗口聚焦时同样会回调**。所以「主进程全局 + 渲染层 window keydown 兜底」这种双保险会触发两次（复制两次、计数 +2）。必须用一个标志位让其中一方让路（quick-phrase 用 `registered` 字段：主进程注册成功的渲染层就跳过）。

## 现有工具（13 个，以 `src/shared/tools.ts` 的 `TOOL_IDS` 为准）
timestamp / json-formatter / har-viewer / base64 / yingdao-study / watermark-manager / watermark(DOCX-PPT 内嵌图) / file-rename / image-watermark / video-watermark / image-hosting / fenxi-tools / quick-phrase。
**已删除**：`seentao-record`（新道云刷课记录）、`cloud-drive-share`（网盘快捷分享）。
- `file-rename` / `image-watermark` 支持递归目录 + 三选一输出，预设与 watermark 共用。
- `video-watermark`：静态=全帧透明 PNG 复用 drawTiled/drawSingle + overlay；移动=overlay 时间表达式三轨迹多组错相；ffmpeg 运行时从 `cdn.npmmirror.com/binaries/ffmpeg-static/b6.1.1/ffmpeg-{platform}-{arch}.gz` 下载（单文件 gzip，zlib 解压即可，**不要用 @ffmpeg-installer**——内置的是 2018 年 ffmpeg）；输出统一 MP4；音轨 PCM/AC3 直接转 AAC；覆盖模式 transform 必须写 `.wm-tmp.mp4` 成功才替换，否则损毁原片；配置 SET_CONFIG 是合并写。

## fenxi-tools 的两条特别约定
- **mysql2 不是依赖**，不写进 package.json。首次使用在工具里按需下载（默认 npmmirror，可换内网源）或手动指定目录，落在 `{工作目录}/_driver/node_modules`。所以**不要** `pnpm add mysql2`。
- **主进程加载外部 CJS 模块**用 `createRequire(join(app.getAppPath(), 'package.json'))`，不能用 `import.meta.url`（main 被编译成 CJS，import.meta 不存在）。

## SQLite 工作台架构（2026-12 改造后）
- **运行时**：Electron 39 内置 `node:sqlite` 的 `DatabaseSync`，零原生依赖，**不要**装 `better-sqlite3`、不要改 `npmRebuild`/`asarUnpack`。启动顺序 `initDataRoot()` → `initDatabase()`（`openConnection` → `ensureSchema` → `migrate`）；`will-quit` 里 `closeDatabase()`。PRAGMA：WAL / foreign_keys=ON / synchronous=NORMAL / busy_timeout=5000。版本管理 `PRAGMA user_version`(=1) + `schema_meta`。
- **单一真源**：`src/shared/tools.ts` 的 `TOOL_IDS`（13 个）驱动自动建表、`tool_registry` seed、清空数据；展示默认值由同文件 `TOOL_META: Record<ToolId, ToolMeta>` 提供（`CATEGORY_MAP` 从中派生），一致性由编译期强制，渲染层静态清单 `data/tools.ts` 已删除。
- **表前缀**：`prefixOf(id) = tool_${id.replace(/-/g,'_')}`。每个工具无论有无配置项都自动建 `<prefix>_config` + `<prefix>_dir_history`（26 张）。全局 5 表：`schema_meta` / `workbench_config` / `tool_registry` / `tool_state` / `window_state`；专属 6 表：`tool_watermark_presets` / `tool_har_viewer_sessions` / `tool_json_formatter_sessions` / `tool_quick_phrase_{groups,items,item_stats}`。合计 37 张。
- **契约冻结**：`data:get/set/delete`、`settings:get/set`、水印预设数组语义、quick-phrase 返回结构都没变，底层换成 SQL。HAR/JSON 工具把 `{sessions, activeId}` 整体交给 `setToolData()`，由 `toolConfig` 内部拆 `sessions` 到专属表再读回合并，渲染层零改动。
- **目录历史**：主动 `recordDir()`（选目录成功后）+ 被动 `captureDirHistory()`（`toolConfig.set()` 后按 `DIR_SLOTS` 采集）；`UNIQUE(tool_id, slot, path)`，按 `used_at DESC, id DESC` 裁剪。上限 `workbench_config.max_history_records`（默认 20，1..1000），`tool_state.max_history_override` 可 per-tool 覆盖。
- **工作台 IPC**：`src/shared/types/workbench.ts` 的 `WORKBENCH_IPC` 现共 **12** 个 channel（原 8 + `get-tools` / `set-tool-enabled` / `set-tool-meta` / `get-dashboard`）；渲染层 `ipcClient.workbench` 由 `ipc/workbench.ts` 的 `createWorkbenchApi()` 提供 **11** 个方法。菜单 channel 独立在 `types/workbench-menu.ts` 的 `WORKBENCH_MENU_IPC`，**本期只定义不注册**。清空所有工具数据是主进程**单次事务**（含 quick-phrase 三表），不清 `workbench_config` / `tool_registry` / `window_state` / `schema_meta`。
- **窗口状态**：从 `window_state` 恢复 bounds/maximized，`screen.getDisplayMatching()` 校验有效性，move/resize/maximize/unmaximize/close 防抖 300ms 落盘。
- **切换数据目录**：`storage:choose-data-dir` 成功后 `switchDatabase(next)` → `resetLoggerCache()` → `cancelFfmpegDownload()` → `refreshHotkeys()`。
- 日志里 `ExperimentalWarning: SQLite is an experimental feature` 与 GPU disk cache ERROR 均非致命。
- **不考虑旧 JSON 数据兼容**，旧目录已备份，后续再提供导入方法。产品名 / appId 未改，避免 userData 指针与更新链中断。

## 工作台 UI 改版（2026-12，P1–P6 已完成）
- `/` = `pages/workbench/dashboard.vue`（真实统计 8 卡 + 待办/任务/项目 3 张占位卡 + 最近打开 + 已启用工具区）；`/tools` = `pages/workbench/tools.vue`（全量配置：启用开关 / 分类归属 / 排序 / 展示元数据编辑 / 恢复默认 / `max_history_records`）。`settings.vue` 回归应用级设置。
- `tool_registry` 补 `meta_json` / `customized` 两列（`ensureColumn()` 幂等补列，**不升** `user_version`）；seed 的 ON CONFLICT 分支**不再写 `enabled`**，展示元数据只回填 `customized=0` 行。
- `enabled` 全局生效三条链路：`router.beforeEach`（懒加载 chunk 之前拦截，末尾须显式 `return true`）+ `tool-page.vue` 二次校验 + `AppLayout` 上报前判断；Dashboard / 侧栏从 `enabledTools` 派生。
- 渲染层：`workbenchStore.ts` 单例是工具清单唯一真源；`ipc/transport.ts` + `ipc/workbench.ts` 拆出 `invokeIpc/sendIpc` 与 `createWorkbenchApi()`；`composables/` 6 个 + `composables/layout/` 4 个 + `components/common/` 6 个 + `components/workbench/` 12 个。侧栏由 `DEFAULT_WORKBENCH_MENU_ITEMS` 配置驱动。
- **菜单接口预留**：`shared/types/workbench-menu.ts` 定义 `WORKBENCH_MENU_IPC` 4 个 channel + 类型 + 默认菜单；`reserved_namespaces` 追加 `menu_*` 字符串。**不建表、不注册 handler、不暴露 ipcClient、不加路由/页面**，表数仍 37；后续接 DB 只需替换 `workbenchStore.loadMenus()`。
- **巨型页拆分**：`quick-phrase.vue` 2060→1380（8 弹窗 + PhraseList + 2 composable）；`fenxi-tools.vue` 1953→60（`useFenxiWorkspace()` 单一 `ctx` + StepNav + 5 Step + 2 composable）。两者 CSS 整段搬到 `assets/{quick-phrase,fenxi}.css` **非 scoped 全局**（`qp-*` / `fx-*` 已命名空间），由各自主页 import；`ctx` 里放 `Ref` 本身，子组件写 `ctx.xxx.value`。
- 新组件硬约束：`UButton`/`UIcon` 自动导入不手写 import；`<script setup>` 不能 `export interface`；只用 9 个已定义 CSS 变量；工作区文件统一 **LF**（新 CSS 若被写成 CRLF 要转回）。

## 分类 section 是个坑（2026-12 工作台改版后已作废）
旧 `src/renderer/src/data/tools.ts` 的 `categories` 数组曾硬编码 section，新增工具漏加就只在「全部工具」出现。该文件已删除；现在分类由 `tool_registry.category` + `tool_state.category_override` 派生（`effectiveCategory`），分类 tabs 由 `useToolFilter` 动态生成，无需再手工维护 section。

## 水印预设的三条不变量（改水印相关代码前必看）
- 一个预设可带 `items: {type, content}[]`（最多 8 组），**`type`/`content` 是首项的镜像**，由 `finalizeWatermarkPreset()` 在 `SAVE_PRESET` 里同步；读取侧一律用 `normalizeWatermarkItems()`（缺 items 就退化成单项，老数据零迁移）。
- 多组只在 `position === 'tile'` 时生效，逐行循环（第 1 行 A、第 2 行 B…），行高/行内步长各按当行水印尺寸算，跨行不列对齐。非平铺只画第 1 组。
- 文字水印由渲染层 Canvas 预渲染，贴图用**显式下标** `textImages: {index, path}[]` 传主进程（不要改成靠数组位置，空项/并发会错位）。`prepareWatermarkSources()` 的结果可在多张图之间复用，批量处理务必只算一次。
- 预设 UI 三件套：维护只在 **watermark-manager** 工具（`WatermarkPresetForm.vue` 表单体）；两个加水印工具只挂 `WatermarkPresetPicker.vue`（选择器，底部有跳水印管理入口），**不要再往工具页加新增/编辑入口**。展示文案统一走 `utils/watermark-preset-view.ts`。

## 环境注意
- **`core.autocrlf=true`：禁止用 `git checkout -- <file>` 回退文件**——检出成 CRLF（lint 全告警）且会丢未提交改动。撤销编辑要手改；被 checkout 过的文件用 `sed -i 's/\r$//'` 转回 LF。
- **inline style 会压过 scoped CSS 的 :hover**：需要 hover/active 变色的元素，底色/描边一律写在 CSS 类里，inline 只放固定值。当前选中态用 `:class` + CSS 实现（参考 WatermarkPresetPicker / watermark-manager.vue）。
- Windows 下 GPU 磁盘缓存报错已在 `src/main/index.ts` 用 `disk-cache-size=0` + `disable-gpu-cache` 规避，勿删（仍可能看到非致命 ERROR 日志）。
- 自动更新依赖环境变量 `VITE_UPD_URL` / `VITE_UPD_SLUG`，未配置时自动禁用。
- **WorkBuddy 会话继承了 `ELECTRON_RUN_AS_NODE=1`**，会让 `pnpm dev` 把 Electron 当纯 Node 跑并报 `Cannot read properties of undefined (reading 'isPackaged')`。启动前必须 `unset ELECTRON_RUN_AS_NODE && pnpm dev`。
- **`pnpm build:win` 优先不带任何镜像变量直接跑**：本地缓存齐全时约 1 分钟完成。2026-12-03 实测加 `ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/...` 反而**绕过本地缓存**、重新联网下载并卡满 10 分钟 `Timeout awaiting 'request' for 600000ms`（Vite 编译与 electron zip 其实都成功了，卡在后续资源）；不带变量重试 1分16秒成功。只有在确认缓存缺失且 GitHub 报 `connect ETIMEDOUT ...:443` 时才考虑放开 `.npmrc` 里注释的 `electron_builder_binaries_mirror`。本地缓存：`%LOCALAPPDATA%\electron-builder\Cache`（nsis / nsis-resources / winCodeSign / 7zip）、`%LOCALAPPDATA%\electron\Cache`（各版本 electron zip）。
- **打包报 `[vite:esbuild-transpile] remove ...\Temp\esbuild-<hash>: Access is denied` = Defender 抢锁，不是代码/沙箱问题**。esbuild 对超大输入会把 payload 落成 `%TEMP%\esbuild-<hash>`，读完由 Go 子进程自己删；Defender 实时扫描时占着句柄 → `ACCESS_DENIED`。已修：`Add-MpPreference -ExclusionPath "$env:LOCALAPPDATA\Temp"`。复发时也可临时把 `TMP`/`TEMP` 指到 `D:\ws_project\.tmp-esbuild` 再打包。

## 发版流程（README「发布版本」）
1. `package.json` 的 `version` 与 `settings.vue` 关于区版本文字同步 +0.0.1（行号随改版变化，别按固定行号找）
2. `pnpm build:win` → 产出 `dist/xxdl-tools-{version}-setup.exe` + `.blockmap`，同时刷新 `dist/latest.yml`
3. `git commit -m "update version to X.Y.Z"`（`dist/` 已在 gitignore 中，不进仓库）
