# 项目长期笔记：xxdl-tools（筱筱的工具箱）

## 技术栈
Electron 39 + Vue 3.5 + TypeScript 5.9 + electron-vite 5 + Vite 7 + @nuxt/ui v4 + tailwindcss v4。
包管理器 pnpm。构建：electron-builder（`electron-builder.yml`）。

## 目录职责
- `src/main/` — 主进程。`index.ts` 建窗（1200x800、无边框菜单栏、preload sandbox:false）；`ipc/` 分模块注册 handler；`tools/` 每个工具一个 handler 文件；`storage/` JSON 文件存储；`utils/paths.ts` 数据根目录。
- `src/main/utils/` — 非 IPC 的纯工具：`fs-scan.ts`（异步递归目录扫描，两工具共用）、`image-meta.ts`（图片 header 解析宽高，零依赖）、`output-path.ts`（输出路径/冲突消解/批处理执行器）、`progress.ts`（进度推送+CancelToken）、`watermark-engine.ts`（jimp 水印绘制+缩略图）、`watermark-presets.ts`（读写 tools/watermark.json）、`quick-phrase-store.ts`（快捷短语库：文件名消毒/分组读写/写队列/搜索/导入导出）、`quick-phrase-hotkeys.ts`（全局快捷键：accelerator 校验/globalShortcut 注册/触发）、`logger.ts`（mlog/mwarn/merror）。
- `src/shared/` — 主/渲染共享。`types/` 是类型与 `*_IPC` 常量；`rename-engine.ts`、`quick-phrase-template.ts` 是两层共用的纯函数（后者因全局快捷键要在主进程渲染模板而抽出）。**`index.ts` 只导出 types，纯函数模块按路径直接 import。**
- `src/preload/` — 仅暴露 `@electron-toolkit/preload` 的 electronAPI，业务 API 全部走 `window.electron.ipcRenderer`。
- `src/renderer/src/` — Vue 前端。`ipc/client.ts` 是唯一的 IPC 调用封装（ipcClient）；`stores/` 手写单例 store（非 Pinia）；`components/layout/` 布局；`pages/tools/{id}.vue` 工具页面。
- `src/shared/types/` — 主/渲染共享类型，多数工具在此定义 `*_IPC` channel 常量对象。
- `docs/` — 原型 HTML（工具概念稿）。`.trae/specs/<feature>/` — spec/tasks/checklist 三件套。

