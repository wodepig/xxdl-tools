<script setup lang="ts">
import { ref, watch } from 'vue'
import type { WorkbenchTool, ToolMetaPatch } from '../../../../shared/types/workbench'
import IconPickerField from '../common/IconPickerField.vue'

const props = defineProps<{ open: boolean; tool: WorkbenchTool | null }>()
const emit = defineEmits<{
  close: []
  submit: [patch: ToolMetaPatch]
  restore: []
}>()

const form = ref({
  name: '',
  description: '',
  icon: 'i-heroicons-squares-2x2',
  accentColor: '#6366f1',
  rating: 4.5,
  tagsText: ''
})

watch(
  () => [props.open, props.tool?.toolId] as const,
  () => {
    if (!props.open || !props.tool) return
    form.value = {
      name: props.tool.name,
      description: props.tool.description,
      icon: props.tool.icon || 'i-heroicons-squares-2x2',
      accentColor: props.tool.accentColor || '#6366f1',
      rating: props.tool.rating ?? 4.5,
      tagsText: (props.tool.tags ?? []).join(', ')
    }
  },
  { immediate: true }
)

function submit(): void {
  if (!form.value.name.trim()) return
  const patch: ToolMetaPatch = {
    name: form.value.name.trim(),
    description: form.value.description.trim(),
    icon: form.value.icon,
    accentColor: form.value.accentColor,
    rating: Number(form.value.rating),
    tags: form.value.tagsText
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 8)
  }
  emit('submit', patch)
}
</script>

<template>
  <div
    v-if="open"
    class="fixed inset-0 z-[60] flex items-center justify-center"
    style="background-color: rgba(0, 0, 0, 0.55)"
    @click.self="emit('close')"
  >
    <div
      class="w-[520px] max-w-[92vw] rounded-2xl border p-6 shadow-2xl"
      :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
    >
      <div class="mb-5 flex items-start justify-between gap-3">
        <div>
          <h2 class="text-[16px] font-semibold" :style="{ color: 'var(--text-primary)' }">
            编辑工具展示信息
          </h2>
          <p class="mt-1 text-[12px]" :style="{ color: 'var(--text-muted)' }">
            {{ tool?.toolId }} · 修改会写入工作台数据库，重启后不会被默认配置覆盖
          </p>
        </div>
        <button
          class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-card-hover)]"
          :style="{ color: 'var(--text-muted)' }"
          @click="emit('close')"
        >
          <UIcon name="i-heroicons-x-mark" size="16" />
        </button>
      </div>

      <div class="flex flex-col gap-3.5">
        <label class="flex flex-col gap-1.5">
          <span class="text-[12px] font-medium" :style="{ color: 'var(--text-secondary)' }"
            >名称</span
          >
          <input
            v-model="form.name"
            maxlength="40"
            class="h-9 rounded-lg border px-3 text-[13px] outline-none"
            :style="{
              backgroundColor: 'var(--bg-base)',
              borderColor: 'var(--border)',
              color: 'var(--text-primary)'
            }"
          />
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="text-[12px] font-medium" :style="{ color: 'var(--text-secondary)' }"
            >描述</span
          >
          <textarea
            v-model="form.description"
            maxlength="200"
            rows="3"
            class="resize-none rounded-lg border px-3 py-2 text-[13px] leading-relaxed outline-none"
            :style="{
              backgroundColor: 'var(--bg-base)',
              borderColor: 'var(--border)',
              color: 'var(--text-primary)'
            }"
          />
        </label>

        <div class="grid grid-cols-2 gap-3.5">
          <div class="flex flex-col gap-1.5">
            <span class="text-[12px] font-medium" :style="{ color: 'var(--text-secondary)' }"
              >图标</span
            >
            <IconPickerField
              :model-value="form.icon"
              :color="form.accentColor"
              :fallback-text="form.name"
              heading="选择工具图标"
              empty-text="未选择图标，使用默认图标"
              @update:model-value="form.icon = $event ?? 'i-heroicons-squares-2x2'"
            />
          </div>
          <label class="flex flex-col gap-1.5">
            <span class="text-[12px] font-medium" :style="{ color: 'var(--text-secondary)' }"
              >主题色</span
            >
            <div class="flex items-center gap-2">
              <input
                v-model="form.accentColor"
                type="color"
                class="h-9 w-12 cursor-pointer rounded-lg border bg-transparent p-1"
                :style="{ borderColor: 'var(--border)' }"
              />
              <input
                v-model="form.accentColor"
                maxlength="7"
                class="h-9 min-w-0 flex-1 rounded-lg border px-2 text-[12px] outline-none"
                :style="{
                  backgroundColor: 'var(--bg-base)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-primary)'
                }"
              />
            </div>
          </label>
        </div>

        <div class="grid grid-cols-2 gap-3.5">
          <label class="flex flex-col gap-1.5">
            <span class="text-[12px] font-medium" :style="{ color: 'var(--text-secondary)' }"
              >评分（0–5）</span
            >
            <input
              v-model.number="form.rating"
              type="number"
              min="0"
              max="5"
              step="0.1"
              class="h-9 rounded-lg border px-3 text-[13px] outline-none"
              :style="{
                backgroundColor: 'var(--bg-base)',
                borderColor: 'var(--border)',
                color: 'var(--text-primary)'
              }"
            />
          </label>
          <label class="flex flex-col gap-1.5">
            <span class="text-[12px] font-medium" :style="{ color: 'var(--text-secondary)' }"
              >标签（逗号分隔，最多 8 个）</span
            >
            <input
              v-model="form.tagsText"
              class="h-9 rounded-lg border px-3 text-[13px] outline-none"
              :style="{
                backgroundColor: 'var(--bg-base)',
                borderColor: 'var(--border)',
                color: 'var(--text-primary)'
              }"
            />
          </label>
        </div>
      </div>

      <div class="mt-6 flex items-center justify-between gap-2">
        <button
          class="h-9 cursor-pointer rounded-lg px-3 text-[12px] transition-colors hover:bg-[var(--bg-card-hover)]"
          :style="{ color: 'var(--text-muted)', border: '1px solid var(--border)' }"
          @click="emit('restore')"
        >
          恢复默认
        </button>
        <div class="flex items-center gap-2">
          <UButton color="neutral" variant="outline" @click="emit('close')">取消</UButton>
          <UButton color="primary" @click="submit">保存修改</UButton>
        </div>
      </div>
    </div>
  </div>
</template>
