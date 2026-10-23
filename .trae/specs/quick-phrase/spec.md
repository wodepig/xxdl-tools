# 快捷短语批量管理（quick-phrase）

## 目标

在「文本处理」分类下提供常用短语的分组管理与快捷复制能力。数据以「一个分组 = 一个 `.json` + 一个 `.meta.json`」的扁平文件结构存放，用户可以自选数据目录（可与网盘同步目录打通）。

## 数据模型

### `<数据目录>/<分组名>.json`

```json
{
  "schemaVersion": 1,
  "group": { "id": "group_xxx", "name": "客服话术", "createdAt": "...", "updatedAt": "..." },
  "items": [
    {
      "id": "phrase_xxx",
      "title": "欢迎语",
      "content": "您好，今天是 {date}",
      "tags": ["客服"],
      "pinned": false,
      "favorite": false,
      "sortOrder": 1000,
      "createdAt": "...",
      "updatedAt": "..."
    }
  ]
}
```

- `group.id` 创建后永久稳定，重命名分组不改 ID。
- `sortOrder` 用 1000/2000/3000 间隔值，拖拽后主进程统一重排。
- 时间统一 UTC ISO 8601 字符串。
- `title` 可空，`content` 必须含非空白字符。

### `<数据目录>/<分组名>.meta.json`

```json
{
  "schemaVersion": 1,
  "groupId": "group_xxx",
  "updatedAt": "...",
  "statsById": {
    "phrase_xxx": { "editCount": 3, "copyCount": 27, "lastEditedAt": "...", "lastCopiedAt": "...", "lastUsedAt": "..." }
  }
}
```

计数规则：
- 新建短语建零值统计；删除短语删统计；移动短语带走统计。
- 置顶 / 收藏 / 排序**不计**编辑次数。
- 「编辑后复制」未勾选保存时只加复制数。
- 只有 `navigator.clipboard.writeText()` 成功后才计数。

### 工具配置 `<数据根目录>/tools/quick-phrase.json`

只存界面偏好 + `dataDir`。`SET_CONFIG` 不接受 `dataDir`，改目录必须走 `INITIALIZE`。

## 文件命名

分组名即文件基名，消毒顺序：

1. NFC 规范化
2. 去掉误输的 `.json` / `.meta.json` 后缀
3. 去首尾空白和点
4. 控制字符与 Windows 非法字符 `\/:*?"<>|` → `_`
5. 合并连续 `_`
6. 保留名检查（`CON/PRN/AUX/NUL/COM1-9/LPT1-9`）→ 前缀 `_`
7. 禁止以 `.meta` 结尾（否则与 meta 文件撞车）
8. 长度上限 100 code point，完整路径上限 240 字符

重名检测用 `normalize('NFC').toLowerCase()`（Windows 大小写不敏感）。新建/重命名冲突直接报错，不自动加序号；仅导入的 `rename` 策略生成 `客服话术 (2)`。

## 关键实现决策

| 议题 | 决策 | 理由 |
|---|---|---|
| 统计上报 | 渲染层累积增量 + 750ms 防抖 flush，满 20 条立即 flush | 每次复制都写 meta 磁盘压力太大；允许崩溃丢失 <750ms 的少量计数 |
| 并发 | store 内按数据目录串行化的 Promise 写队列 | 统计 flush 与保存可能同时操作同一文件 |
| 乐观并发 | **不做** revision 校验 | 单窗口单用户场景不需要，徒增每个 mutation 的参数复杂度 |
| 分组重命名 | 写新 → 删旧，中途失败清理已生成的新文件 | 比 staging/backup 双阶段简单得多，失败面也小 |
| 全局搜索 | 主进程遍历读文件，250ms 防抖，上限 300 条 | 分组数量级很小，不需要 mtime 缓存 |
| 高亮 | 把文本拆成命中/非命中片段分别渲染 | 不用 `v-html`，避免内容注入 |
| 变量替换 | 全部在渲染层，文件存模板原文 | 主进程不读剪贴板；`{clipboard}` 只在打开弹窗或手动刷新时读 |
| 拖拽 | 原生 HTML5 drag-and-drop | 无依赖；仅在手动排序、无搜索、未筛选时启用 |
| 导入 | 只支持 JSON；两阶段（token 预览 + 策略执行） | CSV 解析状态机风险大；token 避免把任意路径交给后续 IPC |
| 导出 | 整库/单分组 JSON 共用同一信封；单分组额外支持 CSV（UTF-8 BOM） | 一个导入器搞定两种范围；BOM 保证 Excel 识别中文 |

## 界面

```
标题栏：图标 + 标题 + 目录 | 导入 / 导出 / 打开目录 / 切换目录
├─ 左栏 w-56：分组列表（名称 + 条目数 + 复制总数，hover 出重命名/删除）
└─ 右栏：
   ├─ 搜索框（组内 / 全局分段切换）+ 新建短语
   ├─ 次级栏：分组名 + 收藏筛选 + 排序 + 批量操作
   └─ 列表：拖动柄、标题、正文、标签、热度、hover 出复制/编辑后复制/编辑/置顶/收藏/删除
```

弹窗（页内 `fixed inset-0 z-[60]`，只用 UButton/UIcon + 原生表单）：初始化选目录、新建/重命名分组、新建/编辑短语、编辑后复制、删分组确认、删短语确认、移动到分组、导入预览、导出设置。

## 变量占位符

`{date}` `{time}` `{datetime}` `{year}` `{month}` `{day}` `{weekday}` `{clipboard}` `{nl}`。未知占位符原样保留。

## 与其他模块的联系

- 预设/配置存储沿用 `getToolData/setToolData`，落盘 `<数据根目录>/tools/quick-phrase.json`。
- 「设置 - 清空所有工具数据」会先调 `quick-phrase:clear-library` 再删配置（顺序不能反，否则读不到数据目录）。
- `clearLibrary` 只删结构校验通过的分组与 meta，绝不递归删用户自选目录。
