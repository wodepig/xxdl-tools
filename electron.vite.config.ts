import { readFileSync } from 'fs'
import { relative, resolve } from 'path'
import { defineConfig } from 'electron-vite'
import vue from '@vitejs/plugin-vue'
import ui from '@nuxt/ui/vite'
import { DEV_ELEMENT_SOURCE_ATTR } from './src/shared/dev-source'

const pkg = JSON.parse(readFileSync(resolve('package.json'), 'utf-8')) as { version: string }

interface TemplateLocLike {
  start: { line: number; column: number }
}

interface TemplateElementLike {
  type?: number
  tagType?: number
  props?: unknown[]
  loc?: TemplateLocLike
}

interface StaticAttributeLike {
  type?: number
  name?: string
}

/**
 * 仅开发模式使用的模板编译转换：给原生 DOM 元素注入形如
 * `data-dev-source="src/renderer/src/xxx.vue:行:列"` 的静态属性。
 * 元素选中后读取这个属性，就能复制它对应的 SFC 源码位置。
 */
function annotateDevElementSource(node: unknown, context: unknown): void {
  const element = node as TemplateElementLike | null
  if (!element || element.type !== 1 || element.tagType !== 0) return
  if (!element.loc || !Array.isArray(element.props)) return
  const hasSourceAttr = element.props.some((prop) => {
    const attribute = prop as StaticAttributeLike | null
    return attribute?.type === 6 && attribute.name === DEV_ELEMENT_SOURCE_ATTR
  })
  if (hasSourceAttr) return

  const rawFilename = (context as { filename?: unknown }).filename
  if (typeof rawFilename !== 'string' || !rawFilename) return
  const relativeFile = relative(process.cwd(), rawFilename.split('?')[0]).replace(/\\/g, '/')
  const location = `${relativeFile}:${element.loc.start.line}:${element.loc.start.column}`
  const loc = element.loc

  element.props.push({
    type: 6,
    name: DEV_ELEMENT_SOURCE_ATTR,
    nameLoc: loc,
    value: { type: 2, content: location, loc },
    loc
  })
}

export default defineConfig(({ command }) => ({
  main: {},
  preload: {},
  renderer: {
    // 版本号唯一真源：package.json；改版本后重新构建即可同步左上角/设置页
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version)
    },
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        // 重定向 Nuxt UI 的 Icon 组件到自定义组件（避免 @nuxt/icon 的 Nuxt runtime 依赖）
        '@nuxt/ui/runtime/components/Icon.vue': resolve(
          'src/renderer/src/components/ui/UIcon.vue'
        ),
        // 重定向 Nuxt UI 的 Button 组件到本地 UButton 组件
        '@nuxt/ui/runtime/components/Button.vue': resolve(
          'src/renderer/src/components/ui/UButton.vue'
        )
      }
    },
    plugins: [
      vue(
        command === 'serve'
          ? { template: { compilerOptions: { nodeTransforms: [annotateDevElementSource] } } }
          : undefined
      ),
      ui()
    ]
  }
}))
