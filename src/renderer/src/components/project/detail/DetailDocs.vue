<script setup lang="ts">
/**
 * 项目详情「资料库」Tab：提示词片段库（本项目范围）。
 *
 * 与一级菜单的资料库共用同一套数据与语义：存的是正文，@ 提及时直接引入这段文字。
 */
import { computed, reactive, ref } from 'vue'
import { ipcClient } from '../../../ipc/client'
import { useToast } from '../../../composables/useToast'
import { formatDateTime } from '../form-utils'
import { ASSET_CATEGORIES, ASSET_CATEGORY_LABELS } from '../../../../../shared/types/project'
import type { ProjectAsset, AssetCategory } from '../../../../../shared/types/project'
import type { ProjectDictItem } from '../../../../../shared/types/lead'

const props = defineProps<{
  projectId: string | null
  assets: ProjectAsset[]
  dicts: ProjectDictItem[]
}>()
const emit = defineEmits<{ changed: [] }>()
const { notify } = useToast()

const filter = ref<'all' | AssetCategory>('all')
const query = ref('')
const formOpen = ref(false)
const saving = ref(false)
const editingId = ref<string | null>(null)
const form = reactive({
  label: '',
  category: 'other' as AssetCategory,
  content: '',
  note: ''
})

/** 分类以代码枚举为准（字典只用于展示文案，不作为选项来源） */
const categoryOptions = computed(() =>
  ASSET_CATEGORIES.map((c) => ({ value: c, label: ASSET_CATEGORY_LABELS[c] }))
)

const categoryCounts = computed(() => {
  const out: Record<string, number> = {}
  for (const a of props.assets) out[a.category] = (out[a.category] ?? 0) + 1
  return out
})

