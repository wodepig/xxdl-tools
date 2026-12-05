import { TODO_IPC } from '../../../shared/types/todo'
import type {
  TodoItem,
  TodoDraft,
  TodoPatch,
  TodoListParams,
  TodoMutationResult,
  TodoOperationResult
} from '../../../shared/types/todo'
import type { InvokeIpc } from './workbench'

/** 待办 IPC 分组（全部经 invokeIpc 的 toPlain 解包） */
export function createTodoApi(invokeIpc: InvokeIpc) {
  return {
    list: (params: TodoListParams = {}): Promise<TodoItem[]> =>
      invokeIpc(TODO_IPC.LIST, params),
    create: (draft: TodoDraft): Promise<TodoMutationResult<TodoItem>> =>
      invokeIpc(TODO_IPC.CREATE, { draft }),
    update: (id: string, patch: TodoPatch): Promise<TodoMutationResult<TodoItem>> =>
      invokeIpc(TODO_IPC.UPDATE, { id, patch }),
    toggle: (id: string, done: boolean): Promise<TodoMutationResult<TodoItem>> =>
      invokeIpc(TODO_IPC.TOGGLE, { id, done }),
    remove: (id: string): Promise<TodoOperationResult> =>
      invokeIpc(TODO_IPC.DELETE, { id }),
    restore: (id: string): Promise<TodoOperationResult> =>
      invokeIpc(TODO_IPC.RESTORE, { id }),
    purge: (id: string): Promise<TodoOperationResult> =>
      invokeIpc(TODO_IPC.PURGE, { id })
  }
}
