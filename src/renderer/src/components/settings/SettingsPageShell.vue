<script setup lang="ts">
/**
 * 设置类页面的统一外壳：标题、说明、可选标签与内容区。
 * 四个设置子页面共用，避免每页重复写一遍布局与主题色。
 */
withDefaults(
  defineProps<{
    title: string
    description: string
    badge?: string
    narrow?: boolean
  }>(),
  { badge: '', narrow: false }
)
</script>

<template>
  <div class="h-full overflow-y-auto p-7" :style="{ color: 'var(--text-primary)' }">
    <div class="mx-auto flex flex-col gap-6" :class="narrow ? 'max-w-3xl' : 'max-w-5xl'">
      <div class="flex items-end justify-between gap-4">
        <div class="min-w-0">
          <h1 class="text-2xl font-bold" :style="{ color: 'var(--text-primary)' }">{{ title }}</h1>
          <p class="mt-1.5 text-[13px] leading-relaxed" :style="{ color: 'var(--text-secondary)' }">
            {{ description }}
          </p>
        </div>
        <div
          v-if="badge"
          class="shrink-0 rounded-full px-3 py-1.5 text-[11px]"
          :style="{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border)',
            color: 'var(--text-muted)'
          }"
        >
          {{ badge }}
        </div>
      </div>

      <slot />
    </div>
  </div>
</template>
