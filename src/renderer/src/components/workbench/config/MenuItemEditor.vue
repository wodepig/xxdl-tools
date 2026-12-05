<script setup lang="ts">
/** 菜单项编辑弹层：新增 / 编辑共用。sortOrder 不在此暴露，由列表上下移动决定。 */
import { ref, watch } from 'vue'
import type {
  WorkbenchMenuItem,
  WorkbenchMenuGroup,
  WorkbenchMenuRouteName
} from '../../../../../shared/types/workbench-menu'

const ICON_CHOICES = [
  'i-heroicons-squares-2x2',
  'i-heroicons-wrench-screwdriver',
  'i-heroicons-check-circle',
  'i-heroicons-clipboard-document-list',
  'i-heroicons-folder',
  'i-heroicons-cog-6-tooth',
  'i-heroicons-adjustments-horizontal',
  'i-heroicons-home',
  'i-heroicons-rectangle-stack',
  'i-heroicons-star',
  'i-heroicons-bookmark',
  'i-heroicons-chart-bar',
  'i-heroicons-bell',
  'i-heroicons-user',
  'i-heroicons-calendar',
  'i-heroicons-document',
  'i-heroicons-sparkles',
  'i-heroicons-bolt',
  'i-heroicons-link',
  'i-heroicons-archive-box',
  'i-heroicons-queue-list',
  'i-heroicons-bars-3-bottom-left',
  'i-heroicons-tag'
]

const ROUTE_CHOICES: { label: string; value: string }[] = [
  { label: '不跳转（占位）', value: '' },
  { label: '工作台 · dashboard', value: 'dashboard' },
  { label: '工具管理 · tool-manage', value: 'tool-manage' },
  { label: '应用设置 · settings', value: 'settings' },
  { label: '菜单项管理 · settings-menu-items', value: 'settings-menu-items' },
  { label: '工具分类维护 · settings-categories', value: 'settings-categories' },
  { label: '菜单栏显示 · settings-layout', value: 'settings-layout' }
]

const GROUP_CHOICES: { label: string; value: WorkbenchMenuGroup }[] = [
  { label: '工作台', value: 'main' },
  { label: '后续功能', value: 'future' },
  { label: '系统', value: 'system' }
]

const props = withDefaults(
  defineProps<{
    open: boolean
    item: WorkbenchMenuItem | null
    isNew?: boolean
    /** 可作为上级的一级菜单（由管理页计算，排除自身 / 已有子项 / 二级项） */
    parentOptions?: { id: string; label: string }[]
    /** 当前项已有子项：不允许再挂到别人下面，避免出现三级菜单 */
    hasChildren?: boolean
  }>(),
  { isNew: false, parentOptions: () => [], hasChildren: false }
)
const emit = defineEmits<{ close: []; submit: [item: WorkbenchMenuItem] }>()

const form = ref({
  label: '',
  icon: 'i-heroicons-squares-2x2',
  routeName: '',
  parentId: '',
  group: 'main' as WorkbenchMenuGroup,
  badge: '',
  accentColor: '',
  visible: true,
  disabled: false
})
const errorMsg = ref('')

watch(
  () => [props.open, props.item?.id, props.isNew] as const,
  () => {
    if (!props.open || !props.item) return
    errorMsg.value = ''
    const it = props.item
    form.value = {
      label: it.label,
      icon: it.icon,
      routeName: it.routeName ?? '',
      parentId: props.hasChildren ? '' : (it.parentId ?? ''),
      group: it.group,
      badge: it.badge ?? '',
      accentColor: it.accentColor ?? '',
      visible: it.visible,
      disabled: it.disabled
    }
  },
  { immediate: true }
)

