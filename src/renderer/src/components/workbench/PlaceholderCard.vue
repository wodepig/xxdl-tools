<script setup lang="ts">
withDefaults(
  defineProps<{
    title: string
    icon: string
    description?: string
    badge?: string
  }>(),
  { description: '', badge: '后续上线' }
)
</script>

<template>
  <div
    class="group relative overflow-hidden rounded-2xl border border-dashed p-5 transition-all duration-200 hover:-translate-y-1"
    :style="{
      backgroundColor: 'var(--bg-card)',
      borderColor: 'var(--border)',
      boxShadow: '0 6px 18px rgba(0,0,0,0.08)'
    }"
  >
    <div class="flex items-start justify-between gap-2">
      <div
        class="flex h-10 w-10 items-center justify-center rounded-xl"
        :style="{ backgroundColor: 'var(--bg-card-hover)', color: 'var(--text-muted)' }"
      >
        <UIcon :name="icon" size="20" />
      </div>
      <span
        class="rounded-full px-2 py-0.5 text-[10px] leading-relaxed"
        :style="{ backgroundColor: 'rgba(99,102,241,0.14)', color: '#818cf8' }"
      >
        {{ badge }}
      </span>
    </div>
    <h3 class="mt-4 text-[14px] font-semibold" :style="{ color: 'var(--text-primary)' }">
      {{ title }}
    </h3>
    <p class="mt-1 text-[12px] leading-relaxed" :style="{ color: 'var(--text-muted)' }">
      {{ description }}
    </p>
  </div>
</template>
