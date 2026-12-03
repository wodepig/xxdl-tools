<script setup lang="ts">
withDefaults(defineProps<{ rows?: number }>(), { rows: 3 })
</script>

<template>
  <div class="flex flex-col gap-5">
    <div
      class="h-28 w-full animate-pulse rounded-2xl"
      :style="{ backgroundColor: 'var(--bg-card)' }"
    />
    <div class="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <div
        v-for="i in 4"
        :key="i"
        class="h-24 animate-pulse rounded-xl"
        :style="{ backgroundColor: 'var(--bg-card)' }"
      />
    </div>
    <div
      v-for="i in rows"
      :key="`r-${i}`"
      class="h-32 animate-pulse rounded-xl"
      :style="{ backgroundColor: 'var(--bg-card)' }"
    />
  </div>
</template>
