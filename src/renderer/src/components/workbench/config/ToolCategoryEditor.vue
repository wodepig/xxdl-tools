<script setup lang="ts">
/** 工具分类编辑弹层：新增 / 编辑共用。分类 code 由主进程生成，不接受自定义输入。 */
import { ref, watch } from 'vue'
import type { WorkbenchCategory } from '../../../../../shared/types/workbench-menu'

const ICON_CHOICES = [
  'i-heroicons-code-bracket',
  'i-heroicons-photo',
  'i-heroicons-document-text',
  'i-heroicons-shield-check',
  'i-heroicons-arrows-right-left',
  'i-heroicons-sparkles',
  'i-heroicons-squares-2x2',
  'i-heroicons-folder',
  'i-heroicons-wrench-screwdriver',
  'i-heroicons-circle-stack',
  'i-heroicons-chart-bar',
  'i-heroicons-cube',
  'i-heroicons-paint-brush',
  'i-heroicons-video-camera',
  'i-heroicons-cloud-arrow-up',
  'i-heroicons-tag',
  'i-heroicons-bookmark',
  'i-heroicons-bolt'
]

const props = withDefaults(
  defineProps<{ open: boolean; item: WorkbenchCategory | null; isNew?: boolean }>(),
  { isNew: false }
)
const emit = defineEmits<{ close: []; submit: [item: WorkbenchCategory] }>()

const form = ref({ label: '', icon: 'i-heroicons-squares-2x2', showInMenu: true })
const errorMsg = ref('')

watch(
  () => [props.open, props.item?.code, props.isNew] as const,
  () => {
    if (!props.open || !props.item) return
    errorMsg.value = ''
    form.value = {
      label: props.item.label,
      icon: props.item.icon,
      showInMenu: props.item.showInMenu
    }
  },
  { immediate: true }
)

function submit(): void {
  if (!props.item) return
  const label = form.value.label.trim()
  const icon = form.value.icon.trim()
  if (!label || label.length > 40) {
    errorMsg.value = '名称不能为空，且不超过 40 个字符'
    return
  }
  if (!/^i-heroicons-[a-z0-9-]+$/.test(icon)) {
    errorMsg.value = '图标必须是 i-heroicons- 开头的合法名称'
    return
  }
  errorMsg.value = ''
  emit('submit', {
    ...props.item,
    label,
    icon,
    showInMenu: form.value.showInMenu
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
      class="w-[500px] max-w-full rounded-2xl border p-6 shadow-2xl"
      :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
    >
      <div class="mb-5 flex items-start justify-between gap-3">
        <div>
          <h2 class="text-[16px] font-semibold" :style="{ color: 'var(--text-primary)' }">
            {{ isNew ? '新增工具分类' : '编辑工具分类' }}
          </h2>
          <p class="mt-1 text-[12px]" :style="{ color: 'var(--text-muted)' }">
            {{ item?.builtin ? '内置分类 · 可改名 / 图标 / 显隐，不可删除' : '自定义分类 · 可自由修改或删除' }}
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
        <label class="flex flex-col gap-1.5">
          <span class="text-[12px] font-medium" :style="{ color: 'var(--text-secondary)' }">分类名称</span>
          <input
            v-model="form.label"
            maxlength="40"
            placeholder="如：效率工具"
            class="h-9 rounded-lg border px-3 text-[13px] outline-none"
            :style="{ backgroundColor: 'var(--bg-base)', borderColor: 'var(--border)', color: 'var(--text-primary)' }"
          />
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="text-[12px] font-medium" :style="{ color: 'var(--text-secondary)' }">
            图标（i-heroicons-*）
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

        <div class="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5" :style="{ borderColor: 'var(--border)' }">
          <div>
            <p class="text-[12px] font-medium" :style="{ color: 'var(--text-primary)' }">展示到菜单栏</p>
            <p class="mt-0.5 text-[11px]" :style="{ color: 'var(--text-muted)' }">
              对左侧 / 顶部 / 悬浮玻璃三种菜单栏一致生效；关闭后仅影响菜单展示，工具仍可在工具管理页按此分类筛选
            </p>
          </div>
          <input v-model="form.showInMenu" type="checkbox" class="h-4 w-4 shrink-0 cursor-pointer accent-indigo-500" />
        </div>

        <p class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
          {{ isNew ? '分类标识由系统自动生成，保存后可在列表中看到。' : '分类标识：' + (item?.code || '') + '（不可修改）' }}
          <template v-if="!isNew && item?.toolCount"> · 当前归属 {{ item.toolCount }} 个工具</template>
        </p>

        <p v-if="errorMsg" class="text-[12px]" style="color: #ef4444">{{ errorMsg }}</p>
      </div>

      <div class="mt-6 flex justify-end gap-2">
        <UButton color="neutral" variant="outline" @click="emit('close')">取消</UButton>
        <UButton color="primary" @click="submit">{{ isNew ? '添加' : '保存' }}</UButton>
      </div>
    </div>
  </div>
</template>
