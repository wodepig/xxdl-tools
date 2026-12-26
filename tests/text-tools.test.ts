import test from 'node:test'
import assert from 'node:assert/strict'
import {
  analyzeUrl,
  convertUrlEncoding,
  formatQueryEntries,
  parseQueryEntries,
  UrlFormatError
} from '../src/shared/urlFormatter.ts'
import {
  decodeUnicodeEscapes,
  encodeUnicodeEscapes,
  decodeLatin1Hex,
  encodeLatin1Hex,
  encodeBase64Text,
  decodeBase64Text,
  convertTextFormat,
  detectImageMime
} from '../src/shared/textTranscoder.ts'

test('URL 拆解保留重复参数顺序、空值、加号和编码值', () => {
  const raw =
    'https://user:pw@例子.测试:8443/a%20b/c?tag=1&x=a+b&tag=2&empty=&flag&bad=%E4%B8%AD#part%201'
  const parsed = analyzeUrl(raw)
  assert.equal(parsed.protocol, 'https:')
  assert.equal(parsed.username, 'user')
  assert.equal(parsed.password, 'pw')
  assert.equal(parsed.port, '8443')
  assert.equal(parsed.query, 'tag=1&x=a+b&tag=2&empty=&flag&bad=%E4%B8%AD')
  assert.deepEqual(
    parsed.entries.map((entry) => [entry.key, entry.value, entry.hasEquals]),
    [
      ['tag', '1', true],
      ['x', 'a b', true],
      ['tag', '2', true],
      ['empty', '', true],
      ['flag', '', false],
      ['bad', '中', true]
    ]
  )
  assert.match(formatQueryEntries(parsed.entries), /tag = 1\nx = a b\ntag = 2/)
  assert.match(parsed.formatted, /参数\n/)
  assert.equal(parsed.raw, raw)
})

test('URL 查询串独立解析、空值与非法输入', () => {
  assert.deepEqual(
    parseQueryEntries('?a=1&&b=').map((entry) => entry.rawKey),
    ['a', '', 'b']
  )
  assert.throws(() => parseQueryEntries('?a=%zz'), UrlFormatError)
  assert.equal(parseQueryEntries('').length, 0)
  assert.throws(() => analyzeUrl('not a url'), /协议/)
  assert.equal(analyzeUrl('https://example.com?').normalized, 'https://example.com/?')
  assert.equal(convertUrlEncoding('a b/中', 'encode', 'component'), 'a%20b%2F%E4%B8%AD')
  assert.equal(convertUrlEncoding('a%20b', 'decode', 'component'), 'a b')
  assert.throws(() => convertUrlEncoding('%E4%B8', 'decode', 'component'), UrlFormatError)
})

test('字符转码纯函数支持文本/Base64/Unicode/ISO 任意互转', () => {
  const text = '你好 A😀\nend\\u0041'
  const b64 = encodeBase64Text(text)
  const uni = encodeUnicodeEscapes(text)
  const latin = encodeLatin1Hex('café ÿ')
  assert.equal(decodeBase64Text(b64), text)
  assert.equal(decodeUnicodeEscapes(uni), text)
  assert.equal(decodeLatin1Hex(latin), 'café ÿ')
  assert.equal(convertTextFormat(uni, 'unicode', 'base64'), encodeBase64Text(text))
  assert.equal(convertTextFormat(b64, 'base64', 'text'), text)
  assert.equal(convertTextFormat(latin, 'latin1', 'text'), 'café ÿ')
  assert.equal(convertTextFormat('A', 'text', 'latin1'), '41')
  assert.throws(() => encodeLatin1Hex('你好'), /ISO-8859-1/)
  assert.throws(() => decodeBase64Text('aGVsbG8!'), /Base64/)
  assert.throws(() => decodeBase64Text('/w=='), /UTF-8/)
  assert.throws(() => decodeUnicodeEscapes('\\uD83D'), /代理/)
  assert.equal(convertTextFormat('00FF', 'latin1', 'text')[1], 'ÿ')
})

test('图片 Base64 通过魔数识别光栅格式并拒绝未知内容', () => {
  assert.equal(
    detectImageMime(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    'image/png'
  )
  assert.equal(detectImageMime(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg')
  assert.equal(detectImageMime(Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61])), 'image/gif')
  assert.equal(
    detectImageMime(Uint8Array.from([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50])),
    'image/webp'
  )
  assert.equal(detectImageMime(Uint8Array.from([0x42, 0x4d, 1, 2])), 'image/bmp')
  assert.equal(detectImageMime(Uint8Array.from([1, 2, 3])), null)
})
