/**
 * 从开发依赖的完整 Iconify 集合中只抽取图标目录里精选的 Lucide / Tabler 图标。
 * 运行：npm run generate:icon-subset
 * Heroicons 保持完整导入，兼容既有菜单、分类与工具上已保存的任意 heroicons 名称。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const require = createRequire(import.meta.url)
const root = resolve(import.meta.dirname, '..')
const catalogSource = readFileSync(resolve(root, 'src/renderer/src/utils/iconCatalog.ts'), 'utf8')
const catalogNames = [...catalogSource.matchAll(/'(i-(?:lucide|tabler)-[a-z0-9-]+)'/g)].map(
  (match) => match[1]
)
const subset = { generated: 'scripts/build-icon-subset.mjs', collections: {} }

for (const prefix of ['lucide', 'tabler']) {
  const source = require(`@iconify-json/${prefix}/icons.json`)
  const icons = {}
  for (const name of catalogNames) {
    const key = name.slice(`i-${prefix}-`.length)
    if (!name.startsWith(`i-${prefix}-`) || icons[key]) continue
    const icon = source.icons[key]
    if (!icon) throw new Error(`目录中的图标不存在：${name}`)
    icons[key] = icon
  }
  subset.collections[prefix] = {
    prefix,
    width: source.width ?? 24,
    height: source.height ?? 24,
    icons
  }
}

writeFileSync(
  resolve(root, 'src/renderer/src/utils/iconSubset.json'),
  `${JSON.stringify(subset, null, 2)}\n`,
  'utf8'
)
console.log(
  Object.entries(subset.collections)
    .map(([prefix, collection]) => `${prefix}: ${Object.keys(collection.icons).length}`)
    .join(', ')
)
