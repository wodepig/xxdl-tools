<script setup lang="ts">
/**
 * 资料库（一级菜单）：提示词片段库。
 *
 * 与「项目详情 · 资料库 Tab」共用同一套卡片与表单结构，区别是这里可以跨项目查看，
 * 并区分「公共资料库」（projectId 为空）与「当前项目」。
 *
 * @ 提及时插入的是 content（正文），不是名称或路径。
 */
import { computed, reactive, ref } from 'vue'
import { useProjectStore } from '../../stores/projectStore'
import { useToast } from '../../composables/useToast'
import ProjectModal from './ProjectModal.vue'
import ProjectConfirmDialog from './ProjectConfirmDialog.vue'
import { ASSET_CATEGORY_OPTIONS } from './form-utils'
import { ASSET_CATEGORIES, ASSET_CATEGORY_LABELS } from '../../../../shared/types/project'
import type { ProjectAsset, AssetCategory, ProjectAssetDraft } from '../../../../shared/types/project'

const store = useProjectStore()
const { notify } = useToast()

const scope = ref<'all' | 'public' | 'project'>('all')
const currentProjectId = computed(() => store.currentProjectId.value)
const projects = computed(() => store.projects.value)

const projectSelectOptions = computed(() => [
  { value: '', label: '公共资料库' },
  ...projects.value.map((p) => ({ value: p.id, label: p.name }))
])

/** 范围过滤 + 搜索 + 分类，最后按「热度 → 最近更新」排序 */
const query = ref('')
const categoryFilter = ref<'' | AssetCategory>('')

const list = computed<ProjectAsset[]>(() => {
  let arr: ProjectAsset[]
  if (scope.value === 'public') arr = store.publicAssets.value
  else if (scope.value === 'project') arr = currentProjectId.value ? store.projectAssets.value : []
  else arr = store.assets.value

  const kw = query.value.trim().toLowerCase()
  return arr
    .filter((a) => !categoryFilter.value || a.category === categoryFilter.value)
    .filter((a) => {
      if (!kw) return true
      return (
        a.label.toLowerCase().includes(kw) ||
        a.content.toLowerCase().includes(kw) ||
        a.note.toLowerCase().includes(kw)
      )
    })
    .sort((a, b) => b.useCount - a.useCount || b.updatedAt - a.updatedAt)
})

const categoryCounts = computed(() => {
  const base = scope.value === 'public' ? store.publicAssets.value : scope.value === 'project' ? store.projectAssets.value : store.assets.value
  const out: Record<string, number> = {}
  for (const a of base) out[a.category] = (out[a.category] ?? 0) + 1
  return out
})

// ——— 新建 / 编辑 ———

interface AssetForm {
  projectId: string
  label: string
  category: AssetCategory
  content: string
  note: string
  sortOrder: number
}
function blank(): AssetForm {
  return {
    projectId: currentProjectId.value ?? '',
    label: '',
    category: 'other',
    content: '',
    note: '',
    sortOrder: 0
  }
}
const form = reactive<AssetForm>(blank())
const open = ref(false)
const editing = ref<ProjectAsset | null>(null)
const saving = ref(false)

function startCreate(): void {
  editing.value = null
  Object.assign(form, blank())
  open.value = true
}
function startEdit(a: ProjectAsset): void {
  editing.value = a
  Object.assign(form, {
    projectId: a.projectId ?? '',
    label: a.label,
    category: a.category,
    content: a.content,
    note: a.note,
    sortOrder: a.sortOrder
  })
  open.value = true
}

const canSubmit = computed(() => !!form.label.trim() && !!form.content.trim())

