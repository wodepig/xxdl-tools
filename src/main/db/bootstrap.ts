import { openConnection, closeConnection, dbFilePath } from './connection'
import { ensureSchema } from './schema'
import { migrate } from './migrations'
import { mlog } from '../utils/logger'

/**
 * DB 启动编排：连接 → 幂等建表 + seed → 版本迁移。
 * 单独成文件，让 connection.ts 保持纯连接层，避免与 schema/migrations 循环依赖。
 */

export function initDatabase(): void {
  openConnection()
  ensureSchema()
  migrate()
  mlog('db', `工作台数据库就绪 · ${dbFilePath()}`)
}

export function closeDatabase(): void {
  closeConnection()
}

/**
 * 切换数据目录：paths.ts 的 chooseDataRoot() 已更新 dataRoot 缓存，
 * 所以 close → open 后 dbFilePath() 自然指向新目录，新库从 user_version=0 全量建表。
 */
export function switchDatabase(nextDir: string): void {
  mlog('db', `切换数据目录 → ${nextDir}`)
  closeConnection()
  openConnection()
  ensureSchema()
  migrate()
  mlog('db', `新库就绪 · ${dbFilePath()}`)
}
