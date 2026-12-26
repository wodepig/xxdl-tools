import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const catalogSource = readFileSync(resolve(root, 'src/renderer/src/utils/iconCatalog.ts'), 'utf8')
const subset = JSON.parse(
  readFileSync(resolve(root, 'src/renderer/src/utils/iconSubset.json'), 'utf8')
) as {
  collections: Record<string, { icons: Record<string, unknown> }>
}
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
  dependencies: Record<string, string>
  devDependencies: Record<string, string>
}

const catalogNames = [
  ...new Set(
    [...catalogSource.matchAll(/'(i-(?:heroicons|lucide|tabler)-[a-z0-9-]+)'/g)].map((m) => m[1])
  )
]

test('项目图标只提供固定数量的精选目录，不把完整大库当选项', () => {
  assert.equal(catalogNames.length, 110)
  assert.equal(catalogNames.filter((name) => name.startsWith('i-lucide-')).length, 76)
  assert.equal(catalogNames.filter((name) => name.startsWith('i-tabler-')).length, 30)
  assert.ok(catalogNames.length < 150)
})

test('运行时只打包精选 Lucide/Tabler 子集，完整集合仅作为开发期生成来源', () => {
  assert.deepEqual(Object.keys(subset.collections).sort(), ['lucide', 'tabler'])
  for (const prefix of ['lucide', 'tabler']) {
    const runtimeNames = Object.keys(subset.collections[prefix].icons).map(
      (key) => `i-${prefix}-${key}`
    )
    const expected = catalogNames.filter((name) => name.startsWith(`i-${prefix}-`))
    assert.deepEqual(runtimeNames.sort(), expected.sort())
  }
  assert.equal(Object.keys(subset.collections.lucide.icons).length, 76)
  assert.equal(Object.keys(subset.collections.tabler.icons).length, 30)
  assert.equal(pkg.dependencies['@iconify-json/lucide'], undefined)
  assert.equal(pkg.dependencies['@iconify-json/tabler'], undefined)
  assert.ok(pkg.devDependencies['@iconify-json/lucide'])
  assert.ok(pkg.devDependencies['@iconify-json/tabler'])
})
