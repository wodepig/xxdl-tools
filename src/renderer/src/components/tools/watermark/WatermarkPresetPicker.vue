<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { WatermarkPreset } from '../../../../../shared/types/watermark'
import {
  positionLabel,
  presetContentSummary,
  presetSearchText
} from '../../../utils/watermark-preset-view'

/**
 * 水印预设选择器。
 *
 * 工具页只能「选」，新增/编辑/删除都在水印管理工具里做，
 * 所以这里只负责挑一个预设，并在底部留一个跳转入口。
 *
 * 面板用 fixed 定位 + Teleport 挂到 body，避免被工具页的滚动容器裁掉。
 */
const props = withDefaults(
  defineProps<{
    presets: WatermarkPreset[]
    modelValue: string
    size?: 'sm' | 'md'
  }>(),
  { size: 'sm' }
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const router = useRouter()

const open = ref(false)
const keyword = ref('')
const triggerRef = ref<HTMLButtonElement | null>(null)
const panelRef = ref<HTMLDivElement | null>(null)
const searchRef = ref<HTMLInputElement | null>(null)
const panelStyle = ref<Record<string, string>>({})

const current = computed(() => props.presets.find((p) => p.id === props.modelValue) ?? null)
const hasPresets = computed(() => props.presets.length > 0)

const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  if (!kw) return props.presets
  return props.presets.filter((p) => presetSearchText(p).includes(kw))
})

const sizeStyle = computed(() =>
  props.size === 'md'
    ? { height: '40px', paddingLeft: '14px', paddingRight: '12px', fontSize: '13px' }
    : { height: '34px', paddingLeft: '12px', paddingRight: '10px', fontSize: '12px' }
)

function updatePosition(): void {
  const rect = triggerRef.value?.getBoundingClientRect()
  if (!rect) return
  const width = Math.max(rect.width, 340)
  const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))
  const spaceBelow = window.innerHeight - rect.bottom
  const spaceAbove = rect.top
  const openUpward = spaceBelow < 260 && spaceAbove > spaceBelow

  if (openUpward) {
    panelStyle.value = {
      position: 'fixed',
      left: `${left}px`,
      width: `${width}px`,
      bottom: `${window.innerHeight - rect.top + 6}px`,
      maxHeight: `${Math.max(220, spaceAbove - 24)}px`
    }
  } else {
    panelStyle.value = {
      position: 'fixed',
      left: `${left}px`,
      width: `${width}px`,
      top: `${rect.bottom + 6}px`,
      maxHeight: `${Math.max(220, Math.min(420, spaceBelow - 24))}px`
    }
  }
}

function toggle(): void {
  if (open.value) close()
  else openPanel()
}

function openPanel(): void {
  if (open.value) return
  updatePosition()
  keyword.value = ''
  open.value = true
  void nextTick(() => searchRef.value?.focus())
}

function close(): void {
  open.value = false
}

function choose(preset: WatermarkPreset): void {
  emit('update:modelValue', preset.id)
  close()
}

function goManage(): void {
  close()
  void router.push('/tools/watermark-manager')
}

function onGlobalScroll(event: Event): void {
  const target = event.target
  if (panelRef.value && target instanceof Node && panelRef.value.contains(target)) return
  close()
}

function onGlobalResize(): void {
  close()
}

function onGlobalKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  close()
  triggerRef.value?.focus()
}

