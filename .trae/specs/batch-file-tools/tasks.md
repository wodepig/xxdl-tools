# 任务清单：文件批量重命名 & 批量图片加水印

## S1 shared 层 ✅
- [x] `src/shared/types/scan.ts` —— ScannedFile / ScanOptions / ScanResult / IMAGE_EXTS
- [x] `src/shared/types/output.ts` —— OutputMode / OutputConfig / ConflictPolicy / ApplyResult
- [x] `src/shared/rename-engine.ts` —— 变量渲染、日期格式串、三种规则、文件名消毒
- [x] `src/shared/types/file-rename.ts` + `FILE_RENAME_IPC`
- [x] `src/shared/types/image-watermark.ts` + `IMAGE_WATERMARK_IPC`
- [x] `src/shared/index.ts` 追加导出
- [x] `pnpm typecheck` 绿

## S2 主进程 utils ✅
- [x] `fs-scan.ts` —— 两阶段异步递归、5000 上限、15s 预算、默认排除目录
- [x] `image-meta.ts` —— png/jpeg/gif/bmp/webp/tiff header 解析
- [x] `output-path.ts` —— 目标路径、冲突消解、批处理执行器（含两阶段）
- [x] `progress.ts` —— 进度推送 + CancelToken
- [x] `pnpm typecheck:node` 绿

## S3 抽取水印引擎 ✅
- [x] 新增 `watermark-engine.ts`（applyWatermarkToImage 加可选 outPath、generateThumbnail 用 nativeImage）
- [x] 新增 `watermark-presets.ts`（两工具共用 watermark.json）
- [x] `watermark.ts` 改为 import，handler 逻辑不动
- [x] 回归：原地覆写语义、content 空时不写文件的旧行为均已断言覆盖

## S4 file-rename 主进程 ✅
- [x] select-dir / scan / apply / cancel / progress / open-folder / get-config / set-config
- [x] `tools/index.ts` 注册

## S5 file-rename 渲染层 ✅
- [x] `OutputModePicker.vue`（三选一 + 平铺开关 + 冲突策略 + 嵌套目录警告）
- [x] `pages/tools/file-rename.vue`（目录、列表、规则、输出、执行五段卡片）
- [x] `client.ts` 加 `fileRename` 命名空间
- [x] `tools.ts` 加工具条目

## S6 image-watermark 主进程 ✅
- [x] select-dir / select-output-dir / scan / thumbnail / preview / apply / cancel / progress / open-folder / config
- [x] `tools/index.ts` 注册

## S7 image-watermark 渲染层 ✅
- [x] `utils/watermark-text.ts`（renderTextAsImage / createSampleImage / stripDataUrl / 位置选项）
- [x] `composables/useWatermarkPresets.ts`
- [x] `components/tools/watermark/WatermarkPresetEditor.vue`（支持 editPresetId 直接进入编辑态）
- [x] `pages/tools/image-watermark.vue`（格式勾选、缩略图懒加载、预览、输出、执行）
- [x] `watermark.vue` 改为复用上面两项
- [x] `client.ts` 加 `imageWatermark` 命名空间

## S8 收尾 ✅
- [x] `.trae/specs/batch-file-tools/` 三件套
- [x] `pnpm typecheck` + `pnpm build` 全绿
- [x] 逻辑断言测试（22 + 24 + 23 + 14 项）

## 待人工验证（需启动 GUI）
- [ ] 造一个含子目录/孙子目录/中文名/同名冲突的测试目录，三种规则各跑一遍
- [ ] 三种输出模式各跑一遍，确认结果符合预期
- [ ] 批量水印：格式勾选 → 扫描 → 缩略图 → 选预设 → 预览 → 应用
- [ ] 预设双向互通：新页面建预设 → 回 DOCX 水印页能看到并可用，反之亦然
- [ ] DOCX/PPT 水印全流程回归（改动了 watermark.ts）
