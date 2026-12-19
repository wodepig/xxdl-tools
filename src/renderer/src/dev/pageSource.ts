/**
 * 开发工具：解析当前路由最末级页面组件对应的 SFC 源文件。
 *
 * 只在开发模式使用。@vitejs/plugin-vue 在开发模式会给 SFC 组件选项注入
 * `__file`，这里沿路由记录取到默认导出组件并读取该字段。
 */

export interface PageSourceRouteRecord {
  components?: Record<string, unknown> | null
}

/** 懒加载的页面组件只导入一次，之后复用同一个 Promise。 */
const lazyLoaders = new WeakMap<object, Promise<unknown>>()

function readInjectedFile(component: unknown): string | null {
  if (typeof component !== 'function' && (typeof component !== 'object' || component === null)) {
    return null
  }
  const file = (component as { __file?: unknown }).__file
  return typeof file === 'string' && file.trim() ? file : null
}

function loadLazyComponent(loader: object): Promise<unknown> {
  const cached = lazyLoaders.get(loader)
  if (cached) return cached
  const loaded = Promise.resolve().then(() => (loader as () => unknown)())
  lazyLoaders.set(loader, loaded)
  return loaded
}

async function findComponentFile(component: unknown, depth = 0): Promise<string | null> {
  if (component == null || depth > 4) return null

  const direct = readInjectedFile(component)
  if (direct) return direct

  if (typeof component === 'function') {
    return findComponentFile(await loadLazyComponent(component), depth + 1)
  }

  if (typeof component === 'object') {
    const record = component as Record<string, unknown>
    if ('default' in record) {
      return findComponentFile(record.default, depth + 1)
    }
    // defineAsyncComponent 包装过的组件：向它要真正的加载函数
    if (typeof record.__asyncLoader === 'function') {
      return findComponentFile(await record.__asyncLoader(), depth + 1)
    }
  }

  return null
}

/** 把开发服务器可能给出的绝对路径/Windows 路径归一成项目内相对路径。 */
export function normalizeSourceFile(file: string): string {
  const normalized = file.replace(/\\/g, '/').split('?')[0].split('#')[0]
  const marker = 'src/renderer/src/'
  const markerIndex = normalized.lastIndexOf(marker)
  return markerIndex >= 0 ? normalized.slice(markerIndex) : normalized
}

/**
 * 取最后一个带默认组件的路由记录（即页面组件，而不是外层 AppLayout）。
 * 页面组件找不到 `__file` 时返回 null，不向父级路由回退，避免误复制布局文件。
 */
export async function resolveCurrentPageSource(
  matched: readonly PageSourceRouteRecord[]
): Promise<string | null> {
  for (let index = matched.length - 1; index >= 0; index--) {
    const component = matched[index].components?.default
    if (component == null) continue
    const file = await findComponentFile(component)
    return file ? normalizeSourceFile(file) : null
  }
  return null
}