async function submit(): Promise<void> {
  if (!canSubmit.value || saving.value) return
  saving.value = true
  try {
    const d: ProjectAssetDraft = {
      projectId: form.projectId || null,
      label: form.label.trim(),
      category: form.category,
      content: form.content,
      note: form.note,
      sortOrder: Number(form.sortOrder) || 0
    }
    const res = editing.value
      ? await store.updateAsset(editing.value.id, d)
      : await store.createAsset(d)
    if (res.ok) {
      notify(editing.value ? '资料已更新' : '资料已添加')
      open.value = false
    } else notify(res.error ?? '保存失败', 'error')
  } finally {
    saving.value = false
  }
}

// ——— 复制 / 删除 ———

async function copyContent(a: ProjectAsset): Promise<void> {
  if (!a.content) {
    notify('这条资料没有正文', 'info')
    return
  }
  try {
    await navigator.clipboard.writeText(a.content)
    notify(`已复制「${a.label}」正文`)
  } catch {
    notify('复制失败', 'error')
  }
}

const pendingRemove = ref<ProjectAsset | null>(null)
const removing = ref(false)
function askRemove(a: ProjectAsset): void {
  pendingRemove.value = a
}
async function confirmRemove(): Promise<void> {
  const a = pendingRemove.value
  if (!a || removing.value) return
  removing.value = true
  try {
    const res = await store.deleteAsset(a.id)
    notify(res.ok ? '资料已移入回收站' : res.error ?? '操作失败', res.ok ? 'success' : 'error')
    if (res.ok) pendingRemove.value = null
  } finally {
    removing.value = false
  }
}

function projectName(id: string | null): string {
  if (!id) return '公共资料库'
  return projects.value.find((p) => p.id === id)?.name ?? '未知项目'
}

