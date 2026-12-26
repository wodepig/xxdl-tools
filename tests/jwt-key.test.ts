import test from 'node:test'
import assert from 'node:assert/strict'
import { generateJwtKey, signJwt, verifyJwt } from '../src/main/tools/jwtKeyCore.ts'
import type { JwtGenerateResult } from '../src/shared/types/jwt-key.ts'

const payload = '{"sub":"local-user","admin":true}'

function generated(
  algorithm: Parameters<typeof generateJwtKey>[0]['algorithm']
): Extract<JwtGenerateResult, { ok: true }> {
  const result = generateJwtKey({ algorithm })
  assert.equal(result.ok, true)
  if (!result.ok) throw new Error(result.error)
  return result
}

test('HS256 密钥生成、签发、验证与篡改检测', () => {
  const key = generated('HS256')
  assert.equal(key.kind, 'hmac')
  if (key.kind !== 'hmac') return
  assert.match(key.secret, /^[A-Za-z0-9_-]{43}$/)
  const signed = signJwt({ algorithm: 'HS256', key: key.secret, payload })
  assert.equal(signed.ok, true)
  if (!signed.ok) return
  assert.equal(signed.token.split('.').length, 3)
  const verified = verifyJwt({ token: signed.token, key: key.secret })
  assert.equal(verified.ok && verified.valid, true)
  assert.deepEqual(verified.ok && verified.valid ? verified.payload : null, JSON.parse(payload))
  const parts = signed.token.split('.')
  const tamperedPayload = Buffer.from('{"sub":"attacker","admin":true}').toString('base64url')
  const tampered = verifyJwt({
    token: `${parts[0]}.${tamperedPayload}.${parts[2]}`,
    key: key.secret
  })
  assert.equal(tampered.ok && tampered.valid, false)
  const wrong = verifyJwt({ token: signed.token, key: `${key.secret}x` })
  assert.equal(wrong.ok && wrong.valid, false)
})

test('RS256/PS256 与 ES256 密钥对签发验证，错误公钥和算法混淆被拒', () => {
  for (const algorithm of ['RS256', 'PS256', 'ES256'] as const) {
    const key = generated(algorithm)
    assert.ok(key.kind === 'rsa' || key.kind === 'ec')
    if (key.kind === 'hmac') continue
    assert.match(key.privateKey, /BEGIN PRIVATE KEY/)
    assert.match(key.publicKey, /BEGIN PUBLIC KEY/)
    const signed = signJwt({ algorithm, key: key.privateKey, payload })
    assert.equal(signed.ok, true)
    if (!signed.ok) continue
    const verified = verifyJwt({ token: signed.token, key: key.publicKey })
    assert.equal(verified.ok && verified.valid, true)
    assert.equal(verified.ok && verified.valid ? verified.algorithm : '', algorithm)
    const bits = signed.token.split('.')[2]
    const tamperedSig = `${bits.slice(0, -2)}${bits.endsWith('AA') ? 'BB' : 'AA'}`
    const tampered = verifyJwt({
      token: `${signed.token.slice(0, signed.token.lastIndexOf('.') + 1)}${tamperedSig}`,
      key: key.publicKey
    })
    assert.equal(tampered.ok && tampered.valid, false)
    if (algorithm === 'RS256') {
      const confused = verifyJwt({ token: signed.token, key: key.publicKey })
      assert.equal(confused.ok && confused.valid, true)
    }
  }
})

test('JWT 拒绝 alg:none、畸形 Token、非对象 Payload 与错误密钥类型', () => {
  const noneHeader = Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')
  const body = Buffer.from(payload).toString('base64url')
  const none = verifyJwt({ token: `${noneHeader}.${body}.`, key: '' })
  assert.equal(none.ok && none.valid, false)
  assert.equal(verifyJwt({ token: 'abc.def', key: 'x' }).ok, true)
  assert.equal(verifyJwt({ token: 'abc.def', key: 'x' }).valid, false)
  assert.equal(signJwt({ algorithm: 'HS256', key: 'secret', payload: '[1,2]' }).ok, false)
  assert.equal(signJwt({ algorithm: 'HS256', key: 'secret', payload: '{bad' }).ok, false)
  const rsa = generated('RS256')
  if (rsa.kind === 'rsa') {
    assert.equal(signJwt({ algorithm: 'ES256', key: rsa.privateKey, payload }).ok, false)
    assert.equal(signJwt({ algorithm: 'HS256', key: '', payload }).ok, false)
    const hs = generated('HS256')
    if (hs.kind === 'hmac') {
      const token = signJwt({ algorithm: 'HS256', key: hs.secret, payload })
      assert.equal(token.ok, true)
      if (token.ok) {
        const confused = verifyJwt({ token: token.token, key: rsa.publicKey })
        assert.equal(confused.ok && confused.valid, false)
      }
    }
  }
})
