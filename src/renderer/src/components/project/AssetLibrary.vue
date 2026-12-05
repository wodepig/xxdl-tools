<script setup lang="ts">
/**
 * 资料库独立维护：记录项目中的字段 / 代码位置索引。
 * 本期不与 @ 关联、不解析引用、不跳转文件，只做 CRUD 清单。
 * projectId 为空的资料是「公共资料库」，跨项目可见。
 */
import { computed, reactive, ref } from 'vue'
import { useProjectStore } from '../../stores/projectStore'
import { useToast } from '../../composables/useToast'
import ProjectModal from './ProjectModal.vue'
import ProjectConfirmDialog from './ProjectConfirmDialog.vue'
import { ASSET_CATEGORY_OPTIONS } from './form-utils'
import { ASSET_CATEGORY_LABELS } from '../../../../shared/types/project'
import type { ProjectAsset, AssetCategory, ProjectAssetDraft } from '../../../../shared/types/project'

const store = useProjectStore()
const { notify } = useToast()

const scope = ref<'all' | 'public' | 'project'>('all')
const currentProjectId = computed(() => store.currentProjectId.value)
const projects = computed(() => store.projects.value)

const list = computed(() => {
  if (scope.value === 'public') return store.publicAssets.value
  if (scope.value === 'project') {
    return currentProjectId.value ? store.projectAssets.value : []
  }
  return store.assets.value
})

const open = ref(false)
const editing = ref<ProjectAsset | null>(null)
const saving = ref(false)

interface AssetForm {
  projectId: string
  label: string
  category: AssetCategory
  refPath: string
  refLineStart: string
  refLineEnd: string
  note: string
  tagsText: string
  sortOrder: number
}
function blank(): AssetForm {
  return {
    projectId: currentProjectId.value ?? '',
    label: '',
    category: 'business',
    refPath: '',
    refLineStart: '',
    refLineEnd: '',
    note: '',
    tagsText: '',
    sortOrder: 0
  }
}
const form = reactive<AssetForm>(blank())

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
    refPath: a.refPath,
    refLineStart: a.refLineStart ? String(a.refLineStart) : '',
    refLineEnd: a.refLineEnd ? String(a.refLineEnd) : '',
    note: a.note,
    tagsText: a.tags.join(', '),
    sortOrder: a.sortOrder
  })
  open.value = true
}

function lineNum(v: string): number | null {
  if (!v.trim()) return null
  const n = Number(v)
  return Number.isInteger(n) && n > 0 ? n : null
}

function draft(): ProjectAssetDraft {
  return {
    projectId: form.projectId || null,
    label: form.label.trim(),
    category: form.category,
    refPath: form.refPath.trim(),
    refLineStart: lineNum(form.refLineStart),
    refLineEnd: lineNum(form.refLineEnd),
    note: form.note,
    tags: form.tagsText
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 30),
    sortOrder: Number(form.sortOrder) || 0
  }
}

const canSubmit = computed(() => !!form.label.trim() && !!form.refPath.trim())

