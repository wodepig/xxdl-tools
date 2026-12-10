import { readFileSync } from 'fs'
import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import vue from '@vitejs/plugin-vue'
import ui from '@nuxt/ui/vite'

const pkg = JSON.parse(readFileSync(resolve('package.json'), 'utf-8')) as { version: string }

export default defineConfig({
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
      vue(),
      ui()
    ]
  }
})
