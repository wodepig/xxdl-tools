# SQLite 数据库迁移

数据库结构、内置菜单和初始默认数据都由仓库根目录 `sql/` 下的 SQL 文件管理。应用运行时不再自动建表、补列或 seed。

## 文件规则

- `001init.sql` 是只供空数据库执行一次的初始基线，包含当前表、索引、默认菜单和默认设置。
- 后续文件放在同一目录，使用三位数字前缀，例如 `002add_project_field.sql` 或 `003_backfill.sql`。序号从 001 开始连续、唯一，执行器按序号从小到大运行。
- 文件是不可变历史。已经执行过的文件不能修改、删除或重命名；需要纠正时新增一个更高的序号。
- 每个文件只写 DDL/DML。不要写 `BEGIN`、`COMMIT`、`ROLLBACK`、`VACUUM`、`ATTACH` 或切换 `PRAGMA`；执行器把本轮全部文件放在一个事务里，并开启外键。
- 新增工具、菜单或默认值也需要新增迁移文件。`TOOL_IDS`、`TOOL_META` 等仍是业务代码常量和“恢复默认”的参考值，但不会在启动时向数据库补行。

## 自动执行记录

`schema_migrations` 表保存成功的执行记录：

| 列            | 内容                                 |
| ------------- | ------------------------------------ |
| `filename`    | SQL 文件名称，主键                   |
| `sha256`      | 文件原始字节的 SHA-256，小写十六进制 |
| `executed_at` | 提交前的执行完成时间，UTC 毫秒时间戳 |
| `duration_ms` | 该文件本次执行耗时                   |
| `size_bytes`  | 文件字节数                           |

文件和记录在同一个 SQLite 事务内提交，失败则一起回滚。应用不会把失败尝试记为已执行。已发布文件如果被改动、删除，或者记录不是当前文件清单的连续前缀，应用会停止启动，不自动修复记录。

启动时的流程：

1. 没有表、索引等应用结构：列出全部待执行 SQL，确认后先备份，再在事务内执行。
2. 有记录且记录与当前文件哈希、顺序一致：没有待执行 SQL时直接启动，不确认、不备份；有新增文件时确认、备份、执行。
3. 已有表但没有 `schema_migrations` 表或记录为空：停止启动，要求人工补记，不自动执行初始化 SQL。

迁移前自动备份位于当前数据目录的 `backups/workbench.pre-migration-时间戳.db`。每个成功记录和备份路径写入日志。设置页的“备份数据库”仍可手动选择保存位置，二者使用同一份 SQLite 快照实现。

切换数据目录和恢复备份也不能绕过上述检查。恢复一个较旧但记录合法的备份后会再次确认并执行未完成的 SQL；取消或失败会还原恢复前的数据库。

## 人工补记旧数据库

从早期版本升级的数据库已有实际表结构，但没有 `schema_migrations` 记录。应用不会猜测它是否与基线完全一致，也不会自动写入记录。

1. 完整退出应用。先另存一份整个数据目录，或关闭应用后用 SQLite 的备份命令复制 `workbench.db`。不要只复制正在写入的主文件而漏掉 `-wal` 中的内容。
2. 在 SQLite 客户端中核对实际表、列、索引和默认数据是否与当前应用的 `sql/001init.sql` 基线一致。结构不一致时先人工核对来源并调整结构；补记只表示“这份库已经具备基线结构”，不会执行基线中的任何 DDL 或 INSERT。
3. 手工建立并填写记录。当前 `001init.sql` 的 SHA-256 为 `545efc4f321ce344e235602d4b86cb4f0c3deb38d3f089eda7724dbc08b2ffa3`，大小 `28623` 字节。下列值在补记时取补记时刻即可；`duration_ms` 填 0 表示并不声称测量过原始初始化耗时。若以后基线的字节发生变化，应重新计算哈希，不能沿用这里的值：

   ```sql
   CREATE TABLE IF NOT EXISTS schema_migrations (
     filename TEXT PRIMARY KEY,
     sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
     executed_at INTEGER NOT NULL,
     duration_ms INTEGER NOT NULL CHECK (duration_ms >= 0),
     size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0)
   );

   INSERT INTO schema_migrations
     (filename, sha256, executed_at, duration_ms, size_bytes)
   VALUES
     ('001init.sql',
      '545efc4f321ce344e235602d4b86cb4f0c3deb38d3f089eda7724dbc08b2ffa3',
      CAST(strftime('%s', 'now') AS INTEGER) * 1000,
      0,
      28623);
   ```

4. 重新启动应用。若结构或记录仍不符合，应用会继续阻止启动并指出原因。不要通过删除业务表、删除记录或执行 `001init.sql` 来绕过提示，这不会补回用户数据。

人工修改数据库前请自行保留可恢复的备份。应用不会自动为人工修复写入记录。
