import { ref } from 'vue'
import { ipcClient } from '../ipc/client'
import type {
  TodoItem,
  TodoDraft,
  TodoPatch,
  TodoView,
  TodoStatus,
  TodoMutationResult,
  TodoOperationResult
} from '../../../shared/types/todo'

/**
 * 待办单例 store（手写单例，项目无 Pinia）。
 * 写操作成功后统一 refresh()，避免页面维护局部副本；看板首页通过 dataVersion 感知刷新。
 */
function useTodoStoreInternal() {
  const items = ref<TodoItem[]>([])
  const view = ref<TodoView>('active')
  const status = ref<TodoStatus | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)
  const dataVersion = ref(0)

  async function refresh(): Promise<void> {
    loading.value = true
    error.value = null
    try {
      items.value = await ipcClient.todo.list({
        view: view.value,
        ...(status.value ? { status: status.value } : {})
      })
      dataVersion.value += 1
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
    } finally {
      loading.value = false
    }
  }

  async function setView(next: TodoView): Promise<void> {
    if (view.value === next) return
    view.value = next
    await refresh()
  }

  async function setStatus(next: TodoStatus | null): Promise<void> {
    if (status.value === next) return
    status.value = next
    await refresh()
  }

  async function create(draft: TodoDraft): Promise<TodoMutationResult<TodoItem>> {
    const res = await ipcClient.todo.create(draft)
    if (res.ok) await refresh()
    else error.value = res.error ?? '新建待办失败'
    return res
  }

  async function update(id: string, patch: TodoPatch): Promise<TodoMutationResult<TodoItem>> {
    const res = await ipcClient.todo.update(id, patch)
    if (res.ok) await refresh()
    else error.value = res.error ?? '更新待办失败'
    return res
  }

  async function toggle(id: string, done: boolean): Promise<TodoMutationResult<TodoItem>> {
    const res = await ipcClient.todo.toggle(id, done)
    if (res.ok) await refresh()
    else error.value = res.error ?? '切换待办状态失败'
    return res
  }

  async function remove(id: string): Promise<TodoOperationResult> {
    const res = await ipcClient.todo.remove(id)
    if (res.ok) await refresh()
    else error.value = res.error ?? '删除待办失败'
    return res
  }

  async function restore(id: string): Promise<TodoOperationResult> {
    const res = await ipcClient.todo.restore(id)
    if (res.ok) await refresh()
    else error.value = res.error ?? '恢复待办失败'
    return res
  }

  async function purge(id: string): Promise<TodoOperationResult> {
    const res = await ipcClient.todo.purge(id)
    if (res.ok) await refresh()
    else error.value = res.error ?? '彻底删除失败'
    return res
  }

  return {
    items,
    view,
    status,
    loading,
    error,
    dataVersion,
    refresh,
    setView,
    setStatus,
    create,
    update,
    toggle,
    remove,
    restore,
    purge
  }
}

let instance: ReturnType<typeof useTodoStoreInternal> | null = null

export function useTodoStore(): ReturnType<typeof useTodoStoreInternal> {
  if (!instance) instance = useTodoStoreInternal()
  return instance
}
