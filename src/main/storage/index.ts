import {
  getToolConfig,
  setToolConfig,
  deleteToolConfig
} from '../db/repositories/toolConfig'

/**
 * 工具私有配置的薄门面。
 * 三个函数签名一字不改，底层已从 JSON 文件换成 SQLite，
 * 所以 13 处 getToolData / setToolData 调用点全部零改动。
 */
export function getToolData<T = Record<string, unknown>>(toolId: string): T {
  return getToolConfig<T>(toolId)
}

export function setToolData<T = Record<string, unknown>>(toolId: string, data: T): void {
  setToolConfig(toolId, data)
}

export function deleteToolData(toolId: string): void {
  deleteToolConfig(toolId)
}
