<script setup lang="ts">
/**
 * 菜单项管理：维护一份本地 draft，编辑 / 排序 / 显隐 / 增删都在 draft 上，
 * 点「保存」一次性走 SET_MENUS 整批替换（主进程 diff 删除未提交的自定义项）。
 */
import { computed, onMounted, ref } from 'vue'
import { useWorkbenchStore } from '../../../stores/workbenchStore'
import { useToast } from '../../../composables/useToast'
import {
  WORKBENCH_MENU_GROUP_ORDER,
  WORKBENCH_MENU_GROUP_LABELS
} from '../../../../../shared/types/workbench-menu'
import type { WorkbenchMenuItem } from '../../../../../shared/types/workbench-menu'
import SortableList from './SortableList.vue'
import MenuItemEditor from './MenuItemEditor.vue'
import ConfirmDialog from './ConfirmDialog.vue'
import ActionBar from '../../common/ActionBar.vue'

const workbench = useWorkbenchStore()
const { notify } = useToast()

const draft = ref<WorkbenchMenuItem[]>([])
const saving = ref(false)
const resetting = ref(false)

const editorOpen = ref(false)
const editorIsNew = ref(false)
const editingIndex = ref(-1)
const editingItem = ref<WorkbenchMenuItem | null>(null)

const deleteTarget = ref(-1)
const resetOpen = ref(false)

const builtinCount = computed(() => draft.value.filter((m) => m.builtin).length)
const customCount = computed(() => draft.value.filter((m) => !m.builtin).length)

/** 两边都按 id 排序后比较，避免 DB 返回顺序（SQL group_name 字母序）与展示顺序不同导致误判 dirty */
function signature(list: WorkbenchMenuItem[]): string {
  return JSON.stringify(list.slice().sort((a, b) => a.id.localeCompare(b.id)))
}
const dirty = computed(() => signature(draft.value) !== signature(workbench.menuItems.value))

function sortDraft(list: WorkbenchMenuItem[]): WorkbenchMenuItem[] {
  return list.slice().sort(
    (a, b) =>
      WORKBENCH_MENU_GROUP_ORDER[a.group] - WORKBENCH_MENU_GROUP_ORDER[b.group] ||
      a.sortOrder - b.sortOrder ||
      a.id.localeCompare(b.id)
  )
}

function syncFromStore(): void {
  draft.value = sortDraft(workbench.menuItems.value.map((m) => ({ ...m })))
}

function menuKey(item: WorkbenchMenuItem, index: number): string {
  return item.id || `__new_${index}`
}

onMounted(async () => {
  await workbench.ensureMenusLoaded()
  syncFromStore()
})

function onReorder(next: WorkbenchMenuItem[]): void {
  // 顺序即 sortOrder：按新数组顺序重算，保存后由主进程落库
  draft.value = next.map((m, i) => ({ ...m, sortOrder: i * 10 }))
}

function addNew(): void {
  const maxOrder = draft.value.reduce((mx, m) => Math.max(mx, m.sortOrder), 0)
  editingItem.value = {
    id: '',
    label: '新菜单项',
    icon: 'i-heroicons-squares-2x2',
    routeName: null,
    group: 'main',
    sortOrder: maxOrder + 10,
    visible: true,
    disabled: false,
    badge: null,
    accentColor: null,
    builtin: false,
    customized: false
  }
  editingIndex.value = -1
  editorIsNew.value = true
  editorOpen.value = true
}

function openEdit(index: number): void {
  editingItem.value = { ...draft.value[index] }
  editingIndex.value = index
  editorIsNew.value = false
  editorOpen.value = true
}

function onEditorSubmit(item: WorkbenchMenuItem): void {
  if (editorIsNew.value) {
    draft.value = [...draft.value, item]
  } else if (editingIndex.value >= 0) {
    draft.value = draft.value.map((m, i) => (i === editingIndex.value ? item : m))
  }
  // 编辑里可能改了 group，重新按分组归位
  draft.value = sortDraft(draft.value)
  editorOpen.value = false
}

function toggleVisible(index: number, e: Event): void {
  const checked = (e.target as HTMLInputElement).checked
  draft.value = draft.value.map((m, i) => (i === index ? { ...m, visible: checked } : m))
}

function confirmDelete(): void {
  const i = deleteTarget.value
  if (i < 0 || draft.value[i]?.builtin) return
  draft.value = draft.value.filter((_, idx) => idx !== i)
  deleteTarget.value = -1
  notify('已从列表移除，点击「保存修改」后生效')
}

async function save(): Promise<void> {
  if (!dirty.value) {
    notify('没有需要保存的修改')
    return
  }
  saving.value = true
  const payload = draft.value.map((m, i) => ({ ...m, sortOrder: i * 10 }))
  const ok = await workbench.setMenuItems(payload)
  saving.value = false
  if (ok) {
    syncFromStore()
    notify('菜单项已保存')
  } else {
    notify('保存失败：请检查名称 / 图标 / 跳转页面等字段', 'error')
  }
}

