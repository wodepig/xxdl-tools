# 任务拆解

## S1 共享契约与存储层 ✅

- [x] `src/shared/types/quick-phrase.ts`：数据结构、`QUICK_PHRASE_IPC` 常量、IPC 入参/返回类型
- [x] `src/shared/index.ts` 追加导出
- [x] `src/main/utils/quick-phrase-store.ts`
  - [x] 文件名消毒（NFC / 非法字符 / 保留名 / `.meta` 冲突 / 长度）
  - [x] 分组 CRUD（含重命名时 json + meta 成对改名与回滚）
  - [x] 条目 mutation（create / update / delete / reorder / set-flags）
  - [x] moveItems（条目与统计一起迁移，ID 冲突重建）
  - [x] reportStats（按 groupId 合并，每 meta 一次读写）
  - [x] globalSearch（权重 标题 > 标签 > 正文，上限 300）
  - [x] 导出（整库/单分组 JSON 信封、单分组 CSV + BOM）
  - [x] 导入（token 预览 + overwrite/skip/rename 三种策略）
  - [x] clearLibrary（只删校验通过的分组与 meta）
  - [x] 按目录串行化的写队列 + 原子写（tmp + rename）
- [x] `pnpm typecheck:node` 通过

## S2 主进程 handler ✅

- [x] `src/main/tools/quick-phrase.ts`：18 个 channel，入参 `unknown` 逐字段收窄
- [x] `src/main/tools/index.ts` 注册
- [x] `pnpm typecheck:node` 通过

## S3 渲染层接线 ✅

- [x] `src/renderer/src/ipc/client.ts` 加 `quickPhrase` 命名空间
- [x] `src/renderer/src/data/tools.ts` 加工具条目 + 「文本处理」分类 section
- [x] `pnpm typecheck:web` 通过

## S4 页面核心 ✅

- [x] 初始化选目录弹窗（预填默认目录 + 浏览 + 开始使用）
- [x] 分组列表 / 新建 / 重命名 / 删除（带确认）
- [x] 短语列表 / 新建 / 编辑 / 删除
- [x] 直接复制（`copiedKey` 单条勾选反馈）
- [x] 组内搜索
- [x] 配置持久化（防抖 400ms）
- [x] Toast / loading / 空状态

## S5 附加功能 ✅

- [x] `src/renderer/src/utils/quick-phrase-template.ts`：变量解析与预览
- [x] 编辑后复制（含变量插入、解析后预览、可选保存回原短语）
- [x] 全局搜索（250ms 防抖 + 请求序号丢弃过期响应 + 点击跳转并高亮 2 秒）
- [x] 置顶 / 收藏 / 热度排序
- [x] 批量删除 / 移动到其他分组
- [x] HTML5 拖拽排序（同区限制）
- [x] 导入 / 导出

## S6 收尾 ✅

- [x] `settings.vue` 清空数据联动（先清短语库再删配置）
- [x] 临时断言脚本 79 项全过（已删除）
- [x] 规格文档三件套
- [x] `pnpm typecheck` + `pnpm build` 全绿
