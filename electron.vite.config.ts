import { resolve } from 'path'
import { homedir } from 'os'
import { defineConfig } from 'electron-vite'
import vue from '@vitejs/plugin-vue'
import ui from '@nuxt/ui/vite'

// Vite 默认把依赖预构建缓存放 node_modules/.vite，Windows 上该目录常因
// ACL 继承（整目录从别处拷贝 / 管理员装过依赖）或安全软件拦截而写入失败，
// 表现为：Failed to write to output file: ...\deps_temp_xxx\*.js.map: Access is denied
// 放到当前用户可写目录，与 node_modules 的权限彻底解耦。
const viteCacheDir = resolve(
  process.env.LOCALAPPDATA || resolve(homedir(), '.cache'),
  'xxdl-tools-vite-cache'
)

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    cacheDir: viteCacheDir,
    optimizeDeps: {
      esbuildOptions: {
        // esbuild 预构建默认会生成 *.js.map；部分 Windows 安全软件 / DLP 加密客户端
        // 会拦截 .map 写入并返回 ERROR_ACCESS_DENIED。关掉它即可绕过。
        sourcemap: false
      }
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
