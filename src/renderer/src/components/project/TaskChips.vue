<script setup lang="ts">
/**
 * 任务表单的点选组：类型 / 优先级 / 模块共用。
 * value 支持 string | number（优先级是 0..3），父组件负责把事件值转回具体类型。
 */
interface ChipOption {
  value: string | number
  label: string
  icon?: string
  color?: string
  title?: string
}

const props = withDefaults(
  defineProps<{
    modelValue: string | number | null
    options: ChipOption[]
    disabled?: boolean
    ariaLabel?: string
    dense?: boolean
  }>(),
  { disabled: false, ariaLabel: '', dense: false }
)
const emit = defineEmits<{ 'update:modelValue': [value: string | number] }>()

function isActive(value: string | number): boolean {
  if (props.modelValue === null || props.modelValue === undefined) return false
  return String(props.modelValue) === String(value)
}
</script>

<template>
  <div class="tc-chips" :class="{ 'is-dense': dense }" role="group" :aria-label="ariaLabel || undefined">
    <button
      v-for="o in options"
      :key="String(o.value)"
      type="button"
      class="tc-chip"
      :class="{ active: isActive(o.value) }"
      :disabled="disabled"
      :aria-pressed="isActive(o.value)"
      :title="o.title || o.label"
      @click="emit('update:modelValue', o.value)"
    >
      <UIcon v-if="o.icon" :name="o.icon" :size="13" class="tc-ico" />
      <span v-else-if="o.color" class="tc-dot" :style="{ background: o.color }" />
      <span class="tc-label">{{ o.label }}</span>
    </button>
  </div>
</template>

<style scoped>
.tc-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.tc-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 190px;
  height: 28px;
  padding: 0 9px;
  border: 1px solid var(--ds-line);
  border-radius: 7px;
  background: var(--ds-panel);
  color: var(--ds-text-2);
  font: inherit;
  font-size: 11.5px;
  line-height: 1;
  cursor: pointer;
  transition:
    border-color 0.12s,
    background 0.12s,
    color 0.12s;
}
.tc-chip:hover:not(:disabled) {
  border-color: var(--ds-accent);
  color: var(--ds-text);
}
.tc-chip.active {
  border-color: var(--ds-accent);
  background: var(--ds-accent-soft);
  color: var(--ds-text);
}
.tc-chip:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.tc-ico {
  flex: none;
  color: var(--ds-accent);
}
.tc-chip.active .tc-ico {
  color: var(--ds-accent);
}
.tc-dot {
  width: 7px;
  height: 7px;
  flex: none;
  border-radius: 50%;
}
.tc-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.is-dense .tc-chip {
  height: 25px;
  padding: 0 8px;
  font-size: 11px;
}
</style>
