<script setup lang="ts">
/**
 * 回收站（P1）：展示已删除的项目 / 任务 / 工作项 / 资料，支持恢复与彻底删除。
 * 视图由主页面切到 trash，store.refresh() 会按 view='trash' 加载全量列表。
 */
import { computed, ref } from 'vue'
import { useProjectStore } from '../../stores/projectStore'
import ProjectConfirmDialog from './ProjectConfirmDialog.vue'
import { useToast } from '../../composables/useToast'
import { formatDateTime } from './form-utils'
import { WORK_STATUS_LABELS } from '../../../../shared/types/project'

const store = useProjectStore()
const { notify } = useToast()

type Kind = 'project' | 'task' | 'prompt' | 'asset'

interface Row {
  id: string
  kind: Kind
  title: string
  subtitle: string
  deletedAt: number | null
}

const rows = computed<Row[]>(() => [
  ...store.projects.value.map((p) => ({
    id: p.id,
    kind: 'project' as const,
    title: p.name,
    subtitle: '项目',
    deletedAt: p.deletedAt
  })),
  ...store.tasks.value.map((t) => ({
    id: t.id,
    kind: 'task' as const,
    title: t.title,
    subtitle: `任务 · ${WORK_STATUS_LABELS[t.status]}`,
    deletedAt: t.deletedAt
  })),
  ...store.trashedPrompts.value.map((p) => ({
    id: p.id,
    kind: 'prompt' as const,
    title: p.title || '未命名提示词',
    subtitle: `提示词 · ${p.taskTitle || '所属任务'}`,
    deletedAt: p.deletedAt
  })),

  ...store.assets.value.map((a) => ({
    id: a.id,
    kind: 'asset' as const,
    title: a.label,
    subtitle: a.projectId ? '项目资料' : '公共资料',
    deletedAt: a.deletedAt
  }))
])

const kindLabel: Record<Kind, string> = {
  project: '项目',
  task: '任务',
  prompt: '提示词',
  asset: '资料'
}

/** 回收站按类型分组展示，避免多类记录混排 */
const kindOrder: Kind[] = ['project', 'task', 'prompt', 'asset']
const activeKind = ref<Kind | 'all'>('all')
const grouped = computed(() => {
  const filtered = activeKind.value === 'all' ? rows.value : rows.value.filter((r) => r.kind === activeKind.value)
  return kindOrder
    .map((k) => ({ kind: k, label: kindLabel[k], items: filtered.filter((r) => r.kind === k) }))
    .filter((g) => g.items.length > 0)
})

async function restore(r: Row): Promise<void> {
  let res: { ok: boolean; error?: string }
  switch (r.kind) {
    case 'project':
      res = await store.setProjectFlags(r.id, { deleted: false })
      break
    case 'task':
      res = await store.setTaskFlags(r.id, { deleted: false })
      break
    case 'prompt':
      res = await store.setPromptFlags(r.id, { deleted: false })
      break
    case 'asset':
      res = await store.restoreAsset(r.id)
      break
  }
  notify(res.ok ? `${kindLabel[r.kind]}已恢复` : res.error ?? '恢复失败', res.ok ? 'success' : 'error')
}

const pendingPurge = ref<Row | null>(null)
const purging = ref(false)

function askPurge(r: Row): void {
  pendingPurge.value = r
}

async function confirmPurge(): Promise<void> {
  const r = pendingPurge.value
  if (!r || purging.value) return
  purging.value = true
  try {
    let res: { ok: boolean; error?: string }
    switch (r.kind) {
      case 'project':
        res = await store.setProjectFlags(r.id, { purge: true })
        break
      case 'task':
        res = await store.setTaskFlags(r.id, { purge: true })
        break
      case 'prompt':
        res = await store.setPromptFlags(r.id, { purge: true })
        break
      case 'asset':
        res = await store.deleteAsset(r.id, true)
        break
    }
    notify(res.ok ? `${kindLabel[r.kind]}已彻底删除` : res.error ?? '删除失败', res.ok ? 'success' : 'error')
    if (res.ok) pendingPurge.value = null
  } finally {
    purging.value = false
  }
}
</script>

<template>
  <div class="space-y-5">
    <div>
      <h2 class="text-[16px] font-semibold">回收站</h2>
      <p class="mt-1 text-[12px]" :style="{ color: 'var(--text-muted)' }">
        恢复后回到原视图；彻底删除不可撤销，项目与任务会连带清除其下级数据。
      </p>
    </div>

    <div v-if="!rows.length" class="pf-empty">回收站为空。</div>

    <template v-else>
      <div class="flex flex-wrap items-center gap-1.5">
        <button
          class="pf-tab !py-1 !text-[12px]"
          :class="{ 'pf-tab-active': activeKind === 'all' }"
          @click="activeKind = 'all'"
        >
          全部 ({{ rows.length }})
        </button>
        <button
          v-for="k in kindOrder"
          :key="k"
          class="pf-tab !py-1 !text-[12px]"
          :class="{ 'pf-tab-active': activeKind === k }"
          @click="activeKind = k"
        >
          {{ kindLabel[k] }} ({{ rows.filter((r) => r.kind === k).length }})
        </button>
      </div>

      <div v-for="g in grouped" :key="g.kind" class="space-y-2">
        <h3 class="text-[12px] font-medium pt-1" :style="{ color: 'var(--text-secondary)' }">
          {{ g.label }} · {{ g.items.length }}
        </h3>
        <div
          v-for="r in g.items"
          :key="`${r.kind}:${r.id}`"
          class="pf-card flex flex-wrap items-center justify-between gap-3 p-3"
        >
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <span class="truncate text-[13px] font-medium">{{ r.title }}</span>
            </div>
            <p class="mt-1 text-[11px]" :style="{ color: 'var(--text-muted)' }">
              {{ r.subtitle }} · 删除于 {{ r.deletedAt ? formatDateTime(r.deletedAt) : '—' }}
            </p>
          </div>
          <div class="flex items-center gap-2">
            <UButton color="neutral" variant="outline" size="xs" @click="restore(r)">恢复</UButton>
            <UButton color="error" variant="ghost" size="xs" @click="askPurge(r)">彻底删除</UButton>
          </div>
        </div>
      </div>
    </template>

    <ProjectConfirmDialog
      :open="!!pendingPurge"
      title="彻底删除（不可撤销）"
      :message="`确定彻底删除「${pendingPurge?.title ?? ''}」吗？此操作不可撤销${pendingPurge?.kind === 'project' || pendingPurge?.kind === 'task' ? '，会连带清除其下级数据' : ''}。`"
      confirm-text="彻底删除"
      danger
      :loading="purging"
      @close="pendingPurge = null"
      @confirm="confirmPurge"
    />
  </div>
</template>
