# xxdl-tools

An Electron application with Vue and TypeScript

## Recommended IDE Setup

- [VSCode](https://code.visualstudio.com/) + [ESLint](https://marketplace.visualstudio.com/items?itemName=dbaeumer.vscode-eslint) + [Prettier](https://marketplace.visualstudio.com/items?itemName=esbenp.prettier-vscode) + [Volar](https://marketplace.visualstudio.com/items?itemName=Vue.volar)

## Project Setup

### Install

```bash
$ pnpm install
```

### Development

```bash
$ pnpm dev
```

### Build

```bash
# For windows
$ pnpm build:win

# For macOS
$ pnpm build:mac

# For Linux
$ pnpm build:linux
```

## 数据存储规则

结构化数据全部存到 SQLite 数据库 `workbench.db`，位于**用户自选的数据存储目录**（首次使用时应用内弹窗引导选择）。目录路径以指针文件形式保存在 Electron `userData` 下，升级/重装不会丢失。使用 Electron 内置的 `node:sqlite`（`DatabaseSync`，同步 API），无原生模块依赖。

### 存储路径

- 目录指针：`{userData}/xxdl-tools-data-dir.json`
- 数据库：`{用户所选数据根目录}/workbench.db`（WAL 模式，运行时另有 `-wal` / `-shm`）
- 日志：`{数据根目录}/logs/xxdl-tools-YYYYMMDD.log`
- 首次启动：应用内弹出引导弹窗，由用户指定数据根目录（「暂不设置」时以 `{userData}/data/` 为临时目录）

### 表结构

| 分组 | 表 | 内容 |
|------|----|------|
| 工作台全局 | `workbench_config` | 纵向 KV：`max_history_records`、`app_settings`（含个人资料/主题配色/菜单布局/待办提醒）、`data_dir_setup_dismissed` 等 |
| 工作台全局 | `tool_registry` | 工具清单（由 `TOOL_IDS` 驱动 seed） |
| 工作台全局 | `tool_state` | 上次打开时间、打开次数、排序 `sort_order`、分类 `category_override` |
| 工作台全局 | `window_state` | 窗口上次位置 / 尺寸 / 最大化状态 |
| 工作台全局 | `schema_meta` | 预留命名空间等元数据（不再承担 schema 版本判断） |
| 工作台全局 | `schema_migrations` | 已执行的 SQL 文件、SHA-256、执行时间和耗时 |
| 每工具独立 | `<prefix>_config` | 该工具整份配置 JSON（前缀 `tool_` + id 连字符转下划线） |
| 每工具独立 | `<prefix>_dir_history` | 目录选择历史，按 `max_history_records` 去重裁剪 |
| 专属表 | `tool_watermark_presets` | 水印预设（三个加水印工具共用） |
| 专属表 | `tool_har_viewer_sessions` / `tool_json_formatter_sessions` | 会话元数据 / 全文 |
| 专属表 | `tool_quick_phrase_groups` / `_items` / `_item_stats` | 快捷短语分组、条目、使用统计 |
| 工作台业务 | `project` / `project_task` / `project_prompt` / `project_module` / `project_asset` / `project_lead` / `project_dict` / `todo_item` | 项目、任务（类型/优先级/模块/截止）、提示词（支持回收站）、模块、资料库、线索、字典、待办（截止支持日期/时间、提醒） |

> 备份与导出文件写到数据根目录的 `backups/`；备份是 `VACUUM INTO` 生成的完整 SQLite 文件，恢复前会自动留一份 `workbench.pre-restore-<时间>.db`。

数据库的表结构、索引、内置菜单和默认数据统一由仓库根目录的 `sql/` 文件管理。应用启动时不再用 `ensureSchema()` 自动建表或 seed：空库先确认、自动备份，再执行 `sql/001init.sql`；以后的结构变更继续新增带数字前缀的 SQL 文件。已有业务表但没有迁移记录的旧库会被阻止启动，需按 [数据库迁移说明](docs/database-migrations.md) 人工核对并补记。**增删列、索引、默认菜单或新增工具，都必须同时提交新的 SQL 文件。**

### 仍留在文件系统的数据

HAR / JSON 导入导出文件、OSS 下载图、水印预览临时图、ffmpeg 二进制、分析云工作目录里的 `.env` / `req.json` / `result/*.json`、日志。这些是用户业务文件，不入库。

### 新增工具

提示词: 我要新建一个json格式化工具, 学习项目风格, 先做原型图放到 docs目录中,写任务计划到.trae\specs

1. `sql/` 新增下一个序号文件，写入该工具的注册表、默认状态等数据，并按需要写专属表 DDL；`src/shared/tools.ts` 的 `TOOL_IDS`、`TOOL_META` 同步加一项（不再自动建表或 seed）
2. `src/main/tools/{id}.ts` 写 handler，并在 `src/main/tools/index.ts` 注册
3. `src/renderer/src/data/tools.ts` 加展示定义（有一致性自检告警）
4. `src/renderer/src/pages/tools/{id}.vue` 建页面
5. `src/renderer/src/pages/settings.vue` 设置版本号、`package.json` 设置版本号

### 发布版本
发版功能需要在以下地方更新版本号, 默认为增加0.0.1：
- `package.json` 中的`version`字段
- `src\renderer\src\pages\settings.vue#234` 中的版本文字
接着运行打包命令
```bash
$ pnpm build:win
```
运行成功后, 提交到 git 仓库, commit信息为`update version to 新版本`

完成
