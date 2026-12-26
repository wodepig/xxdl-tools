import test from 'node:test'
import assert from 'node:assert/strict'
import {
  assetRefToken,
  collectPromptAssetRefIds,
  findMentionQuery,
  freezePromptText,
  isMentionQueryText,
  parsePromptContent,
  resolvePromptSelection,
  resolvePromptText,
  type PromptAssetLookup,
  type PromptAssetRef
} from '../src/shared/promptAssetRefs.ts'

const assets: PromptAssetRef[] = [
  {
    id: 'ast-role',
    label: '角色规则',
    content: '  你是资深工程师。\n保持 Markdown 与首尾空白。  ',
    isArchived: false,
    isDeleted: false
  },
  {
    id: 'ast-format',
    label: '输出格式',
    content: '先给结论，再给步骤。',
    isArchived: true,
    isDeleted: false
  },
  {
    id: 'ast-empty',
    label: '空正文资料',
    content: '',
    isArchived: false,
    isDeleted: false
  }
]
const lookup: PromptAssetLookup = new Map(assets.map((asset) => [asset.id, asset]))

test('引用只保存稳定 ID，解析保留资料正文的空白/Markdown且空正文有兜底', () => {
  const token = assetRefToken('ast-role')
  assert.equal(token, '{{asset:ast-role}}')
  assert.throws(() => assetRefToken('bad id}}'))
  assert.equal(resolvePromptText(token, lookup), assets[0].content)
  assert.equal(resolvePromptText('{{asset:ast-format}}', lookup), assets[1].content)
  assert.equal(resolvePromptText('{{asset:ast-empty}}', lookup), '空正文资料')
  assert.equal(resolvePromptText('{{asset:ast-missing}}', lookup), '{{asset:ast-missing}}')
  assert.deepEqual(collectPromptAssetRefIds(`a ${token} b ${token} c {{asset:ast-format}}`), [
    'ast-role',
    'ast-format'
  ])
})

test('一行多个引用分别展开，解析仅一层，不把资料内容再次当成引用', () => {
  const nestedLiteral = '资料原文里写着 {{asset:ast-role}}，这里应保持字面文字。'
  const nestedLookup: PromptAssetLookup = new Map([
    ['ast-role', assets[0]],
    [
      'ast-outer',
      {
        id: 'ast-outer',
        label: '外层资料',
        content: nestedLiteral,
        isArchived: false,
        isDeleted: false
      }
    ]
  ])
  const text = '前 {{asset:ast-role}} / {{asset:ast-outer}} 后'
  assert.equal(
    resolvePromptText(text, nestedLookup),
    `前 ${assets[0].content} / ${nestedLiteral} 后`
  )
  // 只有顶层直接引用的角色资料展开；外层资料正文中的同名格式只是字面文字。
  assert.equal((resolvePromptText(text, nestedLookup).match(/资深工程师/g) ?? []).length, 1)
  assert.deepEqual(collectPromptAssetRefIds('{{asset:ast-outer}}'), ['ast-outer'])
})

test('冻结普通文字可往返还原，引用格式不再可点击，普通反斜杠与 Markdown 不变', () => {
  const literal =
    '普通文字 {{asset:ast-role}} 与已有转义 \\{{asset:ast-format}}，还有双斜杠 \\\\{{asset:ast-role}}。'
  const frozen = freezePromptText(literal)
  const segments = parsePromptContent(frozen)
  assert.equal(
    segments.some((segment) => segment.kind === 'assetRef'),
    false
  )
  assert.deepEqual(collectPromptAssetRefIds(frozen), [])
  assert.equal(resolvePromptText(frozen, lookup), literal)

  const ordinary = 'C:\\temp\\file.md **粗体** {{不是引用}}'
  assert.equal(freezePromptText(ordinary), ordinary)
  assert.equal(resolvePromptText(ordinary, lookup), ordinary)
})

test('选区部分命中引用时按完整引用展开，字面引用去掉转义，缺失引用保留原文', () => {
  const text = '甲乙 {{asset:ast-role}} 丙丁 {{asset:ast-format}} 戊 {{asset:ast-missing}}'
  const roleStart = text.indexOf('{{asset:ast-role}}')
  assert.equal(
    resolvePromptSelection(text, roleStart + 3, roleStart + 6, lookup),
    assets[0].content
  )
  const from = text.indexOf('乙')
  const formatInside = text.indexOf('{{asset:ast-format}}') + 4
  assert.equal(
    resolvePromptSelection(text, from, formatInside, lookup),
    `乙 ${assets[0].content} 丙丁 ${assets[1].content}`
  )
  assert.equal(
    resolvePromptSelection(text, text.indexOf('戊'), text.length, lookup),
    '戊 {{asset:ast-missing}}'
  )
  assert.equal(resolvePromptSelection(text, roleStart, roleStart, lookup), '')

  const literal = freezePromptText('字面 {{asset:ast-role}} 文本')
  const literalStart = literal.indexOf('{{asset:ast-role}}')
  assert.equal(
    resolvePromptSelection(literal, literalStart + 2, literalStart + 5, lookup),
    '{{asset:ast-role}}'
  )
})

test('@ 查询只包含无空白的资料搜索词，任何空白立即终止', () => {
  assert.deepEqual(findMentionQuery('@'), { from: 0, query: '' })
  assert.deepEqual(findMentionQuery('前文 @角色'), { from: 3, query: '角色' })
  assert.deepEqual(findMentionQuery('@role-rules_1'), { from: 0, query: 'role-rules_1' })
  assert.equal(findMentionQuery('@角色 后续'), null)
  assert.equal(findMentionQuery('@角色　后续'), null)
  assert.equal(findMentionQuery('@角色\t'), null)
  assert.equal(findMentionQuery('@角色\n后续'), null)
  assert.equal(findMentionQuery('a@b'), null)
  assert.equal(findMentionQuery('@a@b'), null)
  assert.deepEqual(findMentionQuery('@a\n@b'), { from: 3, query: 'b' })
  assert.equal(isMentionQueryText('@角色'), true)
  assert.equal(isMentionQueryText('@角色 后续'), false)
  assert.equal(isMentionQueryText('@角色　'), false)
})
