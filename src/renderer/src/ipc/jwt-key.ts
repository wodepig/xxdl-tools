import { JWT_KEY_IPC } from '../../../shared/types/jwt-key'
import type {
  JwtGenerateRequest,
  JwtGenerateResult,
  JwtSignRequest,
  JwtSignResult,
  JwtVerifyRequest,
  JwtVerifyResult
} from '../../../shared/types/jwt-key'

function invokeJwt<T>(channel: string, payload: unknown): Promise<T> {
  return window.electron.ipcRenderer.invoke(channel, payload) as Promise<T>
}

export const jwtKeyApi = {
  generate: (request: JwtGenerateRequest): Promise<JwtGenerateResult> =>
    invokeJwt(JWT_KEY_IPC.GENERATE, request),
  sign: (request: JwtSignRequest): Promise<JwtSignResult> => invokeJwt(JWT_KEY_IPC.SIGN, request),
  verify: (request: JwtVerifyRequest): Promise<JwtVerifyResult> =>
    invokeJwt(JWT_KEY_IPC.VERIFY, request)
}
