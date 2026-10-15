# 项目长期笔记：xxdl-tools（筱筱的工具箱）

## 技术栈
Electron 39 + Vue 3.5 + TypeScript 5.9 + electron-vite 5 + Vite 7 + @nuxt/ui v4 + tailwindcss v4。
包管理器 pnpm。构建：electron-builder（`electron-builder.yml`）。

## 目录职责
- `src/main/` — 主进程。`index.ts` 建窗（1200x800、无边框菜单栏、preload sandbox:false）；`ipc/` 分模块注册 handler；`tools/` 每个工具一个 handler 文件；`storage/` JSON 文件存储；`utils/paths.ts` 数据根目录。
- `src/main/utils/` — 非 IPC 的纯工具：`fs-scan.ts`（异步递归目录扫描，两工具共用）、`image-meta.ts`（图片 header 解析宽高，零依赖）、`output-path.ts`（输出路径/冲突消解/批处理执行器）、`progress.ts`（进度推送+CancelToken）、`watermark-engine.ts`（jimp 水印绘制+缩略图）、`watermark-presets.ts`（读写 tools/watermark.json）。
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

## 现有工具
timestamp / json-formatter / har-viewer / base64 / yingdao-study / seentao-record / watermark(DOCX-PPT 内嵌图) / cloud-drive-share / image-hosting / **file-rename / image-watermark**（后两个支持递归目录 + 三选一输出，预设与 watermark 共用）。

## 环境注意
- Windows 下 GPU 磁盘缓存报错已在 `src/main/index.ts` 用 `disk-cache-size=0` + `disable-gpu-cache` 规避，勿删。
- 自动更新依赖环境变量 `VITE_UPD_URL` / `VITE_UPD_SLUG`，未配置时自动禁用。