/** 搜索 + 分类 + 热度排序 */
const list = computed(() => {
  const kw = query.value.trim().toLowerCase()
  return props.assets
    .filter((a) => filter.value === 'all' || a.category === filter.value)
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

function categoryLabel(c: AssetCategory): string {
  return categoryOptions.value.find((o) => o.value === c)?.label ?? c
}

function openCreate(): void {
  editingId.value = null
  form.label = ''
  form.category = 'other'
  form.content = ''
  form.note = ''
  formOpen.value = true
}

function startEdit(a: ProjectAsset): void {
  editingId.value = a.id
  form.label = a.label
  form.category = a.category
  form.content = a.content
  form.note = a.note
  formOpen.value = true
}

const canSubmit = computed(() => !!form.label.trim() && !!form.content.trim())

async function submit(): Promise<void> {
  const label = form.label.trim()
  if (!canSubmit.value || saving.value) return
  saving.value = true
  try {
    const payload = {
      projectId: props.projectId,
      label,
      category: form.category,
      content: form.content,
      note: form.note,
      sortOrder: 0
    }
    const res = editingId.value
      ? await ipcClient.project.updateAsset(editingId.value, payload)
      : await ipcClient.project.createAsset(payload)
    if (res.ok) {
      notify(editingId.value ? '片段已更新' : '片段已添加')
      formOpen.value = false
      emit('changed')
    } else {
      notify(res.error ?? '保存失败', 'error')
    }
  } finally {
    saving.value = false
  }
}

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

async function remove(a: ProjectAsset): Promise<void> {
  const res = await ipcClient.project.deleteAsset(a.id)
  if (res.ok) {
    notify('片段已移入回收站')
    emit('changed')
  } else {
    notify(res.error ?? '删除失败', 'error')
  }
}

/** 供父级「＋ 新建」调用 */
defineExpose({ openCreate })
</script>

<template>
  <div>
    <div class="pd-filters">
      <input v-model="query" class="pd-input" style="max-width: 220px" placeholder="搜索名称 / 正文…" />
      <button class="pd-chip" :class="{ active: filter === 'all' }" @click="filter = 'all'">全部</button>
      <button
        v-for="c in ASSET_CATEGORIES"
        :key="c"
        class="pd-chip"
        :class="{ active: filter === c }"
        @click="filter = c"
      >
        {{ ASSET_CATEGORY_LABELS[c] }}<span v-if="categoryCounts[c]" style="opacity: 0.6; margin-left: 3px">{{ categoryCounts[c] }}</span>
      </button>
      <button class="pd-btn primary" style="margin-left: auto" @click="openCreate">
        <UIcon name="i-heroicons-plus" :size="14" />添加片段
      </button>
    </div>

    <div v-if="formOpen" class="pd-card pd-form-card">
      <div class="pd-card-head">
        <h3>{{ editingId ? '编辑片段' : '添加片段' }}</h3>
        <button class="pd-btn ghost sm" @click="formOpen = false">取消</button>
      </div>
      <div class="pd-card-body">
        <div class="pd-form-row" style="margin-bottom: 12px">
          <div class="pd-field">
            <label>名称 *</label>
            <input v-model="form.label" class="pd-input" placeholder="例如：资深前端 / 输出格式" maxlength="200" />
          </div>
          <div class="pd-field">
            <label>分类</label>
            <AppSelect v-model="form.category" :options="categoryOptions" />
          </div>
        </div>
        <div class="pd-field" style="margin-bottom: 12px">
          <label>正文 *（@ 提及时插入这段文字）</label>
          <textarea
            v-model="form.content"
            class="pd-textarea"
            rows="6"
            placeholder="你是一名有 10 年经验的前端架构师，回答要简洁、只给结论和关键步骤。"
          />
          <p style="margin-top: 4px; font-size: 11px; color: var(--ds-text-3)">{{ form.content.length }} 字符</p>
        </div>
        <div class="pd-field" style="margin-bottom: 12px">
          <label>补充说明（可选）</label>
          <input v-model="form.note" class="pd-input" placeholder="什么时候用这条片段…" />
        </div>
        <div class="pd-form-actions">
          <button class="pd-btn" @click="formOpen = false">取消</button>
          <button class="pd-btn primary" :disabled="saving || !canSubmit" @click="submit">
            {{ editingId ? '保存修改' : '保存' }}
          </button>
        </div>
      </div>
    </div>

    <div v-if="list.length" class="pd-doc-grid">
      <div v-for="a in list" :key="a.id" class="pd-doc-card">
        <div class="pd-doc-top">
          <div class="pd-doc-ico"><UIcon name="i-heroicons-document-text" :size="18" /></div>
          <div style="min-width: 0">
            <div class="pd-doc-title">{{ a.label }}</div>
            <div class="pd-doc-linked">
              {{ categoryLabel(a.category) }}
              <span v-if="a.useCount"> · 已用 {{ a.useCount }} 次</span>
            </div>
          </div>
        </div>
        <div v-if="a.content" class="pd-doc-desc" style="white-space: pre-wrap; word-break: break-word">
          {{ a.content }}
        </div>
        <div v-else class="pd-doc-desc" style="color: var(--ds-text-3)">（空正文）</div>
        <div v-if="a.note" class="pd-doc-desc">{{ a.note }}</div>
        <div class="pd-doc-foot">
          <span class="pd-due">{{ formatDateTime(a.updatedAt) }}</span>
          <button class="pd-btn ghost sm" style="margin-left: auto" @click="copyContent(a)">复制</button>
          <button class="pd-btn ghost sm" @click="startEdit(a)">编辑</button>
          <button class="pd-btn ghost sm danger" @click="remove(a)">删除</button>
        </div>
      </div>
    </div>
    <div v-else class="pd-empty">
      {{ query || filter !== 'all' ? '没有匹配的片段。' : '资料库暂无片段。' }}
      <div class="sub">存「角色 / 规则 / 格式 / 上下文」，写提示词时输入 @ 直接引入正文。</div>
    </div>
  </div>
</template>