async function confirmReset(): Promise<void> {
  resetting.value = true
  const ok = await workbench.resetMenus()
  resetting.value = false
  resetOpen.value = false
  if (ok) {
    syncFromStore()
    notify('已恢复默认菜单（自定义项已删除）')
  } else {
    notify('恢复默认失败', 'error')
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <ActionBar :hint="`共 ${draft.length} 项（内置 ${builtinCount} / 自定义 ${customCount}）· 上下箭头调整顺序，改动需点保存`">
      <template #extra>
        <span
          v-if="dirty"
          class="rounded-full px-2.5 py-1 text-[11px] font-medium"
          style="background-color: rgba(239, 68, 68, 0.14); color: #ef4444"
        >
          有未保存修改
        </span>
      </template>
      <UButton icon="i-heroicons-plus" variant="outline" @click="addNew">新增</UButton>
      <UButton icon="i-heroicons-arrow-uturn-left" color="neutral" variant="outline" @click="resetOpen = true">
        恢复默认
      </UButton>
      <UButton icon="i-heroicons-check" color="primary" :loading="saving" :disabled="saving || !dirty" @click="save">
        保存修改
      </UButton>
    </ActionBar>

    <SortableList :items="draft" :get-key="menuKey" @reorder="onReorder">
      <template #row="{ item, index }">
        <div class="flex items-center gap-3">
          <div
            class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
            :style="{ backgroundColor: 'var(--bg-card-hover)', color: item.accentColor || 'var(--text-primary)' }"
          >
            <UIcon :name="item.icon" size="18" />
          </div>

          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="truncate text-[13px] font-medium" :style="{ color: 'var(--text-primary)' }">
                {{ item.label }}
              </span>
              <span
                class="rounded px-1.5 py-0.5 text-[10px]"
                :style="
                  item.builtin
                    ? { backgroundColor: 'var(--bg-card-hover)', color: 'var(--text-muted)' }
                    : { backgroundColor: 'rgba(99, 102, 241, 0.16)', color: '#818cf8' }
                "
              >
                {{ item.builtin ? '内置' : '自定义' }}
              </span>
              <span
                v-if="!item.visible"
                class="rounded px-1.5 py-0.5 text-[10px]"
                style="background-color: rgba(239, 68, 68, 0.14); color: #ef4444"
              >
                隐藏
              </span>
              <span
                v-if="item.disabled"
                class="rounded px-1.5 py-0.5 text-[10px]"
                style="background-color: rgba(245, 158, 11, 0.14); color: #f59e0b"
              >
                置灰
              </span>
              <span v-if="item.badge" class="text-[10px]" :style="{ color: 'var(--text-muted)' }">
                {{ item.badge }}
              </span>
            </div>
            <p class="mt-0.5 truncate text-[11px]" :style="{ color: 'var(--text-muted)' }">
              {{ WORKBENCH_MENU_GROUP_LABELS[item.group] }} ·
              {{ item.routeName || '不跳转' }} · {{ item.id || '新项（保存后生成 ID）' }}
            </p>
          </div>

          <label
            class="flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px]"
            :style="{ color: 'var(--text-secondary)' }"
            :title="item.visible ? '点击隐藏' : '点击显示'"
          >
            <input
              type="checkbox"
              class="h-4 w-4 cursor-pointer accent-indigo-500"
              :checked="item.visible"
              @change="toggleVisible(index, $event)"
            />
            显示
          </label>

          <button
            class="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-card-hover)]"
            :style="{ color: 'var(--text-muted)' }"
            title="编辑"
            aria-label="编辑"
            @click="openEdit(index)"
          >
            <UIcon name="i-heroicons-pencil-square" size="16" />
          </button>
          <button
            class="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-card-hover)] disabled:cursor-not-allowed disabled:opacity-30"
            :style="{ color: item.builtin ? 'var(--text-muted)' : '#ef4444' }"
            :disabled="item.builtin"
            :title="item.builtin ? '内置项不可删除' : '删除'"
            aria-label="删除"
            @click="deleteTarget = index"
          >
            <UIcon name="i-heroicons-trash" size="16" />
          </button>
        </div>
      </template>
    </SortableList>

    <MenuItemEditor
      :open="editorOpen"
      :item="editingItem"
      :is-new="editorIsNew"
      @close="editorOpen = false"
      @submit="onEditorSubmit"
    />

    <ConfirmDialog
      :open="deleteTarget >= 0"
      title="移除这个菜单项？"
      :message="`「${draft[deleteTarget]?.label ?? ''}」是自定义项。移除后还需点击「保存修改」才会写入数据库；内置项不受影响。`"
      confirm-text="移除"
      danger
      @close="deleteTarget = -1"
      @confirm="confirmDelete"
    />

    <ConfirmDialog
      :open="resetOpen"
      title="恢复默认菜单？"
      message="所有自定义菜单项会被删除，7 个内置项的名称、图标、分组、顺序与显隐恢复初始值。此操作立即生效，不可撤销。"
      confirm-text="恢复默认"
      danger
      :loading="resetting"
      @close="resetOpen = false"
      @confirm="confirmReset"
    />
  </div>
</template>
