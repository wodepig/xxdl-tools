export const JWT_KEY_IPC = {
  GENERATE: 'jwt-key:generate',
  SIGN: 'jwt-key:sign',
  VERIFY: 'jwt-key:verify'
} as const

export const JWT_HMAC_ALGORITHMS = ['HS256', 'HS384', 'HS512'] as const
export const JWT_RSA_ALGORITHMS = ['RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512'] as const
export const JWT_EC_ALGORITHMS = ['ES256', 'ES384', 'ES512'] as const
export const JWT_ALGORITHMS = [
  ...JWT_HMAC_ALGORITHMS,
  ...JWT_RSA_ALGORITHMS,
  ...JWT_EC_ALGORITHMS
] as const

export type JwtAlgorithm = (typeof JWT_ALGORITHMS)[number]
export type JwtKeyKind = 'hmac' | 'rsa' | 'ec'
export type JwtRsaModulus = 2048 | 3072 | 4096

export interface JwtGenerateRequest {
  algorithm: JwtAlgorithm
  modulusBits?: JwtRsaModulus
}

export type JwtGenerateResult =
  | { ok: true; kind: 'hmac'; algorithm: JwtAlgorithm; secret: string }
  | {
      ok: true
      kind: 'rsa' | 'ec'
      algorithm: JwtAlgorithm
      privateKey: string
      publicKey: string
    }
  | { ok: false; error: string }

export interface JwtSignRequest {
  algorithm: JwtAlgorithm
  key: string
  payload: string
}

export type JwtSignResult = { ok: true; token: string } | { ok: false; error: string }

export interface JwtVerifyRequest {
  token: string
  key: string
}

export interface JwtDecodedHeader {
  alg: string
  typ?: string
  [key: string]: unknown
}

export type JwtVerifyResult =
  | {
      ok: true
      valid: true
      algorithm: JwtAlgorithm
      header: JwtDecodedHeader
      payload: unknown
    }
  | {
      ok: true
      valid: false
      error: string
      algorithm?: string
      header?: JwtDecodedHeader
      payload?: unknown
    }
  | { ok: false; error: string }
