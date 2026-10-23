# 快捷短语 —— 全局快捷键绑定

## 背景

快捷短语的核心使用场景是在别的软件里（微信、客服系统、浏览器）粘贴话术。
只在工具页内点复制，用户还要来回切窗口，实用性有限。因此给短语绑定**全局快捷键**：
在任意软件里按下，就把短语渲染后写入系统剪贴板，再到目标位置 Ctrl+V。

## 决策

| 项 | 结论 |
|---|---|
| 生效范围 | 全局 + 应用内。主进程用 `globalShortcut` 注册；页面再补一层兜底 |
| 触发行为 | 只复制到剪贴板。不做自动粘贴（需原生模块或 SendKeys，焦点时序不可靠） |
| 可绑定组合 | 自由录制。修饰键自由组合，主键限字母 / 数字 / F1-F12，必须带 Ctrl 或 Alt |
| 存储位置 | `tools/quick-phrase.json` 的 `hotkeys` 数组，不进分组文件 |
| 变量处理 | 触发时当场解析，`{clipboard}` 由主进程用 `clipboard.readText()` 读 |

## 为什么绑定不放在分组文件里

1. 快捷键必须**全局唯一**，独立成一维数组天然保证唯一；放进分组文件要做跨文件查重。
2. 导出分组给他人时不该带上本机的按键习惯。

## 数据

```ts
// tools/quick-phrase.json
hotkeys: [
  { accelerator: 'CommandOrControl+1', groupId: 'g_xxx', itemId: 'i_xxx', enabled: true, updatedAt: '...' }
]
```

`accelerator` 用 Electron 规范串，规范化顺序固定为 `CommandOrControl + Alt + Shift + 主键`。

## 关键实现

### 变量渲染下沉到共享层

全局触发时渲染层没有焦点，`navigator.clipboard` 不可用，所以模板渲染必须由主进程完成。
纯逻辑抽到 `src/shared/quick-phrase-template.ts`，主进程和渲染层各自己构建上下文
（主进程用 `clipboard.readText()`，渲染层用 `navigator.clipboard.readText()`）。
**两边必须共用同一份渲染函数**，否则同一条短语在页面复制和在全局触发的结果会不一致。

### 避免重复触发

`globalShortcut` 是系统级注册，**应用窗口聚焦时同样会回调**，
同时渲染层的 `window keydown` 也会收到同一次按键 → 会复制两次、copyCount +2。

处理：页面命中绑定后，若该 accelerator 在主进程已注册成功（`registered === true`）就直接 return，
只有注册失败（被别的程序占用）的才由页面兜底。

### 失效绑定清理

- 删除分组 → `pruneHotkeysByGroup`
- 删除条目 → `pruneHotkeysByItems`
- 清空短语库 → `clearHotkeys`
- `settings` 的「清空所有工具数据」删的是配置文件，走 `data:delete`，
  在 `src/main/ipc/data.ts` 里对 `quick-phrase` 特判后 `refreshHotkeys()`，
  否则那些键会一直被占着却触发不了。

以上每处清理后都要 `refreshHotkeys()`，否则 globalShortcut 仍持有已失效的注册。

### 硬禁组合

占掉这些会导致系统级功能不可用，直接拒绝绑定：
`Ctrl+C/V/X/A/Z/Y/S/F/P/N/T/R/W/Q`、`Ctrl+Shift+Q/W`、`Alt+F4`、`Ctrl+Alt+Delete`。
其余允许，UI 提示「可能与其它程序冲突」。

主键只支持字母 / 数字 / F1-F12 —— Electron 的 accelerator 对其它键名（Space、Comma 等）
支持不一致，限制范围最稳。用 `e.code` 而非 `e.key`，不受输入法与大小写影响。

## 文件

| 文件 | 职责 |
|---|---|
| `src/shared/quick-phrase-template.ts` | 新增。纯模板渲染，主/渲染共用 |
| `src/main/utils/quick-phrase-hotkeys.ts` | 新增。校验、注册、触发、列表 |
| `src/main/utils/quick-phrase-store.ts` | 改。绑定读写与失效清理 |
| `src/main/tools/quick-phrase.ts` | 改。4 个 handler + 清理挂钩 |
| `src/main/index.ts` | 改。app ready 后启动，`will-quit` 解绑 |
| `src/main/ipc/data.ts` | 改。清空配置时同步解绑 |
| `src/renderer/src/components/tools/quick-phrase/HotkeyManager.vue` | 新增。录制与管理 UI |
| `src/renderer/src/pages/tools/quick-phrase.vue` | 改。入口、行内按钮、应用内兜底、事件 toast |

## 已知限制

- 全局快捷键会占用该组合键原本的功能（如浏览器 Ctrl+1 切标签页），这是系统级注册不可避免的。
- 窗口完全不可见时触发没有视觉反馈（没有 Tray），用户需自行粘贴验证。
- 不支持自动粘贴。
