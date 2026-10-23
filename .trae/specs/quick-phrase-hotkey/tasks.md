# 全局快捷键 —— 任务分解

## S1 模板下沉共享层 + 快捷键类型 ✅

- [x] 新建 `src/shared/quick-phrase-template.ts`（TEMPLATE_VARS / hasClipboardPlaceholder / renderTemplate）
- [x] 改造 `src/renderer/src/utils/quick-phrase-template.ts` 保留 buildTemplateContext 并 re-export
- [x] `shared/types/quick-phrase.ts` 增加 QuickPhraseHotkeyBinding / QuickPhraseHotkeyView / 4 个 IPC 常量
- [x] Config 增加 `hotkeys` 字段
- [x] `pnpm typecheck:node` + `typecheck:web` 通过

## S2 主进程快捷键引擎 + store 绑定读写 ✅

- [x] 新建 `src/main/utils/quick-phrase-hotkeys.ts`
  - [x] parseAccelerator 规范化与校验（硬禁组合、主键范围、必须有 Ctrl/Alt）
  - [x] acceleratorLabel 平台化展示
  - [x] startHotkeys / refreshHotkeys / stopHotkeys（只解绑自己注册的）
  - [x] fireHotkey：渲染变量 → clipboard.writeText → reportStats → 推事件
  - [x] buildHotkeyViews（带短语标题、exists、registered）
- [x] store 增加 readHotkeys / upsertHotkey / removeHotkey / setHotkeyEnabled / prune* / clearHotkeys
- [x] `pnpm typecheck:node` 通过

## S3 主进程 handler 与启动时注册 ✅

- [x] 4 个 handler：LIST_HOTKEYS / SET_HOTKEY / REMOVE_HOTKEY / TOGGLE_HOTKEY
- [x] 删除分组、删除条目、清空短语库时清理失效绑定并 refresh
- [x] `src/main/index.ts`：app ready 后 startHotkeys，will-quit 解绑
- [x] `src/main/ipc/data.ts`：清空配置时同步解绑
- [x] `pnpm typecheck:node` 通过

## S4 渲染层接线与快捷键管理 UI ✅

- [x] `ipc/client.ts` 加 4 个方法
- [x] 新建 `HotkeyManager.vue`（录制 / 列表 / 启停 / 解绑 / 冲突提示）
- [x] 页面：工具栏入口、短语行内绑定按钮、已绑按键徽章
- [x] 页面：应用内 keydown 兜底（registered 时让路，避免重复复制）
- [x] 页面：hotkey-fired 事件 toast、loaded 变化时刷新绑定表
- [x] `pnpm typecheck:web` 通过

## S5 收尾验证与文档 ✅

- [x] 76 项断言：accelerator 校验 38 / 绑定存储 21 / 模板渲染 11 / 展示标签 3（含未被硬禁字母逐个验证）
- [x] `.trae/specs/quick-phrase-hotkey/` 三件套
- [x] `pnpm typecheck` + `pnpm build` 全绿

## 遗留

- 全局快捷键无 Tray 反馈：窗口不可见时触发没有视觉提示，用户需自行粘贴验证。
- 未做自动粘贴。