async function submit(): Promise<void> {
  if (!canSubmit.value || saving.value) return
  saving.value = true
  try {
    const d = draft()
    if (d.refLineStart !== null && d.refLineEnd !== null && d.refLineEnd < d.refLineStart) {
      notify('结束行号不能小于起始行号', 'error')
      return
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

function refLabel(a: ProjectAsset): string {
  if (a.refLineStart === null) return a.refPath
  const line = a.refLineEnd && a.refLineEnd !== a.refLineStart
    ? `#L${a.refLineStart}-L${a.refLineEnd}`
    : `#L${a.refLineStart}`
  return `${a.refPath}${line}`
}
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="text-[16px] font-semibold">资料库</h2>
        <p class="mt-1 text-[12px]" :style="{ color: 'var(--text-muted)' }">
          记录项目中字段或代码的位置索引，用于手写提示词时快速查阅。本期不做 @ 引用与文件跳转。
        </p>
      </div>
      <UButton icon="i-heroicons-plus" size="sm" @click="startCreate">添加资料</UButton>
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

    <div v-if="!list.length" class="pf-empty !space-y-3">
      <p class="!m-0">暂无资料。添加一条，例如「后端获取详情的逻辑」+ 文件路径与行号。</p>
      <UButton icon="i-heroicons-plus" size="sm" @click="startCreate">添加资料</UButton>
    </div>

    <div v-else class="grid gap-3" style="grid-template-columns: repeat(auto-fill, minmax(340px, 1fr))">
      <div v-for="a in list" :key="a.id" class="pf-card p-4">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <h3 class="truncate text-[14px] font-semibold">{{ a.label }}</h3>
            <p class="mt-1 text-[11px]" :style="{ color: 'var(--text-muted)' }">
              {{ projectName(a.projectId) }} · {{ ASSET_CATEGORY_LABELS[a.category] }}
            </p>
          </div>
          <span class="pf-chip shrink-0">{{ ASSET_CATEGORY_LABELS[a.category] }}</span>
        </div>

        <div
          class="mt-3 rounded-lg px-2.5 py-2 text-[11px] break-all"
          :style="{ backgroundColor: 'var(--bg-base)', color: 'var(--text-secondary)', border: '1px solid var(--border)' }"
          :title="refLabel(a)"
        >
          {{ refLabel(a) }}
        </div>

        <p v-if="a.note" class="mt-2 text-[12px] leading-relaxed" :style="{ color: 'var(--text-secondary)' }">
          {{ a.note }}
        </p>
        <div v-if="a.tags.length" class="mt-2 flex flex-wrap gap-1">
          <span v-for="t in a.tags" :key="t" class="pf-chip">{{ t }}</span>
        </div>

        <div class="mt-3 flex items-center gap-2 border-t pt-2.5" :style="{ borderColor: 'var(--border)' }">
          <UButton color="neutral" variant="ghost" size="xs" @click="startEdit(a)">编辑</UButton>
          <UButton color="error" variant="ghost" size="xs" @click="askRemove(a)">删除</UButton>
        </div>
      </div>
    </div>

    <ProjectModal
      :open="open"
      :title="editing ? '编辑资料' : '添加资料'"
      subtitle="位置引用只作为文本记录，本期不读取文件内容、不做点击跳转。"
      @close="open = false"
    >
      <div class="space-y-4">
        <div>
          <label class="pf-label">资料名称 *</label>
          <input v-model="form.label" class="pf-input" placeholder="例如：后端获取详情的逻辑" maxlength="200" />
        </div>
        <div>
          <label class="pf-label">归属（留空 = 公共资料库）</label>
          <select v-model="form.projectId" class="pf-select">
            <option value="">公共资料库</option>
            <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
        </div>
        <div>
          <label class="pf-label">类型</label>
          <select v-model="form.category" class="pf-select">
            <option v-for="o in ASSET_CATEGORY_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
          </select>
        </div>
        <div>
          <label class="pf-label">位置引用 *</label>
          <input
            v-model="form.refPath"
            class="pf-input"
            placeholder="//server/seentao-router/Isx/SeentaoIsxService.ts"
            maxlength="4000"
          />
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="pf-label">起始行号</label>
            <input v-model="form.refLineStart" type="number" min="1" class="pf-input" placeholder="1401" />
          </div>
          <div>
            <label class="pf-label">结束行号（可选）</label>
            <input v-model="form.refLineEnd" type="number" min="1" class="pf-input" placeholder="1420" />
          </div>
        </div>
        <div>
          <label class="pf-label">补充说明</label>
          <textarea v-model="form.note" class="pf-textarea" rows="2" placeholder="入参、返回值、注意事项…" />
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="pf-label">标签（逗号分隔）</label>
            <input v-model="form.tagsText" class="pf-input" placeholder="用户, 班级" />
          </div>
          <div>
            <label class="pf-label">排序值</label>
            <input v-model.number="form.sortOrder" type="number" min="0" class="pf-input" />
          </div>
        </div>
      </div>
      <template #footer>
        <UButton color="neutral" variant="outline" size="sm" @click="open = false">取消</UButton>
        <UButton size="sm" :loading="saving" :disabled="!canSubmit" @click="submit">
          {{ editing ? '保存修改' : '添加资料' }}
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
