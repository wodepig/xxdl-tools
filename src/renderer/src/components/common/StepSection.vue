<script setup lang="ts">
defineProps<{
  index: number
  title: string
  description?: string
}>()
</script>

<template>
  <section
    class="rounded-2xl p-5"
    :style="{
      backgroundColor: 'var(--bg-card)',
      border: '1px solid var(--border)',
      boxShadow: '0 8px 24px rgba(0,0,0,0.12)'
    }"
  >
    <div class="mb-4 flex items-start gap-3">
      <div
        class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[13px] font-bold"
        :style="{ backgroundColor: 'var(--bg-card-hover)', color: 'var(--text-primary)' }"
      >
        {{ index }}
      </div>
      <div class="min-w-0">
        <h3 class="text-[14px] font-semibold" :style="{ color: 'var(--text-primary)' }">
          {{ title }}
        </h3>
        <p
          v-if="description"
          class="mt-0.5 text-[12px] leading-relaxed"
          :style="{ color: 'var(--text-muted)' }"
        >
          {{ description }}
        </p>
      </div>
    </div>
    <slot />
  </section>
</template>
