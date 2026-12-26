<script setup lang="ts">
/** 表单里的图标字段：即时显示当前图标/首字与着色预览，可打开图标库选择或清除。 */
import { computed, ref } from 'vue'
import { isIconName } from '../../../../shared/icons'
import { resolveIcon } from '../../utils/icons'
import { initialsOfName, projectIconStyle } from '../../utils/projectVisuals'
import IconPickerDialog from './IconPickerDialog.vue'

const props = withDefaults(
  defineProps<{
    modelValue?: string | null
    color?: string | null
    fallbackText?: string
    heading?: string
    emptyText?: string
  }>(),
  {
    modelValue: null,
    color: null,
    fallbackText: '',
    heading: '选择图标',
    emptyText: '未选择图标，使用名称首字'
  }
)
const emit = defineEmits<{ 'update:modelValue': [value: string | null] }>()
const open = ref(false)
const selected = computed(() => {
  const value = props.modelValue
  return isIconName(value) && resolveIcon(value) ? value : ''
})
const previewIcon = computed(() => resolveIcon(selected.value))
const previewInitials = computed(() => initialsOfName(props.fallbackText))
</script>

<template>
  <div class="ipf">
    <div class="ipf-badge" :style="projectIconStyle(color)" aria-live="polite">
      <UIcon v-if="previewIcon" :name="selected" :size="26" />
      <span v-else>{{ previewInitials }}</span>
    </div>
    <div class="ipf-main">
      <div class="ipf-name" :title="selected || emptyText">{{ selected || emptyText }}</div>
      <div class="ipf-actions">
        <button type="button" class="ipf-btn primary" @click="open = true">
          <UIcon name="i-heroicons-squares-2x2" :size="13" />
          {{ selected ? '更换图标' : '选择图标' }}
        </button>
        <button
          v-if="selected"
          type="button"
          class="ipf-btn"
          @click="emit('update:modelValue', null)"
        >
          使用首字
        </button>
      </div>
    </div>
    <IconPickerDialog
      :open="open"
      :model-value="modelValue"
      :color="color"
      :fallback-text="fallbackText"
      :heading="heading"
      @close="open = false"
      @update:model-value="emit('update:modelValue', $event)"
    />
  </div>
</template>

<style scoped>
.ipf {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 10px;
  padding: 7px;
  border: 1px solid var(--border, var(--ds-line));
  border-radius: 11px;
  background: var(--bg-elevated, var(--ds-bg-soft));
}
.ipf-badge {
  display: grid;
  width: 46px;
  height: 46px;
  flex: none;
  place-items: center;
  border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
  border-radius: 13px;
  font-size: 15px;
  font-weight: 700;
  transition:
    color 0.15s,
    background-color 0.15s;
}
.ipf-main {
  min-width: 0;
  flex: 1;
}
.ipf-name {
  overflow: hidden;
  color: var(--text-secondary, var(--ds-text-2));
  font: 11px var(--ds-mono, monospace);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ipf-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 5px;
}
.ipf-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 27px;
  padding: 0 8px;
  border: 1px solid var(--border, var(--ds-line));
  border-radius: 7px;
  background: var(--bg-card, var(--ds-panel));
  color: var(--text-secondary, var(--ds-text-2));
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
.ipf-btn:hover {
  border-color: var(--ds-accent, #6366f1);
  color: var(--text-primary, var(--ds-text));
}
.ipf-btn.primary {
  border-color: color-mix(in srgb, var(--ds-accent, #6366f1) 30%, var(--border, var(--ds-line)));
  background: var(--ds-accent-soft, var(--ds-accent-soft));
  color: var(--ds-accent, #6366f1);
  font-weight: 600;
}
.ipf-btn:focus-visible {
  outline: 2px solid var(--ds-accent, #6366f1);
  outline-offset: 1px;
}
</style>