## 关键约定
1. **新增工具四步**：`src/main/tools/{id}.ts` 写 handler → 在 `src/main/tools/index.ts` 的 `registerToolHandlers()` 里加一行 → `src/renderer/src/data/tools.ts` 加 `ToolDefinition` → `src/renderer/src/pages/tools/{id}.vue` 建页面（路由 `/tools/:id` 按 id 动态 import，找不到就跳首页）。若需要 IPC，在 `src/renderer/src/ipc/client.ts` 加方法、`src/shared/types/` 加类型。
2. **数据存储**：根目录由用户自选，指针文件 `{userData}/xxdl-tools-data-dir.json`；结构 `settings.json` / `tools/{toolId}.json` / `records/{YYYYMM}/{DD}.json` + `images/`。工具私有配置一律用 `data:get` / `data:set`。
3. **发版**：`package.json` version + `settings.vue` 版本文字同步，再 `pnpm build:win`，commit 文案 `update version to X.Y.Z`。
4. **主题**：`settingsStore` 单例，写入 `settings.json`，通过 `document.documentElement[data-theme]` 生效，支持 dark/light/system。
5. 代码里保留了大量 `console.log` 调试日志（router / main.ts / stores），属于项目既有风格，不要顺手清理。
6. 渲染层只用 `UButton` / `UIcon`（本地 alias 实现）+ 原生表单控件，**不要用 UCheckbox/UInput/UTabs/UModal/USlider**（会拉 Nuxt runtime 依赖报错）。
7. CSS 变量只有 9 个真实存在：`--bg-base` `--bg-card` `--bg-card-hover` `--bg-sidebar` `--bg-topbar` `--border` `--text-primary` `--text-secondary` `--text-muted`。`--bg-elevated`/`--bg-hover`/`--primary`/`--bg-input` 被老代码引用但**从未定义**，新代码禁用。
8. CSP 禁 `file:`，图片一律转 base64 data URL。
9. 图片只能走 jimp 已有的 5 个插件（bmp/gif/jpeg/png/tiff），**没有 webp**。
10. **IPC 传参禁止直接塞 Vue 响应式对象**：`ref/reactive/computed` 的 `.value` 是 Proxy，结构化克隆会抛 `An object could not be cloned`。`src/renderer/src/ipc/client.ts` 已用 `toPlain()`（`src/renderer/src/utils/plain.ts`）在 `invokeIpc`/`sendIpc` 层统一解包，业务代码无需手动 `toRaw`。但**绕过 `ipcClient` 直接调 `window.electron.ipcRenderer.invoke()` 会踩同一个坑**，别这么写。
11. **主进程日志用 `src/main/utils/logger.ts`**（`mlog/mwarn/merror`），同时 console + 落盘到 `<数据根目录>/logs/xxdl-tools-YYYY-MM-DD.log`。打包版看不到 console，排查问题必须靠落盘日志。`logFilePath()` 可取路径。
12. **`UIcon` / `UButton` 由 `@nuxt/ui/vite` 插件自动导入，不要手写 import**（`electron.vite.config.ts` 里 alias 重定向到了本地 `components/ui/`）。在任意 .vue 里直接用 `<UIcon>` / `<UButton>` 即可，手写成 `import UIcon from '.../UIcon.vue'` 反而会因为路径不对报错。
13. **全局快捷键（`globalShortcut`）在应用窗口聚焦时同样会回调**。所以「主进程全局 + 渲染层 window keydown 兜底」这种双保险会触发两次（复制两次、计数 +2）。必须用一个标志位让其中一方让路（quick-phrase 用 `registered` 字段：主进程注册成功的渲染层就跳过）。

## 现有工具
timestamp / json-formatter / har-viewer / base64 / yingdao-study / seentao-record / watermark(DOCX-PPT 内嵌图) / cloud-drive-share / image-hosting / **file-rename / image-watermark**（后两个支持递归目录 + 三选一输出，预设与 watermark 共用）/ **quick-phrase**（快捷短语批量管理，唯一有自己数据目录的工具）/ **fenxi-tools**（分析云素材工具，工作目录默认 `{数据根目录}/fenxi_tools`）/ **watermark-manager**（水印管理：预设的唯一维护入口，两个加水印工具里只能选不能改）。 / **video-watermark**（批量视频加水印：静态=全帧透明 PNG 复用 drawTiled/drawSingle + overlay；移动=overlay 时间表达式三轨迹多组错相；ffmpeg 运行时从 `cdn.npmmirror.com/binaries/ffmpeg-static/b6.1.1/ffmpeg-{platform}-{arch}.gz` 下载（单文件 gzip，zlib 解压即可，**不要用 @ffmpeg-installer**——内置的是 2018 年 ffmpeg）；输出统一 MP4；音轨 PCM/AC3 直接转 AAC；覆盖模式 transform 必须写 `.wm-tmp.mp4` 成功才替换，否则损毁原片；配置 SET_CONFIG 是合并写）。

## fenxi-tools 的两条特别约定
- **mysql2 不是依赖**，不写进 package.json。首次使用在工具里按需下载（默认 npmmirror，可换内网源）或手动指定目录，落在 `{工作目录}/_driver/node_modules`。所以**不要** `pnpm add mysql2`。
- **主进程加载外部 CJS 模块**用 `createRequire(join(app.getAppPath(), 'package.json'))`，不能用 `import.meta.url`（main 被编译成 CJS，import.meta 不存在）。

