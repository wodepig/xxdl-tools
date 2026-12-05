<script setup lang="ts">
/**
 * 工具分类维护：新增 / 改名 / 图标 / 排序 / 显隐走 draft + SET_CATEGORIES 整批替换；
 * 删除单独走 DELETE_CATEGORY（要级联清理 tool_state.category_override），因此立即生效。
 */
import { computed, onMounted, ref } from 'vue'
import { useWorkbenchStore } from '../../../stores/workbenchStore'
import { useSettingsStore } from '../../../stores/settingsStore'
import { useToast } from '../../../composables/useToast'
import type { WorkbenchCategory } from '../../../../../shared/types/workbench-menu'
import SortableList from './SortableList.vue'
import ToolCategoryEditor from './ToolCategoryEditor.vue'
import ConfirmDialog from './ConfirmDialog.vue'
import ActionBar from '../../common/ActionBar.vue'

const workbench = useWorkbenchStore()
const settingsStore = useSettingsStore()
const { notify } = useToast()

const draft = ref<WorkbenchCategory[]>([])
const saving = ref(false)
const deleting = ref(false)
const resetting = ref(false)
const switching = ref(false)

const editorOpen = ref(false)
const editorIsNew = ref(false)
const editingIndex = ref(-1)
const editingItem = ref<WorkbenchCategory | null>(null)

const deleteTarget = ref(-1)
const resetOpen = ref(false)

const builtinCount = computed(() => draft.value.filter((c) => c.builtin).length)
const customCount = computed(() => draft.value.filter((c) => !c.builtin).length)

function signature(list: WorkbenchCategory[]): string {
  return JSON.stringify(list.slice().sort((a, b) => a.code.localeCompare(b.code)))
}
const dirty = computed(() => signature(draft.value) !== signature(workbench.categories.value))

function sortDraft(list: WorkbenchCategory[]): WorkbenchCategory[] {
  return list.slice().sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code))
}

function syncFromStore(): void {
  draft.value = sortDraft(workbench.categories.value.map((c) => ({ ...c })))
}

function categoryKey(item: WorkbenchCategory, index: number): string {
  return item.code || `__new_${index}`
}

onMounted(async () => {
  await workbench.ensureMenusLoaded()
  syncFromStore()
})

function onReorder(next: WorkbenchCategory[]): void {
  draft.value = next.map((c, i) => ({ ...c, sortOrder: i * 10 }))
}

