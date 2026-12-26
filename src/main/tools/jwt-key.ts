import { ipcMain } from 'electron'
import { JWT_KEY_IPC } from '../../shared/types/jwt-key'
import { generateJwtKey, signJwt, verifyJwt } from './jwtKeyCore'

const TEXT_LIMIT = 1_000_000

function isObj(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
function validText(value: unknown, limit = TEXT_LIMIT): value is string {
  return typeof value === 'string' && value.length <= limit
}

/** JWT 密钥工具只暴露内存中的密钥学操作，不落盘、不记录密钥、Payload 或 Token。 */
export function registerJwtKeyHandlers(): void {
  ipcMain.handle(JWT_KEY_IPC.GENERATE, (_event, raw: unknown) => {
    if (!isObj(raw) || typeof raw.algorithm !== 'string') return { ok: false, error: '参数不合法' }
    const modulus = raw.modulusBits
    if (modulus !== undefined && modulus !== 2048 && modulus !== 3072 && modulus !== 4096) {
      return { ok: false, error: 'RSA 密钥长度不合法' }
    }
    return generateJwtKey({
      algorithm: raw.algorithm as Parameters<typeof generateJwtKey>[0]['algorithm'],
      modulusBits: modulus
    })
  })
  ipcMain.handle(JWT_KEY_IPC.SIGN, (_event, raw: unknown) => {
    if (
      !isObj(raw) ||
      typeof raw.algorithm !== 'string' ||
      !validText(raw.key, 200_000) ||
      !validText(raw.payload, 500_000)
    ) {
      return { ok: false, error: '签发参数不合法' }
    }
    return signJwt({
      algorithm: raw.algorithm as Parameters<typeof signJwt>[0]['algorithm'],
      key: raw.key,
      payload: raw.payload
    })
  })
  ipcMain.handle(JWT_KEY_IPC.VERIFY, (_event, raw: unknown) => {
    if (!isObj(raw) || !validText(raw.token, 500_000) || !validText(raw.key, 200_000)) {
      return { ok: false, error: '验证参数不合法' }
    }
    return verifyJwt({ token: raw.token, key: raw.key })
  })
}