defineExpose({ startCreate })
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="text-[16px] font-semibold">资料库</h2>
        <p class="mt-1 text-[12px]" :style="{ color: 'var(--text-muted)' }">
          存提示词片段（角色 / 规则 / 格式 / 上下文），写提示词时输入 @ 直接引入正文。
        </p>
      </div>
      <UButton icon="i-heroicons-plus" size="sm" @click="startCreate">添加片段</UButton>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <span class="text-[12px]" :style="{ color: 'var(--text-muted)' }">范围</span>
      <button
        v-for="s in [
          { value: 'all', label: '全部' },
          { value: 'public', label: '公共资料库' },
          { value: 'project', label: '当前项目' }
        ]"
        :key="s.value"
        class="pf-tab"
        :class="{ 'pf-tab-active': scope === s.value }"
        @click="scope = s.value as typeof scope"
      >
        {{ s.label }}
      </button>
      <span class="ml-auto text-[12px]" :style="{ color: 'var(--text-muted)' }">共 {{ list.length }} 条</span>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <input v-model="query" class="pf-input max-w-[280px]" placeholder="搜索名称 / 正文 / 备注…" />
      <button class="pf-tab" :class="{ 'pf-tab-active': !categoryFilter }" @click="categoryFilter = ''">
        全部
      </button>
      <button
        v-for="c in ASSET_CATEGORIES"
        :key="c"
        class="pf-tab"
        :class="{ 'pf-tab-active': categoryFilter === c }"
        @click="categoryFilter = c"
      >
        {{ ASSET_CATEGORY_LABELS[c] }}<span v-if="categoryCounts[c]" class="ml-1 opacity-60">{{ categoryCounts[c] }}</span>
      </button>
    </div>

    <div v-if="!list.length" class="pf-empty !space-y-3">
      <p class="!m-0">
        {{ query || categoryFilter ? '没有匹配的片段' : '还没有资料。添加一条，例如「资深前端」+「你是一名有 10 年经验的前端架构师」。' }}
      </p>
      <UButton v-if="!query && !categoryFilter" icon="i-heroicons-plus" size="sm" @click="startCreate">
        添加片段
      </UButton>
    </div>

    <div v-else class="grid gap-3" style="grid-template-columns: repeat(auto-fill, minmax(340px, 1fr))">
      <div v-for="a in list" :key="a.id" class="pf-card p-4">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <h3 class="truncate text-[14px] font-semibold">{{ a.label }}</h3>
            <p class="mt-1 text-[11px]" :style="{ color: 'var(--text-muted)' }">
              {{ projectName(a.projectId) }} · {{ ASSET_CATEGORY_LABELS[a.category] }}
              <span v-if="a.useCount"> · 已用 {{ a.useCount }} 次</span>
            </p>
          </div>
          <span class="pf-chip shrink-0">{{ ASSET_CATEGORY_LABELS[a.category] }}</span>
        </div>

        <div
          class="mt-3 rounded-lg px-2.5 py-2 text-[11px] leading-relaxed"
          :style="{ backgroundColor: 'var(--bg-base)', color: 'var(--text-secondary)', border: '1px solid var(--border)' }"
          :title="a.content"
        >
          <span v-if="a.content" class="line-clamp-2 whitespace-pre-wrap break-words">{{ a.content }}</span>
          <span v-else :style="{ color: 'var(--text-muted)' }">（空正文）</span>
        </div>

        <p v-if="a.note" class="mt-2 text-[12px] leading-relaxed" :style="{ color: 'var(--text-secondary)' }">
          {{ a.note }}
        </p>

        <div class="mt-3 flex items-center gap-2 border-t pt-2.5" :style="{ borderColor: 'var(--border)' }">
          <UButton color="neutral" variant="ghost" size="xs" @click="copyContent(a)">复制</UButton>
          <UButton color="neutral" variant="ghost" size="xs" @click="startEdit(a)">编辑</UButton>
          <UButton color="error" variant="ghost" size="xs" @click="askRemove(a)">删除</UButton>
        </div>
      </div>
    </div>

    <ProjectModal
      :open="open"
      :title="editing ? '编辑片段' : '添加片段'"
      subtitle="只存文本；写提示词时输入 @ 即可引入这段正文。"
      @close="open = false"
    >
      <div class="space-y-4">
        <div>
          <label class="pf-label">名称 *</label>
          <input v-model="form.label" class="pf-input" placeholder="例如：资深前端 / 输出格式" maxlength="200" />
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="pf-label">归属（留空 = 公共资料库）</label>
            <AppSelect v-model="form.projectId" :options="projectSelectOptions" />
          </div>
          <div>
            <label class="pf-label">分类</label>
            <AppSelect v-model="form.category" :options="ASSET_CATEGORY_OPTIONS" />
          </div>
        </div>
        <div>
          <label class="pf-label">正文 *</label>
          <textarea
            v-model="form.content"
            class="pf-textarea"
            rows="7"
            placeholder="你是一名有 10 年经验的前端架构师，回答要简洁、只给结论和关键步骤。"
          />
          <p class="mt-1 text-[11px]" :style="{ color: 'var(--text-muted)' }">{{ form.content.length }} 字符</p>
        </div>
        <div>
          <label class="pf-label">补充说明（可选）</label>
          <textarea v-model="form.note" class="pf-textarea" rows="2" placeholder="什么时候用这条片段…" />
        </div>
        <div>
          <label class="pf-label">排序值</label>
          <input v-model.number="form.sortOrder" type="number" min="0" class="pf-input" />
        </div>
      </div>
      <template #footer>
        <UButton color="neutral" variant="outline" size="sm" @click="open = false">取消</UButton>
        <UButton size="sm" :loading="saving" :disabled="!canSubmit" @click="submit">
          {{ editing ? '保存修改' : '添加片段' }}
        </UButton>
      </template>
    </ProjectModal>

    <ProjectConfirmDialog
      :open="!!pendingRemove"
      title="删除资料"
      :message="`确定删除资料「${pendingRemove?.label ?? ''}」吗？会移入回收站，可恢复。`"
      confirm-text="移入回收站"
      :loading="removing"
      @close="pendingRemove = null"
      @confirm="confirmRemove"
    />
  </div>
</template>
