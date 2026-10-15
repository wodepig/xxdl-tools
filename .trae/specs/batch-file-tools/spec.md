# 文件批量重命名 & 批量图片加水印

## 背景

工具箱的「图片处理」分类之前只有「DOCX/PPT 水印添加」和「图床工具」，缺少面向**本地目录批量处理**的能力。本次新增两个工具，都围绕「选一个主目录 → 递归遍历所有子目录和孙子目录 → 列出文件 → 预览 → 批量应用」。

## 目标

| 工具 | id | 能力 |
|---|---|---|
| 文件批量重命名 | `file-rename` | 递归列出目录下所有文件，三种改名规则，改前/改后对照预览 |
| 批量图片加水印 | `image-watermark` | 按勾选格式递归列出图片，复用 DOCX/PPT 水印预设，单张效果预览 |

## 需求要点

### 改名规则（file-rename）
1. 前/后缀追加
2. 变量模板重排
3. 查找替换（纯字符串，不做正则）

可用变量：
- 基础：`{name}` `{ext}` `{index}` `{dirIndex}` `{dirname}`
- 时间：`{date}` `{time}` `{created}` `{modified}`，支持 `{date:YYYY-MM-DD}` 格式串
- 属性：`{size}` `{width}` `{height}`
- 补零写法：`{index:001}`

### 输出方式（两工具通用）
- `overwrite` 覆盖：原地改写，原文件消失
- `copy` 复制：同目录生成副本，原文件保留
- `newDir` 输出到新目录：附「保持相对结构 / 平铺」开关

冲突策略可选：自动改名（默认）/ 跳过 / 直接覆盖。

### 图片格式（image-watermark）
`png` `jpg` `jpeg` `bmp` `tiff` `gif`。**不含 WebP** —— jimp 1.6.1 未安装 webp 插件，已核实依赖树只有 js-bmp/gif/jpeg/png/tiff。

## 设计决策

| 决策 | 理由 |
|---|---|
| 改名计算放渲染层（纯函数引擎） | 改规则时零延迟刷新预览，主进程只接收算好的新名，不做字符串运算 |
| 水印预设与 DOCX/PPT 工具共用 `watermark.json` | 一边新建另一边立即可用，避免两份预设漂移 |
| 预设编辑弹窗抽成 `WatermarkPresetEditor.vue` | 消除约 400 行模板重复，两个页面共用 |
| 递归扫描抽到 `src/main/utils/fs-scan.ts` | 两工具同构，各写一份必然行为漂移 |
| `applyWatermarkToImage` 加可选 `outPath` | 不传时原地覆写，DOCX 工具行为 100% 不变 |
| 图片宽高用手写 header 解析 | 不引入新依赖，避免 jimp 全量解码几千张图 |
| 缩略图按需加载 + 分页 + LRU | 扫描阶段生成几千张缩略图会直接卡死 |

## 文件清单

### 新增
- `src/shared/types/scan.ts` `output.ts` `file-rename.ts` `image-watermark.ts`
- `src/shared/rename-engine.ts`（纯函数改名引擎）
- `src/main/utils/fs-scan.ts` `image-meta.ts` `output-path.ts` `progress.ts` `watermark-engine.ts` `watermark-presets.ts`
- `src/main/tools/file-rename.ts` `image-watermark.ts`
- `src/renderer/src/utils/watermark-text.ts`
- `src/renderer/src/composables/useWatermarkPresets.ts`
- `src/renderer/src/components/tools/watermark/WatermarkPresetEditor.vue`
- `src/renderer/src/components/tools/OutputModePicker.vue`
- `src/renderer/src/pages/tools/file-rename.vue` `image-watermark.vue`

### 修改
- `src/main/tools/watermark.ts` —— 复用 `watermark-engine` / `watermark-presets`
- `src/main/tools/index.ts` —— 注册两个新工具
- `src/renderer/src/ipc/client.ts` —— 新增 `fileRename` / `imageWatermark` 命名空间
- `src/renderer/src/data/tools.ts` —— 新增两条 `ToolDefinition`
- `src/renderer/src/pages/tools/watermark.vue` —— 复用 `renderTextAsImage` 与 `WatermarkPresetEditor`
- `src/shared/index.ts` —— 追加导出

## 验证结果

- `pnpm typecheck` / `pnpm build` 全绿
- 改名引擎 22 项断言全过（含消毒、补零、日期格式、查找替换边界）
- 输出路径与文件操作 24 项断言全过（三种模式、批内冲突、两阶段顺序陷阱 a→b/b→c、取消）
- 递归扫描与图片尺寸解析 23 项断言全过（4 层深度、排除规则、png/jpeg/bmp/tiff 尺寸）
- 水印引擎 14 项断言全过（原地覆写语义保留、outPath 副本、content 空时旧行为不变）
