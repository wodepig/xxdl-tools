<script setup lang="ts">
/** 项目详情「资料库」Tab：按分类筛选，支持快速登记资料索引 */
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
const formOpen = ref(false)
const saving = ref(false)
const form = reactive({
  label: '',
  category: 'other' as AssetCategory,
  refPath: '',
  note: '',
  tags: ''
})

const categoryOptions = computed(() => {
  const fromDict = props.dicts.filter((d) => d.type === 'asset_category')
  if (fromDict.length) return fromDict.map((d) => ({ value: d.code as AssetCategory, label: d.label }))
  return ASSET_CATEGORIES.map((c) => ({ value: c, label: ASSET_CATEGORY_LABELS[c] }))
})
const filters = computed(() => [
  { value: 'all' as const, label: '全部' },
  ...categoryOptions.value.map((c) => ({ value: c.value, label: c.label }))
])
const list = computed(() =>
  filter.value === 'all' ? props.assets : props.assets.filter((a) => a.category === filter.value)
)
function categoryLabel(c: AssetCategory): string {
  return categoryOptions.value.find((o) => o.value === c)?.label ?? c
}

function openCreate(): void {
  form.label = ''
  form.category = 'other'
  form.refPath = ''
  form.note = ''
  form.tags = ''
  formOpen.value = true
}

async function submit(): Promise<void> {
  const label = form.label.trim()
  const refPath = form.refPath.trim()
  if (!label || !refPath || saving.value) return
  saving.value = true
  try {
    const tags = form.tags
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 30)
    const res = await ipcClient.project.createAsset({
      projectId: props.projectId,
      label,
      category: form.category,
      refPath,
      refLineStart: null,
      refLineEnd: null,
      note: form.note,
      tags,
      sortOrder: 0
    })
    if (res.ok) {
      notify('资料已登记')
      formOpen.value = false
      emit('changed')
    } else {
      notify(res.error ?? '登记失败', 'error')
    }
  } finally {
    saving.value = false
  }
}

async function remove(a: ProjectAsset): Promise<void> {
  const res = await ipcClient.project.deleteAsset(a.id)
  if (res.ok) {
    notify('资料已移入回收站')
    emit('changed')
  } else {
    notify(res.error ?? '删除失败', 'error')
  }
}
</script>

<template>
  <div>
    <div class="pd-filters">
      <button
        v-for="f in filters"
        :key="f.value"
        class="pd-chip"
        :class="{ active: filter === f.value }"
        @click="filter = f.value"
      >
        {{ f.label }}
      </button>
      <button class="pd-btn primary" style="margin-left: auto" @click="openCreate">
        <UIcon name="i-heroicons-plus" :size="14" />登记资料
      </button>
    </div>

    <div v-if="formOpen" class="pd-card pd-form-card">
      <div class="pd-card-head">
        <h3>登记资料索引</h3>
        <button class="pd-btn ghost sm" @click="formOpen = false">取消</button>
      </div>
      <div class="pd-card-body">
        <div class="pd-form-row" style="margin-bottom: 12px">
          <div class="pd-field">
            <label>名称 *</label>
            <input v-model="form.label" class="pd-input" placeholder="资料名称" />
          </div>
          <div class="pd-field">
            <label>分类</label>
            <select v-model="form.category" class="pd-select">
              <option v-for="o in categoryOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
          </div>
        </div>
        <div class="pd-field" style="margin-bottom: 12px">
          <label>位置索引 *（例如 //server/.../Service.ts#L1401）</label>
          <input v-model="form.refPath" class="pd-input" placeholder="路径 / 链接 / 行号" />
        </div>
        <div class="pd-field" style="margin-bottom: 12px">
          <label>备注</label>
          <input v-model="form.note" class="pd-input" placeholder="补充说明" />
        </div>
        <div class="pd-field" style="margin-bottom: 12px">
          <label>标签（逗号分隔）</label>
          <input v-model="form.tags" class="pd-input" placeholder="设计, 参考" />
        </div>
        <div class="pd-form-actions">
          <button class="pd-btn" @click="formOpen = false">取消</button>
          <button class="pd-btn primary" :disabled="saving || !form.label.trim() || !form.refPath.trim()" @click="submit">
            保存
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
            <div class="pd-doc-linked">{{ categoryLabel(a.category) }}<span v-if="a.tags.length"> · {{ a.tags.join(' / ') }}</span></div>
          </div>
        </div>
        <div class="pd-doc-desc pd-mono" style="word-break: break-all">{{ a.refPath }}</div>
        <div v-if="a.note" class="pd-doc-desc">{{ a.note }}</div>
        <div class="pd-doc-foot">
          <span class="pd-due">{{ formatDateTime(a.createdAt) }}</span>
          <button class="pd-btn ghost sm" style="margin-left: auto" @click="remove(a)">删除</button>
        </div>
      </div>
    </div>
    <div v-else class="pd-empty">
      资料库暂无资料。
      <div class="sub">登记文档、笔记、代码位置或外部链接，供主提示词 @ 提及时引用。</div>
    </div>
  </div>
</template>
