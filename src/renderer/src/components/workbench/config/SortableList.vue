<script setup lang="ts" generic="T">
/**
 * 通用可排序列表容器：只负责行骨架 + 上移/下移按钮 + 边界检查，
 * 行内容由 #row slot 渲染（父组件保持完整类型，不需要 any）。
 * 排序结果通过 reorder 回传新数组，sortOrder 由业务层按数组顺序重算。
 */
const props = withDefaults(
  defineProps<{
    items: T[]
    disabled?: boolean
    getKey?: (item: T, index: number) => string | number
    /**
     * 可选：把「相邻一步」映射成实际落点。
     * 用于层级列表里跳过整块子项 / 限制子项只在同父兄弟间移动；返回 -1 表示不可移动。
     */
    resolveTarget?: (items: T[], from: number, to: number) => number
  }>(),
  { disabled: false }
)

const emit = defineEmits<{ reorder: [items: T[]] }>()

function rowKey(item: T, index: number): string | number {
  return props.getKey ? props.getKey(item, index) : index
}

/** 模板表达式不支持 TS 断言，标题文案在 script 里算好 */
function rowLabel(item: T, index: number): string {
  const maybe = item as { label?: unknown }
  return typeof maybe.label === 'string' && maybe.label ? maybe.label : `#${index + 1}`
}

function targetFor(from: number, to: number): number {
  if (props.disabled || to < 0 || to >= props.items.length) return -1
  const resolved = props.resolveTarget ? props.resolveTarget(props.items, from, to) : to
  return resolved >= 0 && resolved < props.items.length ? resolved : -1
}

function move(from: number, to: number): void {
  const target = targetFor(from, to)
  if (target < 0) return
  const next = props.items.slice()
  const [picked] = next.splice(from, 1)
  next.splice(target, 0, picked)
  emit('reorder', next)
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <div
      v-for="(item, index) in items"
      :key="rowKey(item, index)"
      class="flex items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors"
      :style="{
        backgroundColor: 'var(--bg-base)',
        borderColor: 'var(--border)'
      }"
    >
      <div class="min-w-0 flex-1">
        <slot name="row" :item="item" :index="index" />
      </div>

      <div class="flex shrink-0 items-center gap-1" style="-webkit-app-region: no-drag">
        <button
          class="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-card-hover)] disabled:cursor-not-allowed disabled:opacity-30"
          :style="{ color: 'var(--text-muted)' }"
          :disabled="targetFor(index, index - 1) < 0"
          :title="`上移：${rowLabel(item, index)}`"
          aria-label="上移"
          @click="move(index, index - 1)"
        >
          <UIcon name="i-heroicons-chevron-up" size="15" />
        </button>
        <button
          class="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-card-hover)] disabled:cursor-not-allowed disabled:opacity-30"
          :style="{ color: 'var(--text-muted)' }"
          :disabled="targetFor(index, index + 1) < 0"
          :title="`下移：${rowLabel(item, index)}`"
          aria-label="下移"
          @click="move(index, index + 1)"
        >
          <UIcon name="i-heroicons-chevron-down" size="15" />
        </button>
      </div>
    </div>
  </div>
</template>