## 两套持久化机制（别混用）
- **工具私有配置**：`getToolData/setToolData` → `<数据根目录>/tools/<toolId>.json`。注意文件不存在时返回 `{}` **不是 null**。
- **quick-phrase 的分组数据**：不在这套里，是 `<用户自选目录>/<分组名>.json` + `<分组名>.meta.json`，由 `src/main/utils/quick-phrase-store.ts` 自己用 fs 读写。所以 `settings.vue` 的「清空所有工具数据」必须先调 `quick-phrase:clear-library` 再删配置，**顺序反了就读不到 dataDir**。

## 分类 section 是个坑
`src/renderer/src/data/tools.ts` 的 `categories` 数组**不是自动从 ToolCategory 生成的**。新增工具若用了尚未有 section 的分类（如 `ToolCategory.Text`），必须同时在 `categories` 里加一段，否则该工具只在「全部工具」里出现、在任何分类下都找不到。

## 水印预设的三条不变量（改水印相关代码前必看）
- 一个预设可带 `items: {type, content}[]`（最多 8 组），**`type`/`content` 是首项的镜像**，由 `finalizeWatermarkPreset()` 在 `SAVE_PRESET` 里同步；读取侧一律用 `normalizeWatermarkItems()`（缺 items 就退化成单项，老数据零迁移）。
- 多组只在 `position === 'tile'` 时生效，逐行循环（第 1 行 A、第 2 行 B…），行高/行内步长各按当行水印尺寸算，跨行不列对齐。非平铺只画第 1 组。
- 文字水印由渲染层 Canvas 预渲染，贴图用**显式下标** `textImages: {index, path}[]` 传主进程（不要改成靠数组位置，空项/并发会错位）。`prepareWatermarkSources()` 的结果可在多张图之间复用，批量处理务必只算一次。
- 预设 UI 三件套：维护只在 **watermark-manager** 工具（`WatermarkPresetForm.vue` 表单体）；两个加水印工具只挂 `WatermarkPresetPicker.vue`（选择器，底部有跳水印管理入口），**不要再往工具页加新增/编辑入口**。展示文案统一走 `utils/watermark-preset-view.ts`。

## 环境注意
- **`core.autocrlf=true`：禁止用 `git checkout -- <file>` 回退文件**——检出成 CRLF（lint 全告警）且会丢未提交改动。撤销编辑要手改；被 checkout 过的文件用 `sed -i 's/\r$//'` 转回 LF。
- **inline style 会压过 scoped CSS 的 :hover**：需要 hover/active 变色的元素，底色/描边一律写在 CSS 类里，inline 只放固定值。当前选中态用 `:class` + CSS 实现（参考 WatermarkPresetPicker / watermark-manager.vue）。
- Windows 下 GPU 磁盘缓存报错已在 `src/main/index.ts` 用 `disk-cache-size=0` + `disable-gpu-cache` 规避，勿删。
- 自动更新依赖环境变量 `VITE_UPD_URL` / `VITE_UPD_SLUG`，未配置时自动禁用。
- **`pnpm build:win` 可能卡在 electron-builder 拉取 GitHub 资源**（报 `connect ETIMEDOUT ...:443`）。`.npmrc` 里已备好国内镜像但**默认注释着**。应急命令：
  ```bash
  ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/ pnpm build:win
  ```
  本地缓存位置：`%LOCALAPPDATA%\electron-builder\Cache`、`%LOCALAPPDATA%\electron\Cache`（内含各版本 electron zip）。

## 发版流程（README「发布版本」）
1. `package.json` 的 `version` 与 `src/renderer/src/pages/settings.vue` 第 234 行版本文字同步 +0.0.1
2. `pnpm build:win` → 产出 `dist/xxdl-tools-{version}-setup.exe` + `.blockmap`，同时刷新 `dist/latest.yml`
3. `git commit -m "update version to X.Y.Z"`（`dist/` 已在 gitignore 中，不进仓库）
