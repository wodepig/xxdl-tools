import { closeConnection } from './connection'

/**
 * 数据库退出清理。
 *
 * 启动、切换目录和恢复备份的“检查 → 确认 → 备份 → 执行 SQL”统一由
 * databaseGate.ts 编排，不再在这里隐式建表或执行旧版 JS 迁移。
 */

export function closeDatabase(): void {
  closeConnection()
}
