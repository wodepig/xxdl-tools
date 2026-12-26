import {
  defineComponent,
  h,
  onActivated,
  onDeactivated,
  provide,
  ref,
  type Component,
  type PropType
} from 'vue'
import { routeLocationKey, type RouteLocationNormalizedLoaded } from 'vue-router'
import { PAGE_ACTIVE_KEY } from './usePageLifecycle'

const wrappers = new WeakMap<object, Component>()

/**
 * 为真实路由组件生成稳定的缓存外壳（WeakMap 保证类型不随路由激活次数变化）。
 * 外壳直接作为 KeepAlive 的缓存目标，冻结路由快照并广播激活状态。
 */
export function pageMemoryWrapper(rawType: Component): Component {
  const key = rawType as object
  const cached = wrappers.get(key)
  if (cached) return cached
  const wrapper = defineComponent({
    name: 'PageMemoryContent',
    props: {
      routeSnapshot: {
        type: Object as PropType<RouteLocationNormalizedLoaded>,
        required: true
      },
      liveRoute: { type: Boolean, default: false },
      pageProps: { type: Object as PropType<Record<string, unknown>>, default: () => ({}) }
    },
    setup(props) {
      const frozenRoute = Object.freeze({ ...props.routeSnapshot })
      const active = ref(true)
      provide(PAGE_ACTIVE_KEY, active)
      // useRoute() 读取普通响应式路由对象（不是 ref）。普通页面注入冻结快照；
      // 工具工作区 / 工具管理通过空目标 Proxy 始终读取最新的 live route。
      // 不能代理冻结的 route 对象：get 返回不同的 params/query 会触发 JS Proxy 不变量异常。
      const routeView = props.liveRoute
        ? new Proxy({} as RouteLocationNormalizedLoaded, {
            get: (_target, key) => Reflect.get(props.routeSnapshot, key),
            has: (_target, key) => Reflect.has(props.routeSnapshot, key),
            ownKeys: () => Reflect.ownKeys(props.routeSnapshot),
            getOwnPropertyDescriptor: (_target, key) => {
              const descriptor = Reflect.getOwnPropertyDescriptor(props.routeSnapshot, key)
              return descriptor ? { ...descriptor, configurable: true } : undefined
            }
          })
        : frozenRoute
      provide(routeLocationKey, routeView as RouteLocationNormalizedLoaded)
      onActivated(() => {
        active.value = true
      })
      onDeactivated(() => {
        active.value = false
      })
      return () => h(rawType, props.pageProps)
    }
  })
  wrappers.set(key, wrapper)
  return wrapper
}

export function pageComponentProps(vnode: {
  props?: Record<string, unknown> | null
}): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(vnode.props ?? {}).filter(([key]) => key !== 'ref' && !key.startsWith('onVnode'))
  )
}
