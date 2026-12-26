import {
  createHmac,
  createPrivateKey,
  createPublicKey,
  createSign,
  createVerify,
  generateKeyPairSync,
  randomBytes,
  timingSafeEqual,
  type KeyObject
} from 'node:crypto'
import {
  JWT_ALGORITHMS,
  type JwtAlgorithm,
  type JwtDecodedHeader,
  type JwtGenerateRequest,
  type JwtGenerateResult,
  type JwtSignRequest,
  type JwtSignResult,
  type JwtVerifyRequest,
  type JwtVerifyResult
} from '../../shared/types/jwt-key.ts'

const DIGESTS: Record<string, 'sha256' | 'sha384' | 'sha512'> = {
  '256': 'sha256',
  '384': 'sha384',
  '512': 'sha512'
}
const EC_CURVES: Record<string, string> = {
  ES256: 'prime256v1',
  ES384: 'secp384r1',
  ES512: 'secp521r1'
}
const EC_LENGTH: Record<string, number> = { ES256: 64, ES384: 96, ES512: 132 }

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function isAlgorithm(value: unknown): value is JwtAlgorithm {
  return typeof value === 'string' && (JWT_ALGORITHMS as readonly string[]).includes(value)
}
function digestOf(algorithm: JwtAlgorithm): 'sha256' | 'sha384' | 'sha512' {
  return DIGESTS[algorithm.slice(-3)]
}

export function generateJwtKey(request: JwtGenerateRequest): JwtGenerateResult {
  const algorithm = request.algorithm
  if (!isAlgorithm(algorithm)) return { ok: false, error: '不支持的 JWT 算法' }
  try {
    if (algorithm.startsWith('HS')) {
      const size = algorithm === 'HS512' ? 64 : algorithm === 'HS384' ? 48 : 32
      return { ok: true, kind: 'hmac', algorithm, secret: randomBytes(size).toString('base64url') }
    }
    if (algorithm.startsWith('RS') || algorithm.startsWith('PS')) {
      const modulusLength = [2048, 3072, 4096].includes(request.modulusBits ?? 2048)
        ? (request.modulusBits ?? 2048)
        : 2048
      const pair = generateKeyPairSync('rsa', {
        modulusLength,
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
      })
      return {
        ok: true,
        kind: 'rsa',
        algorithm,
        privateKey: pair.privateKey,
        publicKey: pair.publicKey
      }
    }
    const pair = generateKeyPairSync('ec', {
      namedCurve: EC_CURVES[algorithm],
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
    })
    return {
      ok: true,
      kind: 'ec',
      algorithm,
      privateKey: pair.privateKey,
      publicKey: pair.publicKey
    }
  } catch (error) {
    return { ok: false, error: `生成密钥失败：${errorText(error)}` }
  }
}

function requirePrivateKey(algorithm: JwtAlgorithm, key: string): KeyObject {
  if (!key.trim()) throw new Error('请粘贴签名密钥')
  const privateKey = createPrivateKey(key)
  if (
    (algorithm.startsWith('RS') || algorithm.startsWith('PS')) &&
    privateKey.asymmetricKeyType !== 'rsa'
  ) {
    throw new Error(`${algorithm} 需要 RSA 私钥`)
  }
  if (algorithm.startsWith('ES')) {
    if (privateKey.asymmetricKeyType !== 'ec') throw new Error(`${algorithm} 需要 EC 私钥`)
    const curve = privateKey.asymmetricKeyDetails?.namedCurve
    if (curve && curve !== EC_CURVES[algorithm]) throw new Error(`${algorithm} 的密钥曲线不匹配`)
  }
  return privateKey
}

function signBytes(algorithm: JwtAlgorithm, data: Buffer, key: string): Buffer {
  if (algorithm.startsWith('HS')) {
    if (!key) throw new Error('请粘贴 HMAC 共享密钥，密钥不能为空')
    return createHmac(digestOf(algorithm), Buffer.from(key, 'utf8')).update(data).digest()
  }
  const privateKey = requirePrivateKey(algorithm, key)
  const digest = digestOf(algorithm)
  const signer = createSign(digest)
  signer.update(data)
  signer.end()
  if (algorithm.startsWith('PS')) {
    return signer.sign({
      key: privateKey,
      padding: 6, // RSA_PKCS1_PSS_PADDING
      saltLength: digest === 'sha256' ? 32 : digest === 'sha384' ? 48 : 64
    })
  }
  if (algorithm.startsWith('ES')) {
    return signer.sign({ key: privateKey, dsaEncoding: 'ieee-p1363' })
  }
  return signer.sign(privateKey)
}