function submit(): void {
  if (!props.item) return
  const label = form.value.label.trim()
  const icon = form.value.icon.trim()
  const badge = form.value.badge.trim()
  const accentColor = form.value.accentColor.trim()

  if (!label || label.length > 40) {
    errorMsg.value = '名称不能为空，且不超过 40 个字符'
    return
  }
  if (!/^i-heroicons-[a-z0-9-]+$/.test(icon)) {
    errorMsg.value = '图标必须是 i-heroicons- 开头的合法名称'
    return
  }
  if (badge.length > 16) {
    errorMsg.value = '角标不超过 16 个字符'
    return
  }
  if (accentColor && !/^#[0-9a-fA-F]{6}$/.test(accentColor)) {
    errorMsg.value = '主题色必须是 #RRGGBB 格式，或留空'
    return
  }
  errorMsg.value = ''
  emit('submit', {
    ...props.item,
    label,
    icon,
    routeName: (form.value.routeName || null) as WorkbenchMenuRouteName | null,
    parentId: props.hasChildren || !form.value.parentId ? null : form.value.parentId,
    group: form.value.group,
    badge: badge || null,
    accentColor: accentColor || null,
    visible: form.value.visible,
    disabled: form.value.disabled
  })
}
</script>

<template>
  <div
    v-if="open"
    class="fixed inset-0 z-[65] flex items-center justify-center px-4"
    style="-webkit-app-region: no-drag; background-color: rgba(0, 0, 0, 0.55)"
    @click.self="emit('close')"
  >
    <div
      class="max-h-[88vh] w-[560px] max-w-full overflow-y-auto rounded-2xl border p-6 shadow-2xl"
      :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
    >
      <div class="mb-5 flex items-start justify-between gap-3">
        <div>
          <h2 class="text-[16px] font-semibold" :style="{ color: 'var(--text-primary)' }">
            {{ isNew ? '新增菜单项' : '编辑菜单项' }}
          </h2>
          <p class="mt-1 text-[12px]" :style="{ color: 'var(--text-muted)' }">
            {{ item?.builtin ? '内置项 · 可改名 / 图标 / 分组 / 显隐，不可删除' : '自定义项 · 可自由修改或删除' }}
          </p>
        </div>
        <button
          class="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-card-hover)]"
          :style="{ color: 'var(--text-muted)' }"
          @click="emit('close')"
        >
          <UIcon name="i-heroicons-x-mark" size="16" />
        </button>
      </div>

      <div class="flex flex-col gap-3.5">
        <div class="grid grid-cols-2 gap-3.5">
          <label class="flex flex-col gap-1.5">
            <span class="text-[12px] font-medium" :style="{ color: 'var(--text-secondary)' }">名称</span>
            <input
              v-model="form.label"
              maxlength="40"
              placeholder="如：我的工作台"
              class="h-9 rounded-lg border px-3 text-[13px] outline-none"
              :style="{ backgroundColor: 'var(--bg-base)', borderColor: 'var(--border)', color: 'var(--text-primary)' }"
            />
          </label>
          <label class="flex flex-col gap-1.5">
            <span class="text-[12px] font-medium" :style="{ color: 'var(--text-secondary)' }">分组</span>
            <select
              v-model="form.group"
              class="h-9 rounded-lg border px-2 text-[13px] outline-none"
              :style="{ backgroundColor: 'var(--bg-base)', borderColor: 'var(--border)', color: 'var(--text-primary)' }"
            >
              <option v-for="g in GROUP_CHOICES" :key="g.value" :value="g.value">{{ g.label }}</option>
            </select>
          </label>
        </div>

        <label class="flex flex-col gap-1.5">
          <span class="text-[12px] font-medium" :style="{ color: 'var(--text-secondary)' }">
            图标（i-heroicons-*，可从右侧快捷选择后微调）
          </span>
          <div class="flex items-center gap-2">
            <input
              v-model="form.icon"
              maxlength="60"
              class="h-9 min-w-0 flex-1 rounded-lg border px-3 font-mono text-[12px] outline-none"
              :style="{ backgroundColor: 'var(--bg-base)', borderColor: 'var(--border)', color: 'var(--text-primary)' }"
            />
            <select
              class="h-9 w-40 shrink-0 rounded-lg border px-2 text-[12px] outline-none"
              :style="{ backgroundColor: 'var(--bg-base)', borderColor: 'var(--border)', color: 'var(--text-primary)' }"
              :value="ICON_CHOICES.includes(form.icon) ? form.icon : ''"
              @change="form.icon = ($event.target as HTMLSelectElement).value"
            >
              <option value="" disabled>快捷选择图标</option>
              <option v-for="ic in ICON_CHOICES" :key="ic" :value="ic">
                {{ ic.replace('i-heroicons-', '') }}
              </option>
            </select>
          </div>
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="text-[12px] font-medium" :style="{ color: 'var(--text-secondary)' }">
            上级菜单（留空为一级菜单，当前只支持两级）
          </span>
          <select
            v-model="form.parentId"
            :disabled="hasChildren"
            class="h-9 rounded-lg border px-2 text-[13px] outline-none disabled:cursor-not-allowed disabled:opacity-50"
            :style="{ backgroundColor: 'var(--bg-base)', borderColor: 'var(--border)', color: 'var(--text-primary)' }"
          >
            <option value="">无 · 作为一级菜单</option>
            <option v-for="p in parentOptions" :key="p.id" :value="p.id">{{ p.label }}</option>
          </select>
          <span v-if="hasChildren" class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
            该菜单项已有子菜单，不能挂到其他父级下。
          </span>
        </label>

        <div class="grid grid-cols-2 gap-3.5">
          <label class="flex flex-col gap-1.5">
            <span class="text-[12px] font-medium" :style="{ color: 'var(--text-secondary)' }">跳转页面</span>
            <select
              v-model="form.routeName"
              class="h-9 rounded-lg border px-2 text-[12px] outline-none"
              :style="{ backgroundColor: 'var(--bg-base)', borderColor: 'var(--border)', color: 'var(--text-primary)' }"
            >
              <option v-for="r in ROUTE_CHOICES" :key="r.value" :value="r.value">{{ r.label }}</option>
            </select>
          </label>
          <label class="flex flex-col gap-1.5">
            <span class="text-[12px] font-medium" :style="{ color: 'var(--text-secondary)' }">角标（可空）</span>
            <input
              v-model="form.badge"
              maxlength="16"
              placeholder="如：后续上线"
              class="h-9 rounded-lg border px-3 text-[13px] outline-none"
              :style="{ backgroundColor: 'var(--bg-base)', borderColor: 'var(--border)', color: 'var(--text-primary)' }"
            />
          </label>
        </div>

        <div class="grid grid-cols-2 gap-3.5">
          <label class="flex flex-col gap-1.5">
            <span class="text-[12px] font-medium" :style="{ color: 'var(--text-secondary)' }">主题色（可空）</span>
            <div class="flex items-center gap-2">
              <input
                v-model="form.accentColor"
                type="color"
                class="h-9 w-12 shrink-0 cursor-pointer rounded-lg border bg-transparent p-1"
                :style="{ borderColor: 'var(--border)' }"
              />
              <input
                v-model="form.accentColor"
                maxlength="7"
                placeholder="#6366f1"
                class="h-9 min-w-0 flex-1 rounded-lg border px-2 font-mono text-[12px] outline-none"
                :style="{ backgroundColor: 'var(--bg-base)', borderColor: 'var(--border)', color: 'var(--text-primary)' }"
              />
            </div>
          </label>
          <div class="flex flex-col justify-center gap-2.5">
            <label class="flex cursor-pointer items-center gap-2 text-[12px]" :style="{ color: 'var(--text-secondary)' }">
              <input v-model="form.visible" type="checkbox" class="h-4 w-4 cursor-pointer accent-indigo-500" />
              在菜单栏中显示
            </label>
            <label class="flex cursor-pointer items-center gap-2 text-[12px]" :style="{ color: 'var(--text-secondary)' }">
              <input v-model="form.disabled" type="checkbox" class="h-4 w-4 cursor-pointer accent-indigo-500" />
              置灰不可点击（预留入口）
            </label>
          </div>
        </div>

        <p v-if="errorMsg" class="text-[12px]" style="color: #ef4444">{{ errorMsg }}</p>
      </div>

      <div class="mt-6 flex justify-end gap-2">
        <UButton color="neutral" variant="outline" @click="emit('close')">取消</UButton>
        <UButton color="primary" @click="submit">{{ isNew ? '添加' : '保存' }}</UButton>
      </div>
    </div>
  </div>
</template>
