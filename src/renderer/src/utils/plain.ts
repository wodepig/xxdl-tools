import { toRaw } from 'vue'

/**
 * 把 Vue 响应式对象还原成纯对象。
 *
 * Electron 的 IPC（invoke / send）用结构化克隆传参，**遇到 Vue 的 reactive Proxy
 * 会直接抛 "An object could not be cloned"**。页面里到处都是 `xxx.value`，
 * 所以所有 IPC 入参都统一在 ipc/client.ts 里过这一层。
 *
 * 设计取舍：
 * - 用 Vue 的 toRaw 解包，而不是 JSON 深拷贝 —— 保留 undefined / Date / 大字符串的原始语义，开销也小得多
 * - 只递归普通对象和数组；Date / Map / Set / ArrayBuffer / TypedArray / Blob 本身可被克隆，原样返回
 * - WeakMap 兜底循环引用，避免栈溢出
 */
export function toPlain<T>(value: T, seen: WeakMap<object, unknown> = new WeakMap()): T {
  if (value === null || typeof value !== 'object') return value

  // 解包 Vue proxy（toRaw 对非 proxy 原样返回）
  let raw: unknown
  try {
    raw = toRaw(value as object)
  } catch {
    raw = value
  }
  if (raw === null || typeof raw !== 'object') return raw as T

  // 结构化克隆原生支持的类型，无需展开
  if (
    raw instanceof Date ||
    raw instanceof Map ||
    raw instanceof Set ||
    raw instanceof ArrayBuffer ||
    ArrayBuffer.isView(raw) ||
    (typeof Blob !== 'undefined' && raw instanceof Blob)
  ) {
    return raw as T
  }

  const obj = raw as object
  const cached = seen.get(obj)
  if (cached !== undefined) return cached as T

  if (Array.isArray(obj)) {
    const arr: unknown[] = []
    seen.set(obj, arr)
    for (const item of obj) arr.push(toPlain(item, seen))
    return arr as unknown as T
  }

  const out: Record<string, unknown> = {}
  seen.set(obj, out)
  for (const key of Object.keys(obj)) {
    out[key] = toPlain((obj as Record<string, unknown>)[key], seen)
  }
  return out as T
}