function verifyBytes(
  algorithm: JwtAlgorithm,
  data: Buffer,
  signature: Buffer,
  key: string
): boolean {
  if (algorithm.startsWith('HS')) {
    if (!key) return false
    const expected = createHmac(digestOf(algorithm), Buffer.from(key, 'utf8')).update(data).digest()
    return expected.length === signature.length && timingSafeEqual(expected, signature)
  }
  if (!key.trim()) return false
  const publicKey = createPublicKey(key)
  if (
    (algorithm.startsWith('RS') || algorithm.startsWith('PS')) &&
    publicKey.asymmetricKeyType !== 'rsa'
  ) {
    throw new Error(`${algorithm} 需要 RSA 公钥`)
  }
  if (algorithm.startsWith('ES')) {
    if (publicKey.asymmetricKeyType !== 'ec') throw new Error(`${algorithm} 需要 EC 公钥`)
    const curve = publicKey.asymmetricKeyDetails?.namedCurve
    if (curve && curve !== EC_CURVES[algorithm]) throw new Error(`${algorithm} 的密钥曲线不匹配`)
    if (signature.length !== EC_LENGTH[algorithm]) return false
  }
  const verifier = createVerify(digestOf(algorithm))
  verifier.update(data)
  verifier.end()
  if (algorithm.startsWith('PS')) {
    const digest = digestOf(algorithm)
    return verifier.verify(
      {
        key: publicKey,
        padding: 6,
        saltLength: digest === 'sha256' ? 32 : digest === 'sha384' ? 48 : 64
      },
      signature
    )
  }
  if (algorithm.startsWith('ES')) {
    return verifier.verify({ key: publicKey, dsaEncoding: 'ieee-p1363' }, signature)
  }
  return verifier.verify(publicKey, signature)
}

function decodeSegment(segment: string): Buffer | null {
  if (!segment || !/^[A-Za-z0-9_-]+$/.test(segment)) return null
  try {
    return Buffer.from(segment, 'base64url')
  } catch {
    return null
  }
}

export function signJwt(request: JwtSignRequest): JwtSignResult {
  if (!isAlgorithm(request.algorithm)) return { ok: false, error: '不支持的 JWT 算法' }
  let payload: unknown
  try {
    payload = JSON.parse(request.payload)
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { ok: false, error: 'Payload 必须是 JSON 对象' }
    }
  } catch {
    return { ok: false, error: 'Payload 不是有效的 JSON' }
  }
  try {
    const header = { alg: request.algorithm, typ: 'JWT' }
    const protectedPart = Buffer.from(JSON.stringify(header), 'utf8').toString('base64url')
    const payloadPart = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
    const signingInput = Buffer.from(`${protectedPart}.${payloadPart}`, 'ascii')
    const signature = signBytes(request.algorithm, signingInput, request.key).toString('base64url')
    return { ok: true, token: `${protectedPart}.${payloadPart}.${signature}` }
  } catch (error) {
    return { ok: false, error: `签发失败：${errorText(error)}` }
  }
}

export function verifyJwt(request: JwtVerifyRequest): JwtVerifyResult {
  const token = request.token.trim()
  const parts = token.split('.')
  if (parts.length !== 3) {
    return { ok: true, valid: false, error: 'JWT 必须是 header.payload.signature 三段格式' }
  }
  const headerBytes = decodeSegment(parts[0])
  const payloadBytes = decodeSegment(parts[1])
  const signature = decodeSegment(parts[2])
  if (!headerBytes || !payloadBytes || !signature) {
    return { ok: true, valid: false, error: 'JWT 包含空的或非 Base64URL 的片段' }
  }
  let header: JwtDecodedHeader
  let payload: unknown
  try {
    const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(headerBytes))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error()
    header = parsed as JwtDecodedHeader
  } catch {
    return { ok: true, valid: false, error: 'JWT Header 不是有效的 JSON 对象' }
  }
  try {
    payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payloadBytes))
  } catch {
    return { ok: true, valid: false, error: 'JWT Payload 不是有效的 JSON', header }
  }
  if (typeof header.alg !== 'string') {
    return { ok: true, valid: false, error: 'JWT Header 缺少 alg', header, payload }
  }
  if (!isAlgorithm(header.alg)) {
    return {
      ok: true,
      valid: false,
      error: `不支持或已拒绝的算法：${header.alg}`,
      algorithm: header.alg,
      header,
      payload
    }
  }
  const algorithm = header.alg
  try {
    const valid = verifyBytes(
      algorithm,
      Buffer.from(`${parts[0]}.${parts[1]}`, 'ascii'),
      signature,
      request.key
    )
    return valid
      ? { ok: true, valid: true, algorithm, header, payload }
      : {
          ok: true,
          valid: false,
          error: '签名验证失败：JWT 或密钥不匹配',
          algorithm,
          header,
          payload
        }
  } catch (error) {
    const reason = errorText(error)
    if (/DECODER|PEM|key/i.test(reason)) {
      return {
        ok: true,
        valid: false,
        error: '密钥格式无效或与算法不匹配',
        algorithm,
        header,
        payload
      }
    }
    return {
      ok: true,
      valid: false,
      error: `验证失败：${reason}`,
      algorithm,
      header,
      payload
    }
  }
}