watch(open, (value) => {
  if (value) {
    window.addEventListener('scroll', onGlobalScroll, true)
    window.addEventListener('resize', onGlobalResize)
    window.addEventListener('keydown', onGlobalKeydown)
  } else {
    window.removeEventListener('scroll', onGlobalScroll, true)
    window.removeEventListener('resize', onGlobalResize)
    window.removeEventListener('keydown', onGlobalKeydown)
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('scroll', onGlobalScroll, true)
  window.removeEventListener('resize', onGlobalResize)
  window.removeEventListener('keydown', onGlobalKeydown)
})
</script>

<template>
  <button
    ref="triggerRef"
    type="button"
    class="wp-trigger flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg border text-left transition-colors"
    :class="{ 'is-open': open }"
    :style="{
      ...sizeStyle,
      backgroundColor: 'var(--bg-base)',
      color: 'var(--text-primary)'
    }"
    :title="current ? current.name : '选择水印预设'"
    @click="toggle"
  >
    <UIcon
      v-if="current"
      :name="current.type === 'text' ? 'i-heroicons-font-case' : 'i-heroicons-photo'"
      size="14"
      class="shrink-0"
      :style="{ color: current.type === 'text' ? '#6366f1' : '#10b981' }"
    />
    <UIcon
      v-else
      name="i-heroicons-swatch"
      size="14"
      class="shrink-0"
      :style="{ color: 'var(--text-muted)' }"
    />
    <span class="min-w-0 flex-1 truncate">
      <template v-if="current">{{ current.name }}</template>
      <template v-else-if="hasPresets">选择水印预设…</template>
      <template v-else>暂无预设</template>
    </span>
    <span v-if="current" class="shrink-0 text-[10px]" :style="{ color: 'var(--text-muted)' }">
      {{ positionLabel(current.position) }}
    </span>
    <UIcon
      name="i-heroicons-chevron-down"
      size="12"
      class="shrink-0 transition-transform"
      :class="{ 'rotate-180': open }"
      :style="{ color: 'var(--text-muted)' }"
    />
  </button>

  <Teleport to="body">
    <div
      v-if="open"
      ref="panelRef"
      class="z-50 flex flex-col overflow-hidden rounded-xl border shadow-2xl"
      :style="{ ...panelStyle, backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
    >
      <!-- 搜索 -->
      <div class="shrink-0 border-b p-2" :style="{ borderColor: 'var(--border)' }">
        <div class="relative">
          <UIcon
            name="i-heroicons-magnifying-glass"
            size="13"
            class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2"
            :style="{ color: 'var(--text-muted)' }"
          />
          <input
            ref="searchRef"
            v-model="keyword"
            type="text"
            placeholder="搜索预设名称或水印文字…"
            class="w-full rounded-lg border py-1.5 pl-7 pr-2 text-[12px] outline-none"
            :style="{
              backgroundColor: 'var(--bg-base)',
              borderColor: 'var(--border)',
              color: 'var(--text-primary)'
            }"
            @keydown.esc.stop="close"
            @keydown.enter.prevent="filtered.length === 1 && choose(filtered[0])"
          />
        </div>
      </div>

      <!-- 列表 -->
      <div class="min-h-0 flex-1 overflow-y-auto p-1.5">
        <template v-if="filtered.length > 0">
          <button
            v-for="p in filtered"
            :key="p.id"
            type="button"
            class="wp-item flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left"
            :class="{ 'is-active': p.id === modelValue }"
            :style="p.id === modelValue ? { backgroundColor: 'rgba(99,102,241,0.1)' } : undefined"
            @click="choose(p)"
          >
            <span
              class="flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
              :style="{
                backgroundColor:
                  p.type === 'text' ? 'rgba(99,102,241,0.12)' : 'rgba(16,185,129,0.12)',
                color: p.type === 'text' ? '#6366f1' : '#10b981'
              }"
            >
              <UIcon
                :name="p.type === 'text' ? 'i-heroicons-font-case' : 'i-heroicons-photo'"
                size="14"
              />
            </span>
            <span class="min-w-0 flex-1">
              <span class="flex items-center gap-1.5">
                <span
                  class="truncate text-[12.5px] font-medium"
                  :style="{ color: 'var(--text-primary)' }"
                >
                  {{ p.name }}
                </span>
                <span
                  v-if="p.id === modelValue"
                  class="shrink-0 rounded px-1 text-[9px] leading-4"
                  style="background-color: rgba(99, 102, 241, 0.16); color: #6366f1"
                >
                  当前
                </span>
              </span>
              <span
                class="mt-0.5 block truncate text-[10.5px]"
                :style="{ color: 'var(--text-muted)' }"
              >
                {{ presetContentSummary(p) }} · {{ positionLabel(p.position) }} · 透明度
                {{ p.opacity }}%
              </span>
            </span>
            <UIcon
              v-if="p.id === modelValue"
              name="i-heroicons-check"
              size="14"
              class="shrink-0"
              style="color: #6366f1"
            />
          </button>
        </template>

        <div
          v-else-if="hasPresets"
          class="flex flex-col items-center gap-1 px-3 py-6 text-center"
          :style="{ color: 'var(--text-muted)' }"
        >
          <UIcon name="i-heroicons-magnifying-glass" size="20" class="opacity-40" />
          <span class="text-[11px]">没有匹配「{{ keyword }}」的预设</span>
        </div>

        <div
          v-else
          class="flex flex-col items-center gap-1.5 px-3 py-6 text-center"
          :style="{ color: 'var(--text-muted)' }"
        >
          <UIcon name="i-heroicons-swatch" size="22" class="opacity-40" />
          <span class="text-[11.5px]">还没有水印预设</span>
          <span class="text-[10.5px] opacity-80">到「水印管理」里创建，这里只能选择</span>
        </div>
      </div>

      <!-- 底部 -->
      <div
        class="flex shrink-0 items-center justify-between border-t px-2.5 py-1.5"
        :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-base)' }"
      >
        <span class="text-[10.5px]" :style="{ color: 'var(--text-muted)' }">
          {{ hasPresets ? `共 ${presets.length} 个预设` : '预设需在水印管理中维护' }}
        </span>
        <button
          type="button"
          class="flex cursor-pointer items-center gap-1 rounded px-1.5 py-1 text-[11px] transition-opacity hover:opacity-75"
          style="color: #6366f1"
          @click="goManage"
        >
          <UIcon name="i-heroicons-swatch" size="12" />
          水印管理
          <UIcon name="i-heroicons-arrow-right" size="11" />
        </button>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.wp-trigger {
  border-color: var(--border);
}

.wp-trigger:hover,
.wp-trigger.is-open {
  border-color: #6366f1;
}

.wp-item {
  border: none;
  background-color: transparent;
  transition: background-color 0.12s ease;
}

.wp-item:hover {
  background-color: var(--bg-card-hover);
}
</style>