function addNew(): void {
  const maxOrder = draft.value.reduce((mx, c) => Math.max(mx, c.sortOrder), 0)
  editingItem.value = {
    code: '',
    label: '新分类',
    icon: 'i-heroicons-squares-2x2',
    sortOrder: maxOrder + 10,
    showInMenu: true,
    builtin: false,
    customized: false,
    toolCount: 0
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

function onEditorSubmit(item: WorkbenchCategory): void {
  if (editorIsNew.value) {
    draft.value = [...draft.value, item]
  } else if (editingIndex.value >= 0) {
    draft.value = draft.value.map((c, i) => (i === editingIndex.value ? item : c))
  }
  draft.value = sortDraft(draft.value)
  editorOpen.value = false
}

function toggleShowInMenu(index: number, e: Event): void {
  const checked = (e.target as HTMLInputElement).checked
  draft.value = draft.value.map((c, i) => (i === index ? { ...c, showInMenu: checked } : c))
}

/** 总开关立即落 app_settings；先确保设置已从数据库读完，避免被加载覆盖 */
async function toggleCategoryBlock(e: Event): Promise<void> {
  if (switching.value) return
  const checked = (e.target as HTMLInputElement).checked
  switching.value = true
  try {
    await settingsStore.loadSettings()
    await settingsStore.setShowToolCategories(checked)
    notify(checked ? '菜单栏已显示工具分类' : '菜单栏已隐藏工具分类')
  } catch {
    notify('总开关保存失败', 'error')
  } finally {
    switching.value = false
  }
}

async function save(): Promise<void> {
  if (!dirty.value) {
    notify('没有需要保存的修改')
    return
  }
  saving.value = true
  const payload = draft.value.map((c, i) => ({ ...c, sortOrder: i * 10 }))
  const ok = await workbench.setCategories(payload)
  saving.value = false
  if (ok) {
    syncFromStore()
    notify('工具分类已保存')
  } else {
    notify('保存失败：请检查名称 / 图标等字段', 'error')
  }
}

const deleteTargetItem = computed(() => draft.value[deleteTarget.value] ?? null)

async function confirmDelete(): Promise<void> {
  const target = deleteTargetItem.value
  if (!target) return
  // 新建未落库的项没有 code，直接从 draft 移除即可
  if (!target.code) {
    draft.value = draft.value.filter((_, idx) => idx !== deleteTarget.value)
    deleteTarget.value = -1
    notify('已从列表移除，点击「保存修改」后生效')
    return
  }
  deleting.value = true
  const ok = await workbench.deleteCategory(target.code)
  deleting.value = false
  deleteTarget.value = -1
  if (ok) {
    syncFromStore()
    notify('分类已删除，相关工具已恢复默认分类')
  } else {
    notify('删除失败：内置分类不可删除', 'error')
  }
}

async function confirmReset(): Promise<void> {
  resetting.value = true
  const ok = await workbench.resetCategories()
  resetting.value = false
  resetOpen.value = false
  if (ok) {
    syncFromStore()
    notify('已恢复默认分类（自定义分类已删除）')
  } else {
    notify('恢复默认失败', 'error')
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <!-- 菜单栏工具分类总开关：关闭后左侧 / 顶部 / 悬浮菜单栏都不再显示分类区块 -->
    <div
      class="rounded-xl border p-4"
      :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
    >
      <div class="flex items-center justify-between gap-4">
        <div class="min-w-0">
          <p class="text-[13px] font-medium" :style="{ color: 'var(--text-primary)' }">
            左侧菜单 · 工具分类总体开关
          </p>
          <p class="mt-1 text-[11px] leading-relaxed" :style="{ color: 'var(--text-muted)' }">
            关闭后菜单栏不再显示「工具分类」区块（含「全部工具」）；下面的单个分类「菜单栏」开关仍然保留，
            重新打开总开关时按各自的开关恢复显示。此开关立即生效并入库。
          </p>
        </div>
        <label
          class="flex shrink-0 cursor-pointer items-center gap-2 text-[12px]"
          :style="{ color: 'var(--text-secondary)' }"
        >
          <input
            type="checkbox"
            class="h-4 w-4 cursor-pointer accent-indigo-500 disabled:cursor-wait"
            :checked="settingsStore.showToolCategories.value"
            :disabled="switching"
            @change="toggleCategoryBlock"
          />
          显示
        </label>
      </div>
    </div>

    <ActionBar :hint="`共 ${draft.length} 个分类（内置 ${builtinCount} / 自定义 ${customCount}）· 删除会立即生效并刷新列表`">
      <template #extra>
        <span
          v-if="dirty"
          class="rounded-full px-2.5 py-1 text-[11px] font-medium"
          style="background-color: rgba(239, 68, 68, 0.14); color: #ef4444"
        >
          有未保存修改
        </span>
      </template>
      <UButton icon="i-heroicons-plus" variant="outline" @click="addNew">新增分类</UButton>
      <UButton icon="i-heroicons-arrow-uturn-left" color="neutral" variant="outline" @click="resetOpen = true">
        恢复默认
      </UButton>
      <UButton icon="i-heroicons-check" color="primary" :loading="saving" :disabled="saving || !dirty" @click="save">
        保存修改
      </UButton>
    </ActionBar>

    <SortableList :items="draft" :get-key="categoryKey" @reorder="onReorder">
      <template #row="{ item, index }">
        <div class="flex items-center gap-3">
          <div
            class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
            :style="{ backgroundColor: 'var(--bg-card-hover)', color: 'var(--text-primary)' }"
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
                v-if="!item.showInMenu"
                class="rounded px-1.5 py-0.5 text-[10px]"
                style="background-color: rgba(239, 68, 68, 0.14); color: #ef4444"
              >
                不在菜单栏
              </span>
              <span class="text-[10px]" :style="{ color: 'var(--text-muted)' }">
                {{ item.toolCount ?? 0 }} 个工具
              </span>
            </div>
            <p class="mt-0.5 truncate text-[11px]" :style="{ color: 'var(--text-muted)' }">
              {{ item.code || '新分类（保存后生成标识）' }}
            </p>
          </div>

          <label
            class="flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px]"
            :style="{ color: 'var(--text-secondary)' }"
            title="是否在菜单栏显示该分类"
          >
            <input
              type="checkbox"
              class="h-4 w-4 cursor-pointer accent-indigo-500"
              :checked="item.showInMenu"
              @change="toggleShowInMenu(index, $event)"
            />
            菜单栏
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
            :title="item.builtin ? '内置分类不可删除' : '删除'"
            aria-label="删除"
            @click="deleteTarget = index"
          >
            <UIcon name="i-heroicons-trash" size="16" />
          </button>
        </div>
      </template>
    </SortableList>

    <ToolCategoryEditor
      :open="editorOpen"
      :item="editingItem"
      :is-new="editorIsNew"
      @close="editorOpen = false"
      @submit="onEditorSubmit"
    />

    <ConfirmDialog
      :open="deleteTarget >= 0"
      title="删除这个工具分类？"
      :message="
        deleteTargetItem?.code
          ? `「${deleteTargetItem?.label ?? ''}」当前归属 ${deleteTargetItem?.toolCount ?? 0} 个工具。删除后这些工具会恢复默认分类，分类立即从数据库移除；其它尚未保存的修改会丢失。`
          : `「${deleteTargetItem?.label ?? ''}」尚未保存，移除后点击「保存修改」即可生效。`
      "
      confirm-text="删除"
      danger
      :loading="deleting"
      @close="deleteTarget = -1"
      @confirm="confirmDelete"
    />

    <ConfirmDialog
      :open="resetOpen"
      title="恢复默认分类？"
      message="所有自定义分类会被删除，归属它们的工具恢复默认分类；6 个内置分类的名称、图标、顺序与菜单栏显隐恢复初始值。此操作立即生效，不可撤销。"
      confirm-text="恢复默认"
      danger
      :loading="resetting"
      @close="resetOpen = false"
      @confirm="confirmReset"
    />
  </div>
</template>
