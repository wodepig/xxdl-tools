<script setup lang="ts">
/**
 * 快捷短语双向打通（P1）：工具栏按钮形式，不做 @ 候选、不自动组装。
 *  - insert：从快捷短语库挑一条，把纯文本插到主提示词光标处。
 *  - save：把当前主提示词（或选中的片段）存成一条新的快捷短语。
 */
import { computed, ref, watch } from 'vue'
import { ipcClient } from '../../ipc/client'
import { useToast } from '../../composables/useToast'
import ProjectModal from './ProjectModal.vue'
import type { QuickPhraseGroupSummary, QuickPhraseItem } from '../../../../shared/types/quick-phrase'

const props = defineProps<{
  open: boolean
  mode: 'insert' | 'save'
  /** save 模式的默认内容 */
  sourceText: string
}>()
const emit = defineEmits<{ close: []; insert: [text: string] }>()
const { notify } = useToast()

type Group = Pick<QuickPhraseGroupSummary, 'id' | 'name' | 'itemCount'>

const groups = ref<Group[]>([])

/** 分组下拉选项：带条目数，供自研下拉使用 */
const groupOptionsWithCount = computed(() =>
  groups.value.map((g) => ({ value: g.id, label: `${g.name} (${g.itemCount})` }))
)

/** 保存目标分组：空值代表新建分组 */
const saveGroupOptions = computed(() => [
  { value: '', label: '＋ 新建分组（在下方填写名称）' },
  ...groups.value.map((g) => ({ value: g.id, label: g.name }))
])
const activeGroupId = ref('')
const items = ref<QuickPhraseItem[]>([])
const loading = ref(false)
const loadError = ref('')

const saveForm = ref({ groupId: '', newGroupName: '', title: '', content: '' })

async function loadGroups(): Promise<void> {
  loading.value = true
  loadError.value = ''
  try {
    const res = await ipcClient.quickPhrase.listGroups()
    if (!res.ok) {
      loadError.value = res.error || '快捷短语库尚未初始化，请先在「快捷短语批量管理」工具中初始化数据目录'
      groups.value = []
      return
    }
    groups.value = res.groups.map((g) => ({ id: g.id, name: g.name, itemCount: g.itemCount }))
    if (props.mode === 'insert' && groups.value.length && !activeGroupId.value) {
      await selectGroup(groups.value[0].id)
    }
    if (props.mode === 'save') {
      if (!saveForm.value.groupId && groups.value.length) {
        saveForm.value.groupId = groups.value[0].id
      }
      saveForm.value.content = props.sourceText
      saveForm.value.title = props.sourceText.slice(0, 40).replace(/\s+/g, ' ').trim()
    }
  } catch (e) {
    loadError.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}

async function selectGroup(id: string): Promise<void> {
  activeGroupId.value = id
  items.value = []
  const res = await ipcClient.quickPhrase.loadGroup(id)
  if (res.ok) items.value = res.groupFile.items.slice().sort((a, b) => a.sortOrder - b.sortOrder)
  else notify(res.error || '读取分组失败', 'error')
}

function doInsert(item: QuickPhraseItem): void {
  emit('insert', item.content)
  emit('close')
}

async function submitSave(): Promise<void> {
  const title = saveForm.value.title.trim()
  const content = saveForm.value.content
  if (!title || !content.trim()) {
    notify('请填写标题和内容', 'error')
    return
  }
  let groupId = saveForm.value.groupId
  try {
    if (!groupId) {
      const name = saveForm.value.newGroupName.trim()
      if (!name) {
        notify('请选择或新建一个分组', 'error')
        return
      }
      const created = await ipcClient.quickPhrase.createGroup(name)
      if (!created.ok) {
        notify(created.error || '新建分组失败', 'error')
        return
      }
      groupId = created.group.groupFile.group.id
    }
    const res = await ipcClient.quickPhrase.saveGroup(groupId, {
      type: 'create',
      draft: { title, content, tags: [], pinned: false, favorite: false }
    })
    if (res.ok) {
      notify('已存为快捷短语')
      emit('close')
    } else notify(res.error || '保存失败', 'error')
  } catch (e) {
    notify(e instanceof Error ? e.message : String(e), 'error')
  }
}

watch(
  () => [props.open, props.mode] as const,
  () => {
    if (!props.open) return
    activeGroupId.value = ''
    items.value = []
    loadError.value = ''
    void loadGroups()
  },
  { immediate: true }
)
</script>

<template>
  <ProjectModal
    :open="open"
    :title="mode === 'insert' ? '插入快捷短语' : '存为快捷短语'"
    :subtitle="
      mode === 'insert'
        ? '选择一条短语，其纯文本会插入到主提示词光标处，不做任何自动展开。'
        : '把当前主提示词内容保存为一条新的快捷短语，便于以后复用。'
    "
    width="640px"
    @close="emit('close')"
  >
    <div v-if="loading" class="text-[13px]" :style="{ color: 'var(--text-muted)' }">正在读取快捷短语库…</div>
    <div v-else-if="loadError" class="pf-empty !py-6 text-[12px]">{{ loadError }}</div>

    <!-- 插入模式 -->
    <div v-else-if="mode === 'insert'" class="space-y-4">
      <div>
        <label class="pf-label">分组</label>
        <AppSelect
          :model-value="activeGroupId"
          :options="groupOptionsWithCount"
          aria-label="快捷短语分组"
          @update:model-value="(v) => selectGroup(String(v))"
        />
      </div>
      <div v-if="!groups.length" class="pf-empty !py-6 text-[12px]">快捷短语库还没有分组。</div>
      <div v-else-if="!items.length" class="pf-empty !py-6 text-[12px]">该分组下暂无短语。</div>
      <div v-else class="max-h-[360px] space-y-2 overflow-y-auto pr-1">
        <button
          v-for="it in items"
          :key="it.id"
          class="pf-card pf-card-hover w-full p-3 text-left"
          @click="doInsert(it)"
        >
          <div class="flex items-center justify-between gap-2">
            <span class="truncate text-[13px] font-medium">{{ it.title }}</span>
            <span class="pf-chip shrink-0">插入</span>
          </div>
          <p class="mt-1 line-clamp-2 text-[11px] leading-relaxed" :style="{ color: 'var(--text-muted)' }">
            {{ it.content }}
          </p>
        </button>
      </div>
    </div>

    <!-- 存为模式 -->
    <div v-else class="space-y-4">
      <div>
        <label class="pf-label">目标分组</label>
        <AppSelect v-model="saveForm.groupId" :options="saveGroupOptions" />
      </div>
      <div v-if="!saveForm.groupId">
        <label class="pf-label">新分组名称</label>
        <input v-model="saveForm.newGroupName" class="pf-input" placeholder="例如：项目提示词" maxlength="100" />
      </div>
      <div>
        <label class="pf-label">短语标题 *</label>
        <input v-model="saveForm.title" class="pf-input" maxlength="200" />
      </div>
      <div>
        <label class="pf-label">内容 *</label>
        <textarea v-model="saveForm.content" class="pf-textarea" rows="8" />
      </div>
    </div>

    <template #footer>
      <UButton color="neutral" variant="outline" size="sm" @click="emit('close')">取消</UButton>
      <UButton v-if="mode === 'save'" size="sm" @click="submitSave">保存为短语</UButton>
    </template>
  </ProjectModal>
</template>
