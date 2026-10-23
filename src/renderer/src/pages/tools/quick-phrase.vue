<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import type {
  QuickPhraseGroupSummary,
  QuickPhraseLoadedGroup,
  QuickPhraseItem,
  QuickPhraseItemStats,
  QuickPhraseSearchResult,
  QuickPhraseSortMode,
  QuickPhraseSearchScope,
  QuickPhraseImportPreview,
  QuickPhraseConflictStrategy,
  QuickPhraseExportScope,
  QuickPhraseExportFormat,
  QuickPhraseStatsDelta,
  QuickPhraseHotkeyView,
  QuickPhraseHotkeyFiredPayload
} from '../../../../shared/types/quick-phrase'
import { QUICK_PHRASE_IPC } from '../../../../shared/types/quick-phrase'
import { ipcClient } from '../../ipc/client'
import HotkeyManager from '../../components/tools/quick-phrase/HotkeyManager.vue'
import {
  buildTemplateContext,
  renderTemplate,
  TEMPLATE_VARS,
  hasClipboardPlaceholder
} from '../../utils/quick-phrase-template'
import type { TemplateContext } from '../../utils/quick-phrase-template'

const ACCENT = '#6366f1'

// ——— 状态 ———
const dataDir = ref('')
const ready = ref(false)
const showInit = ref(false)
const initDir = ref('')

const groups = ref<QuickPhraseGroupSummary[]>([])
const warnings = ref<string[]>([])
const activeGroupId = ref('')
const loaded = ref<QuickPhraseLoadedGroup | null>(null)
const loading = ref(false)

const searchQuery = ref('')
const searchScope = ref<QuickPhraseSearchScope>('group')
const sortMode = ref<QuickPhraseSortMode>('manual')
const favoriteOnly = ref(false)

const globalResults = ref<QuickPhraseSearchResult[]>([])
const globalTotal = ref(0)
const globalTruncated = ref(false)
const globalLoading = ref(false)

const batchMode = ref(false)
const selectedIds = ref<Set<string>>(new Set())

const draggingId = ref('')
const dragOverId = ref('')
const highlightedId = ref('')
const copiedKey = ref('')
/** 手动展开长内容的短语 id */
const expandedIds = ref<Set<string>>(new Set())

const toast = ref<{ message: string; type: 'success' | 'error' } | null>(null)
let toastTimer: ReturnType<typeof setTimeout> | null = null

// ——— 弹窗 ———
const showGroupDialog = ref(false)
const groupDialogMode = ref<'create' | 'rename'>('create')
const groupNameInput = ref('')
const renamingGroupId = ref('')

const showItemDialog = ref(false)
const itemDialogMode = ref<'create' | 'edit'>('create')
const formTitle = ref('')
const formContent = ref('')
const formTags = ref('')
const formPinned = ref(false)
const formFavorite = ref(false)
const editingItemId = ref('')

const showCopyDialog = ref(false)
const copySource = ref<QuickPhraseItem | null>(null)
const copyContent = ref('')
const copySaveBack = ref(false)
const copyPreview = ref('')
const copyCtx = ref<TemplateContext | null>(null)

const showDeleteGroup = ref(false)
const pendingDeleteGroup = ref<QuickPhraseGroupSummary | null>(null)
const showDeleteItems = ref(false)
const pendingDeleteIds = ref<string[]>([])

const showMoveDialog = ref(false)
const moveTargetId = ref('')

const showImportDialog = ref(false)
const importPreview = ref<QuickPhraseImportPreview | null>(null)
const importStrategy = ref<QuickPhraseConflictStrategy>('rename')

const showExportDialog = ref(false)
const exportScope = ref<QuickPhraseExportScope>('group')
const exportFormat = ref<QuickPhraseExportFormat>('json')

// ——— 全局快捷键 ———
const showHotkeyManager = ref(false)
/** 应用内快捷键的匹配表；主进程那边的全局注册以这份为准的副本 */
const hotkeyBindings = ref<QuickPhraseHotkeyView[]>([])
/** 打开管理弹窗时预选的短语 */
const hotkeyTargetItemId = ref('')

/** 当前分组内 itemId → 按键展示串，用于在列表上直接标出已绑定的键 */
const hotkeyLabelByItemId = computed(() => {
  const m = new Map<string, string>()
  for (const b of hotkeyBindings.value) {
    if (b.groupId === activeGroupId.value) m.set(b.itemId, b.label)
  }
  return m
})

// ——— 通用提示 ———
function notify(message: string, type: 'success' | 'error' = 'success'): void {
  toast.value = { message, type }
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (toast.value = null), 2500)
}

function formatTime(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return '—'
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function shortDir(dir: string): string {
  if (!dir) return '未选择'
  return dir.length > 42 ? `…${dir.slice(-40)}` : dir
}

// ——— 初始化 ———
async function loadInitState(): Promise<void> {
  const res = await ipcClient.quickPhrase.getInitState()
  if (!res.ok) {
    notify(res.error || '读取目录状态失败', 'error')
    return
  }
  dataDir.value = res.state.dataDir
  ready.value = res.state.configured
  if (!res.state.configured) {
    initDir.value = res.state.defaultDataDir
    showInit.value = true
  } else {
    await refreshGroups()
  }
}

async function browseInitDir(): Promise<void> {
  const picked = await ipcClient.quickPhrase.selectDataDir({ defaultPath: initDir.value })
  if (picked) initDir.value = picked
}

async function confirmInit(): Promise<void> {
  const res = await ipcClient.quickPhrase.initialize(initDir.value)
  if (!res.ok) {
    notify(res.error || '设置数据目录失败', 'error')
    return
  }
  dataDir.value = res.state.dataDir
  ready.value = true
  showInit.value = false
  notify('数据目录已就绪')
  await refreshGroups()
}

async function switchDataDir(): Promise<void> {
  const picked = await ipcClient.quickPhrase.selectDataDir({ defaultPath: dataDir.value })
  if (!picked) return
  const res = await ipcClient.quickPhrase.initialize(picked)
  if (!res.ok) {
    notify(res.error || '切换数据目录失败', 'error')
    return
  }
  dataDir.value = res.state.dataDir
  activeGroupId.value = ''
  loaded.value = null
  notify('已切换数据目录')
  await refreshGroups()
}

// ——— 分组 ———
async function refreshGroups(): Promise<void> {
  const res = await ipcClient.quickPhrase.listGroups()
  if (!res.ok) {
    notify(res.error || '读取分组失败', 'error')
    return
  }
  groups.value = res.groups
  warnings.value = res.warnings
  if (!activeGroupId.value && res.groups.length > 0) {
    await selectGroup(res.groups[0]!.id)
  } else if (activeGroupId.value && !res.groups.some((g) => g.id === activeGroupId.value)) {
    // 当前分组已被删除
    activeGroupId.value = ''
    loaded.value = null
    if (res.groups.length > 0) await selectGroup(res.groups[0]!.id)
  }
}

async function selectGroup(groupId: string): Promise<void> {
  if (!groupId) return
  await flushStats()
  activeGroupId.value = groupId
  selectedIds.value = new Set()
  loading.value = true
  const res = await ipcClient.quickPhrase.loadGroup(groupId)
  loading.value = false
  if (!res.ok) {
    notify(res.error || '加载分组失败', 'error')
    loaded.value = null
    return
  }
  loaded.value = { groupFile: res.groupFile, metaFile: res.metaFile }
  persist()
}

function openCreateGroup(): void {
  groupDialogMode.value = 'create'
  groupNameInput.value = ''
  renamingGroupId.value = ''
  showGroupDialog.value = true
}

function openRenameGroup(g: QuickPhraseGroupSummary): void {
  groupDialogMode.value = 'rename'
  groupNameInput.value = g.name
  renamingGroupId.value = g.id
  showGroupDialog.value = true
}

async function submitGroupDialog(): Promise<void> {
  const name = groupNameInput.value.trim()
  if (!name) {
    notify('请输入分组名称', 'error')
    return
  }
  if (groupDialogMode.value === 'create') {
    const res = await ipcClient.quickPhrase.createGroup(name)
    if (!res.ok) {
      notify(res.error || '新建分组失败', 'error')
      return
    }
    showGroupDialog.value = false
    notify('分组已创建')
    activeGroupId.value = res.group.groupFile.group.id
    await refreshGroups()
    loaded.value = res.group
  } else {
    const res = await ipcClient.quickPhrase.renameGroup(renamingGroupId.value, name)
    if (!res.ok) {
      notify(res.error || '重命名失败', 'error')
      return
    }
    showGroupDialog.value = false
    notify('分组已重命名')
    await refreshGroups()
    if (activeGroupId.value === renamingGroupId.value) loaded.value = res.group
  }
}

function askDeleteGroup(g: QuickPhraseGroupSummary): void {
  pendingDeleteGroup.value = g
  showDeleteGroup.value = true
}

async function confirmDeleteGroup(): Promise<void> {
  const g = pendingDeleteGroup.value
  if (!g) return
  const res = await ipcClient.quickPhrase.deleteGroup(g.id)
  showDeleteGroup.value = false
  pendingDeleteGroup.value = null
  if (!res.ok) {
    notify(res.error || '删除分组失败', 'error')
    return
  }
  notify('分组已删除')
  if (activeGroupId.value === g.id) {
    activeGroupId.value = ''
    loaded.value = null
  }
  await refreshGroups()
}

// ——— 统计上报（增量累积 + 防抖 flush）———
const pendingStats = new Map<string, QuickPhraseStatsDelta>()
let statsTimer: ReturnType<typeof setTimeout> | null = null

function queueStats(delta: QuickPhraseStatsDelta): void {
  const key = `${delta.groupId}:${delta.itemId}`
  const old = pendingStats.get(key)
  pendingStats.set(key, {
    groupId: delta.groupId,
    itemId: delta.itemId,
    copyDelta: (old?.copyDelta ?? 0) + (delta.copyDelta ?? 0),
    editDelta: (old?.editDelta ?? 0) + (delta.editDelta ?? 0),
    lastCopiedAt: delta.lastCopiedAt ?? old?.lastCopiedAt,
    lastEditedAt: delta.lastEditedAt ?? old?.lastEditedAt
  })
  if (pendingStats.size >= 20) {
    void flushStats()
    return
  }
  if (statsTimer) clearTimeout(statsTimer)
  statsTimer = setTimeout(() => void flushStats(), 750)
}

async function flushStats(): Promise<void> {
  if (statsTimer) {
    clearTimeout(statsTimer)
    statsTimer = null
  }
  if (pendingStats.size === 0) return
  const batch = [...pendingStats.values()]
  pendingStats.clear()
  const res = await ipcClient.quickPhrase.reportStats(batch)
  if (!res.ok) {
    // 失败则合并回队列，等下次重试
    for (const d of batch) queueStats(d)
    return
  }
  // 回写本地内存里的统计，热度排序不用重新加载
  if (loaded.value) {
    for (const d of batch) {
      const cur = loaded.value.metaFile.statsById[d.itemId]
      if (!cur) continue
      cur.copyCount += d.copyDelta ?? 0
      cur.editCount += d.editDelta ?? 0
      if (d.lastCopiedAt) {
        cur.lastCopiedAt = d.lastCopiedAt
        cur.lastUsedAt = d.lastCopiedAt
      }
      if (d.lastEditedAt) cur.lastEditedAt = d.lastEditedAt
    }
  }
}

// ——— 复制 ———
function statsOf(itemId: string): QuickPhraseItemStats {
  return (
    loaded.value?.metaFile.statsById[itemId] ?? {
      editCount: 0,
      copyCount: 0,
      lastEditedAt: null,
      lastCopiedAt: null,
      lastUsedAt: null
    }
  )
}

async function copyItem(item: QuickPhraseItem): Promise<void> {
  if (!activeGroupId.value) return
  const ctx = await buildTemplateContext(item.content)
  const text = renderTemplate(item.content, ctx)
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    notify('复制失败', 'error')
    return
  }
  copiedKey.value = `${activeGroupId.value}:${item.id}`
  setTimeout(() => {
    if (copiedKey.value === `${activeGroupId.value}:${item.id}`) copiedKey.value = ''
  }, 1500)
  queueStats({
    groupId: activeGroupId.value,
    itemId: item.id,
    copyDelta: 1,
    lastCopiedAt: new Date().toISOString()
  })
  if (ctx.clipboardError) notify(ctx.clipboardError, 'error')
  else notify('已复制到剪贴板')
}

function openCopyDialog(item: QuickPhraseItem): void {
  copySource.value = item
  copyContent.value = item.content
  copySaveBack.value = false
  showCopyDialog.value = true
  void refreshCopyContext()
}

async function refreshCopyContext(): Promise<void> {
  const ctx = await buildTemplateContext(copyContent.value)
  copyCtx.value = ctx
  copyPreview.value = renderTemplate(copyContent.value, ctx)
}

let previewTimer: ReturnType<typeof setTimeout> | null = null
watch(copyContent, () => {
  if (previewTimer) clearTimeout(previewTimer)
  previewTimer = setTimeout(() => {
    if (!copyCtx.value || hasClipboardPlaceholder(copyContent.value)) {
      void refreshCopyContext()
    } else {
      // 没有 {clipboard} 时复用已有上下文，避免反复申请读剪贴板
      copyPreview.value = renderTemplate(copyContent.value, {
        ...copyCtx.value,
        now: new Date()
      })
    }
  }, 250)
})

async function confirmCopy(): Promise<void> {
  const item = copySource.value
  if (!item || !activeGroupId.value) return
  // 复制前一定重新解析一次，保证时间/剪贴板是最新的
  const ctx = await buildTemplateContext(copyContent.value)
  const text = renderTemplate(copyContent.value, ctx)
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    notify('复制失败', 'error')
    return
  }
  queueStats({
    groupId: activeGroupId.value,
    itemId: item.id,
    copyDelta: 1,
    lastCopiedAt: new Date().toISOString()
  })

  if (copySaveBack.value && copyContent.value !== item.content) {
    const res = await ipcClient.quickPhrase.saveGroup(activeGroupId.value, {
      type: 'update',
      itemId: item.id,
      patch: { content: copyContent.value }
    })
    if (!res.ok) {
      notify(res.error || '保存失败，但已复制', 'error')
    } else {
      loaded.value = res.group
      queueStats({
        groupId: activeGroupId.value,
        itemId: item.id,
        editDelta: 1,
        lastEditedAt: new Date().toISOString()
      })
      await refreshGroups()
    }
  }
  showCopyDialog.value = false
  if (ctx.clipboardError) notify(ctx.clipboardError, 'error')
  else notify('已复制到剪贴板')
}

function insertVar(token: string): void {
  copyContent.value += token
}

// ——— 条目 CRUD ———
function openCreateItem(): void {
  if (!activeGroupId.value) {
    notify('请先选择分组', 'error')
    return
  }
  itemDialogMode.value = 'create'
  formTitle.value = ''
  formContent.value = ''
  formTags.value = ''
  formPinned.value = false
  formFavorite.value = false
  editingItemId.value = ''
  showItemDialog.value = true
}

function openEditItem(item: QuickPhraseItem): void {
  itemDialogMode.value = 'edit'
  formTitle.value = item.title
  formContent.value = item.content
  formTags.value = item.tags.join(', ')
  formPinned.value = item.pinned
  formFavorite.value = item.favorite
  editingItemId.value = item.id
  showItemDialog.value = true
}

function parseTags(raw: string): string[] {
  return raw
    .split(/[,，]/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
    .slice(0, 10)
}

async function submitItemDialog(): Promise<void> {
  const content = formContent.value
  if (!content.trim()) {
    notify('短语内容不能为空', 'error')
    return
  }
  const draft = {
    title: formTitle.value.trim(),
    content,
    tags: parseTags(formTags.value),
    pinned: formPinned.value,
    favorite: formFavorite.value
  }
  const res =
    itemDialogMode.value === 'create'
      ? await ipcClient.quickPhrase.saveGroup(activeGroupId.value, { type: 'create', draft })
      : await ipcClient.quickPhrase.saveGroup(activeGroupId.value, {
          type: 'update',
          itemId: editingItemId.value,
          patch: draft
        })
  if (!res.ok) {
    notify(res.error || '保存失败', 'error')
    return
  }
  loaded.value = res.group
  showItemDialog.value = false
  if (itemDialogMode.value === 'edit') {
    queueStats({
      groupId: activeGroupId.value,
      itemId: editingItemId.value,
      editDelta: 1,
      lastEditedAt: new Date().toISOString()
    })
  }
  notify(itemDialogMode.value === 'create' ? '短语已添加' : '短语已更新')
  await refreshGroups()
}

async function toggleFlag(item: QuickPhraseItem, field: 'pinned' | 'favorite'): Promise<void> {
  if (!activeGroupId.value) return
  const res = await ipcClient.quickPhrase.saveGroup(activeGroupId.value, {
    type: 'set-flags',
    itemIds: [item.id],
    [field]: !item[field]
  })
  if (!res.ok) {
    notify(res.error || '操作失败', 'error')
    return
  }
  loaded.value = res.group
  await refreshGroups()
}

function askDeleteItems(ids: string[]): void {
  if (ids.length === 0) {
    notify('请先选择要删除的短语', 'error')
    return
  }
  pendingDeleteIds.value = ids
  showDeleteItems.value = true
}

async function confirmDeleteItems(): Promise<void> {
  const ids = pendingDeleteIds.value
  if (!activeGroupId.value || ids.length === 0) return
  await flushStats()
  const res = await ipcClient.quickPhrase.saveGroup(activeGroupId.value, {
    type: 'delete',
    itemIds: ids
  })
  showDeleteItems.value = false
  pendingDeleteIds.value = []
  if (!res.ok) {
    notify(res.error || '删除失败', 'error')
    return
  }
  loaded.value = res.group
  selectedIds.value = new Set()
  notify(`已删除 ${ids.length} 条短语`)
  await refreshGroups()
}

// ——— 批量 ———
function toggleSelect(id: string): void {
  const next = new Set(selectedIds.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selectedIds.value = next
}

function toggleSelectAll(): void {
  if (selectedIds.value.size > 0) selectedIds.value = new Set()
  else selectedIds.value = new Set(visibleItems.value.map((i) => i.id))
}

function openMoveDialog(): void {
  if (selectedIds.value.size === 0) {
    notify('请先选择要移动的短语', 'error')
    return
  }
  moveTargetId.value = groups.value.find((g) => g.id !== activeGroupId.value)?.id ?? ''
  showMoveDialog.value = true
}

async function confirmMove(): Promise<void> {
  const ids = [...selectedIds.value]
  if (!moveTargetId.value || ids.length === 0) return
  await flushStats()
  const res = await ipcClient.quickPhrase.moveItems(activeGroupId.value, moveTargetId.value, ids)
  showMoveDialog.value = false
  if (!res.ok) {
    notify(res.error || '移动失败', 'error')
    return
  }
  loaded.value = res.source
  selectedIds.value = new Set()
  batchMode.value = false
  notify(`已移动 ${ids.length} 条短语`)
  await refreshGroups()
}

// ——— 拖拽排序 ———
const dragEnabled = computed(
  () =>
    searchScope.value === 'group' &&
    sortMode.value === 'manual' &&
    !searchQuery.value.trim() &&
    !favoriteOnly.value &&
    !batchMode.value
)

function onDragStart(e: DragEvent, id: string): void {
  if (!dragEnabled.value) return
  draggingId.value = id
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', id)
  }
}

function onDragOver(e: DragEvent, id: string): void {
  if (!draggingId.value) return
  e.preventDefault()
  dragOverId.value = id
}

function onDragEnd(): void {
  draggingId.value = ''
  dragOverId.value = ''
}

async function onDrop(targetId: string): Promise<void> {
  const sourceId = draggingId.value
  onDragEnd()
  if (!sourceId || sourceId === targetId || !loaded.value) return
  const arr = [...loaded.value.groupFile.items].sort((a, b) => a.sortOrder - b.sortOrder)
  const src = arr.find((i) => i.id === sourceId)
  const dst = arr.find((i) => i.id === targetId)
  if (!src || !dst) return
  if (src.pinned !== dst.pinned) {
    notify('置顶与普通短语不能跨区拖动', 'error')
    return
  }
  const from = arr.findIndex((i) => i.id === sourceId)
  const to = arr.findIndex((i) => i.id === targetId)
  const [moved] = arr.splice(from, 1)
  if (!moved) return
  arr.splice(to, 0, moved)

  const res = await ipcClient.quickPhrase.saveGroup(activeGroupId.value, {
    type: 'reorder',
    orderedIds: arr.map((i) => i.id)
  })
  if (!res.ok) {
    notify(res.error || '排序保存失败', 'error')
    return
  }
  loaded.value = res.group
}

// ——— 列表与搜索 ———
const items = computed<QuickPhraseItem[]>(() => loaded.value?.groupFile.items ?? [])

const visibleItems = computed<QuickPhraseItem[]>(() => {
  const kw = searchQuery.value.trim().toLowerCase()
  let list = items.value
  if (favoriteOnly.value) list = list.filter((i) => i.favorite)
  if (kw) {
    list = list.filter(
      (i) =>
        i.title.toLowerCase().includes(kw) ||
        i.content.toLowerCase().includes(kw) ||
        i.tags.some((t) => t.toLowerCase().includes(kw))
    )
  }
  const arr = [...list]
  arr.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
    switch (sortMode.value) {
      case 'hot':
        if (statsOf(a.id).copyCount !== statsOf(b.id).copyCount) {
          return statsOf(b.id).copyCount - statsOf(a.id).copyCount
        }
        return (statsOf(b.id).lastUsedAt ?? '').localeCompare(statsOf(a.id).lastUsedAt ?? '')
      case 'updated-desc':
        return b.updatedAt.localeCompare(a.updatedAt)
      case 'created-desc':
        return b.createdAt.localeCompare(a.createdAt)
      case 'title-asc':
        return (a.title || a.content).localeCompare(b.title || b.content, 'zh-Hans-CN')
      default:
        return a.sortOrder - b.sortOrder
    }
  })
  return arr
})

let globalTimer: ReturnType<typeof setTimeout> | null = null
let globalSeq = 0

function scheduleGlobalSearch(): void {
  if (globalTimer) clearTimeout(globalTimer)
  const kw = searchQuery.value.trim()
  if (!kw) {
    globalResults.value = []
    globalLoading.value = false
    return
  }
  globalLoading.value = true
  const seq = ++globalSeq
  globalTimer = setTimeout(async () => {
    const res = await ipcClient.quickPhrase.globalSearch({
      query: kw,
      favoriteOnly: favoriteOnly.value,
      limit: 300
    })
    if (seq !== globalSeq) return
    globalLoading.value = false
    if (!res.ok) {
      notify(res.error || '搜索失败', 'error')
      return
    }
    globalResults.value = res.results
    globalTotal.value = res.total
    globalTruncated.value = res.truncated
  }, 250)
}

watch([searchQuery, searchScope, favoriteOnly], () => {
  if (searchScope.value === 'global') scheduleGlobalSearch()
  else globalResults.value = []
})

async function jumpToResult(r: QuickPhraseSearchResult): Promise<void> {
  await selectGroup(r.groupId)
  searchScope.value = 'group'
  searchQuery.value = ''
  highlightedId.value = r.item.id
  await nextTick()
  document
    .querySelector(`[data-item-id="${r.item.id}"]`)
    ?.scrollIntoView({ block: 'center' })
  setTimeout(() => {
    if (highlightedId.value === r.item.id) highlightedId.value = ''
  }, 2000)
}

/** 把文本按关键词拆成命中/非命中片段（不用 v-html，避免注入） */
function segments(text: string): { text: string; hit: boolean }[] {
  const kw = searchQuery.value.trim().toLowerCase()
  if (!kw) return [{ text, hit: false }]
  const lower = text.toLowerCase()
  const out: { text: string; hit: boolean }[] = []
  let idx = 0
  while (idx < text.length) {
    const found = lower.indexOf(kw, idx)
    if (found < 0) {
      out.push({ text: text.slice(idx), hit: false })
      break
    }
    if (found > idx) out.push({ text: text.slice(idx, found), hit: false })
    out.push({ text: text.slice(found, found + kw.length), hit: true })
    idx = found + kw.length
  }
  return out
}

function excerpt(text: string, max = 120): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max)}…` : flat
}

/** 某条短语是否刚复制过（用于按钮变成「已复制」） */
function isCopied(item: QuickPhraseItem): boolean {
  return copiedKey.value === `${activeGroupId.value}:${item.id}`
}

/** 内容够长或带换行时才给「展开 / 收起」 */
function isLongContent(item: QuickPhraseItem): boolean {
  return item.content.length > 90 || item.content.includes('\n')
}

function toggleExpand(id: string): void {
  const next = new Set(expandedIds.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  expandedIds.value = next
}

/** 双击短语内容快速复制（批量模式下不触发，避免误触） */
function onRowDblClick(item: QuickPhraseItem): void {
  if (batchMode.value) return
  void copyItem(item)
}

// ——— 导入导出 ———
async function startImport(): Promise<void> {
  const res = await ipcClient.quickPhrase.previewImport()
  if (!res.ok) {
    notify(res.error || '读取备份文件失败', 'error')
    return
  }
  if (res.canceled || !res.preview) return
  importPreview.value = res.preview
  importStrategy.value = 'rename'
  showImportDialog.value = true
}

async function confirmImport(): Promise<void> {
  const pv = importPreview.value
  if (!pv) return
  const res = await ipcClient.quickPhrase.importBackup(pv.token, importStrategy.value)
  showImportDialog.value = false
  importPreview.value = null
  if (!res.ok) {
    notify(res.error || '导入失败', 'error')
    return
  }
  notify(
    `导入完成：${res.importedGroups} 个分组 / ${res.importedItems} 条短语` +
      (res.skippedGroups ? `，跳过 ${res.skippedGroups}` : '')
  )
  await refreshGroups()
}

async function confirmExport(): Promise<void> {
  const res = await ipcClient.quickPhrase.exportBackup({
    scope: exportScope.value,
    format: exportFormat.value,
    groupId: activeGroupId.value
  })
  if (!res.ok) {
    notify(res.error || '导出失败', 'error')
    return
  }
  showExportDialog.value = false
  if (res.canceled) return
  notify(`已导出 ${res.groupCount ?? 0} 个分组 / ${res.itemCount ?? 0} 条短语`)
}

function openExportDialog(): void {
  exportScope.value = 'group'
  exportFormat.value = 'json'
  showExportDialog.value = true
}

watch(exportScope, (v) => {
  if (v === 'library') exportFormat.value = 'json'
})

async function openDataFolder(): Promise<void> {
  const res = await ipcClient.quickPhrase.openFolder()
  if (!res.ok) notify(res.error || '打开目录失败', 'error')
}

// ——— 配置持久化 ———
let persistTimer: ReturnType<typeof setTimeout> | null = null
function persist(): void {
  if (persistTimer) clearTimeout(persistTimer)
  persistTimer = setTimeout(() => {
    void ipcClient.quickPhrase.setConfig({
      lastSelectedGroupId: activeGroupId.value,
      searchScope: searchScope.value,
      sortMode: sortMode.value,
      favoriteOnly: favoriteOnly.value
    })
  }, 400)
}

watch([searchScope, sortMode, favoriteOnly], () => persist())

async function loadConfig(): Promise<void> {
  const cfg = await ipcClient.quickPhrase.getConfig()
  if (cfg.searchScope) searchScope.value = cfg.searchScope
  if (cfg.sortMode) sortMode.value = cfg.sortMode
  if (typeof cfg.favoriteOnly === 'boolean') favoriteOnly.value = cfg.favoriteOnly
}

// ——— 生命周期 ———
// ————————————————————————————————————————
// 快捷键
// ————————————————————————————————————————

/** 有弹窗打开时不响应应用内快捷键，避免和输入框抢按键 */
const anyModalOpen = computed(
  () =>
    showInit.value ||
    showGroupDialog.value ||
    showItemDialog.value ||
    showCopyDialog.value ||
    showDeleteGroup.value ||
    showDeleteItems.value ||
    showMoveDialog.value ||
    showImportDialog.value ||
    showExportDialog.value ||
    showHotkeyManager.value
)

async function refreshHotkeyBindings(): Promise<void> {
  const res = await ipcClient.quickPhrase.listHotkeys()
  if (res.ok) hotkeyBindings.value = res.bindings
}

function openHotkeyManager(): void {
  if (!activeGroupId.value) {
    notify('请先选择一个分组', 'error')
    return
  }
  hotkeyTargetItemId.value = ''
  showHotkeyManager.value = true
}

/** 从短语行内的按钮进来，直接预选该条 */
function openHotkeyFor(item: QuickPhraseItem): void {
  if (!activeGroupId.value) {
    notify('请先选择一个分组', 'error')
    return
  }
  hotkeyTargetItemId.value = item.id
  showHotkeyManager.value = true
}

/** 与 HotkeyManager 内保持一致的规则：只认 e.code，且必须带 Ctrl/Cmd 或 Alt */
function acceleratorFromEvent(e: KeyboardEvent): string | null {
  const code = e.code
  let key: string | null = null
  const digit = /^Digit(\d)$/.exec(code)
  const letter = /^Key([A-Z])$/.exec(code)
  const fn = /^F(\d{1,2})$/.exec(code)
  if (digit) key = digit[1]
  else if (letter) key = letter[1]
  else if (fn) key = code
  if (!key) return null
  if (!e.ctrlKey && !e.metaKey && !e.altKey) return null
  const out: string[] = []
  if (e.ctrlKey || e.metaKey) out.push('CommandOrControl')
  if (e.altKey) out.push('Alt')
  if (e.shiftKey) out.push('Shift')
  out.push(key)
  return out.join('+')
}

/** 应用内快捷键 */
function onWindowKeydown(e: KeyboardEvent): void {
  if (anyModalOpen.value || hotkeyBindings.value.length === 0) return
  const acc = acceleratorFromEvent(e)
  if (!acc) return
  const hit = hotkeyBindings.value.find((b) => b.enabled && b.exists && b.accelerator === acc)
  if (!hit) return
  // 全局快捷键在本窗口聚焦时同样会触发（globalShortcut 是系统级的），
  // 所以主进程已经注册成功的这里必须让路，否则会复制两次、计数 +2。
  // 只有注册失败（被别的程序占用）的才由页面兜底。
  if (hit.registered) return
  e.preventDefault()
  void copyByHotkey(hit)
}

async function copyByHotkey(view: QuickPhraseHotkeyView): Promise<void> {
  let item = loaded.value?.groupFile.group.id === view.groupId
    ? loaded.value.groupFile.items.find((i) => i.id === view.itemId)
    : undefined
  if (!item) {
    const res = await ipcClient.quickPhrase.loadGroup(view.groupId)
    if (!res.ok) {
      notify('短语加载失败', 'error')
      return
    }
    item = res.groupFile.items.find((i) => i.id === view.itemId)
  }
  if (!item) {
    notify('绑定的短语已被删除', 'error')
    return
  }
  const ctx = await buildTemplateContext(item.content)
  const text = renderTemplate(item.content, ctx)
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    notify('复制失败', 'error')
    return
  }
  queueStats({
    groupId: view.groupId,
    itemId: view.itemId,
    copyDelta: 1,
    lastCopiedAt: new Date().toISOString()
  })
  if (ctx.clipboardError) notify(ctx.clipboardError, 'error')
  else notify(`已复制「${item.title}」`)
}

/** 主进程全局快捷键触发后推回来的通知 */
function onHotkeyFiredPayload(...args: unknown[]): void {
  const p = args[1] as QuickPhraseHotkeyFiredPayload | undefined
  if (!p || typeof p !== 'object') return
  if (p.ok) notify(`已复制「${p.title}」(${p.label})`)
  else notify(`${p.label} 触发失败：${p.error || '未知错误'}`, 'error')
  void refreshHotkeyBindings()
}

/** 分组数据一变（增删改、切换分组）就同步一次绑定表，避免徽章残留 */
watch(loaded, () => {
  void refreshHotkeyBindings()
})

let unsubHotkeyFired: (() => void) | null = null

onMounted(async () => {
  await loadConfig()
  await loadInitState()
  await refreshHotkeyBindings()
  unsubHotkeyFired = ipcClient.on(QUICK_PHRASE_IPC.HOTKEY_FIRED, onHotkeyFiredPayload)
  window.addEventListener('keydown', onWindowKeydown)
})

onBeforeUnmount(() => {
  if (toastTimer) clearTimeout(toastTimer)
  if (statsTimer) clearTimeout(statsTimer)
  if (globalTimer) clearTimeout(globalTimer)
  if (previewTimer) clearTimeout(previewTimer)
  if (persistTimer) clearTimeout(persistTimer)
  if (unsubHotkeyFired) unsubHotkeyFired()
  window.removeEventListener('keydown', onWindowKeydown)
  void flushStats()
})
</script>

<style scoped>
.qp-input {
  width: 100%;
  border-radius: 0.5rem;
  border: 1px solid var(--border);
  background-color: var(--bg-base);
  color: var(--text-primary);
  padding: 0.5rem 0.75rem;
  font-size: 13px;
  outline: none;
}
.qp-input:focus {
  border-color: #6366f1;
}
.qp-label {
  display: block;
  margin-bottom: 0.25rem;
  font-size: 12px;
  color: var(--text-muted);
}
.qp-kbd {
  border-radius: 4px;
  border: 1px solid var(--border);
  background-color: var(--bg-base);
  padding: 0 5px;
  font-size: 10px;
  font-weight: 600;
  line-height: 16px;
  color: var(--text-secondary);
  white-space: nowrap;
}

/* ——— 短语行 ——— */
.qp-row:hover {
  background-color: var(--bg-card-hover);
}
.qp-row-active {
  background-color: #6366f114;
  box-shadow: inset 3px 0 0 #6366f1;
}
.qp-row-pinned {
  background-color: #6366f108;
}
.qp-row-pinned:hover {
  background-color: #6366f114;
}
.qp-row-dragging {
  opacity: 0.45;
}
.qp-row-drop {
  box-shadow: inset 0 2px 0 #6366f1;
}

.qp-drag {
  margin-top: 2px;
  cursor: grab;
  opacity: 0.3;
  transition: opacity 0.15s;
}
.qp-row:hover .qp-drag {
  opacity: 0.7;
}

.qp-check {
  width: 17px;
  height: 17px;
  margin-top: 3px;
  accent-color: #6366f1;
  cursor: pointer;
}

.qp-clamp-2,
.qp-clamp-3 {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.qp-clamp-2 {
  -webkit-line-clamp: 2;
}
.qp-clamp-3 {
  -webkit-line-clamp: 3;
}

.qp-more {
  margin-top: 2px;
  cursor: pointer;
  font-size: 11px;
  color: #6366f1;
  opacity: 0.85;
}
.qp-more:hover {
  text-decoration: underline;
}

.qp-tag {
  border-radius: 9999px;
  background-color: #10b98118;
  padding: 0 6px;
  font-size: 10px;
  line-height: 17px;
  color: #10b981;
}

/* 置顶 / 收藏：常显的状态按钮 */
.qp-flag {
  display: inline-flex;
  height: 24px;
  width: 24px;
  flex-shrink: 0;
  cursor: pointer;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  color: var(--text-muted);
  opacity: 0.5;
  transition: all 0.15s;
}
.qp-flag:hover {
  background-color: #6366f11a;
  opacity: 1;
}
.qp-flag.is-on {
  color: #6366f1;
  opacity: 1;
  background-color: #6366f11a;
}
.qp-flag.is-on-fav {
  color: #f59e0b;
  opacity: 1;
  background-color: #f59e0b1a;
}

/* 主操作：复制 */
.qp-copy {
  display: inline-flex;
  height: 36px;
  align-items: center;
  gap: 6px;
  border-radius: 10px;
  border: 1px solid #6366f1;
  background-color: #6366f1;
  padding: 0 12px;
  font-size: 13px;
  font-weight: 500;
  color: #fff;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.15s;
}
.qp-copy:hover {
  background-color: #4f52e0;
  border-color: #4f52e0;
}
.qp-copy.is-copied {
  background-color: #10b981;
  border-color: #10b981;
}

/* 次要操作：36px 方形图标按钮 */
.qp-act {
  display: inline-flex;
  height: 36px;
  width: 36px;
  align-items: center;
  justify-content: center;
  border-radius: 10px;
  border: 1px solid var(--border);
  background-color: var(--bg-base);
  color: var(--text-secondary);
  cursor: pointer;
  transition: all 0.15s;
}
.qp-act:hover {
  border-color: #6366f1;
  background-color: #6366f112;
  color: #6366f1;
}
.qp-act.is-on {
  border-color: #6366f166;
  color: #6366f1;
  background-color: #6366f112;
}
.qp-act-danger:hover {
  border-color: #ef4444;
  background-color: #ef44441a;
  color: #ef4444;
}
</style>

<template>
  <div class="flex h-full min-h-0 flex-col overflow-hidden">
    <!-- 顶部标题栏 -->
    <div
      class="flex shrink-0 items-center gap-3 border-b px-1 pb-3"
      :style="{ borderColor: 'var(--border)' }"
    >
      <div
        class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
        :style="{ backgroundColor: '#6366f118', color: ACCENT }"
      >
        <UIcon name="i-heroicons-chat-bubble-left-right" size="18" />
      </div>
      <div class="min-w-0 flex-1">
        <div class="text-[15px] font-semibold" :style="{ color: 'var(--text-primary)' }">
          快捷短语批量管理
        </div>
        <div class="truncate text-[11px]" :style="{ color: 'var(--text-muted)' }">
          {{ shortDir(dataDir) }}
        </div>
      </div>
      <UButton variant="outline" color="neutral" size="sm" icon="i-heroicons-command-line" @click="openHotkeyManager">
        快捷键
      </UButton>
      <UButton variant="outline" color="neutral" size="sm" icon="i-heroicons-arrow-down-tray" @click="startImport">
        导入
      </UButton>
      <UButton variant="outline" color="neutral" size="sm" icon="i-heroicons-arrow-up-tray" @click="openExportDialog">
        导出
      </UButton>
      <UButton variant="ghost" color="neutral" size="sm" square icon="i-heroicons-folder-open" title="打开数据目录" @click="openDataFolder" />
      <UButton variant="ghost" color="neutral" size="sm" square icon="i-heroicons-cog-6-tooth" title="切换数据目录" @click="switchDataDir" />
    </div>

    <!-- 主体 -->
    <div class="flex min-h-0 flex-1 gap-4 pt-3">
      <!-- 左栏：分组 -->
      <aside
        class="flex w-56 shrink-0 flex-col overflow-hidden rounded-xl border"
        :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-card)' }"
      >
        <div class="border-b p-3" :style="{ borderColor: 'var(--border)' }">
          <div class="mb-2 flex items-center justify-between">
            <span
              class="text-[11px] font-semibold uppercase tracking-wider"
              :style="{ color: 'var(--text-secondary)' }"
            >
              分组 {{ groups.length }}
            </span>
          </div>
          <button
            class="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed py-1.5 text-[13px] transition-all"
            :style="{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }"
            @click="openCreateGroup"
          >
            <UIcon name="i-heroicons-plus" size="14" /> 新建分组
          </button>
        </div>

        <div class="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2">
          <div
            v-for="g in groups"
            :key="g.id"
            class="group flex cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5 transition-all"
            :class="g.id === activeGroupId ? 'border-[#6366f14d] bg-[#6366f112]' : 'border-transparent'"
            @click="selectGroup(g.id)"
          >
            <div
              class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
              :class="g.id === activeGroupId ? 'bg-[#6366f1] text-white' : 'bg-[#6366f115] text-[#6366f1]'"
            >
              <UIcon name="i-heroicons-rectangle-stack" size="14" />
            </div>
            <div class="min-w-0 flex-1">
              <div class="truncate text-[13px] font-medium" :style="{ color: 'var(--text-primary)' }">
                {{ g.name }}
              </div>
              <div class="text-[11px] opacity-70" :style="{ color: 'var(--text-secondary)' }">
                {{ g.itemCount }} 条 · 复制 {{ g.totalCopyCount }}
              </div>
            </div>
            <div class="flex shrink-0 gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
              <button
                class="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md hover:bg-[#6366f133]"
                title="重命名"
                @click.stop="openRenameGroup(g)"
              >
                <UIcon name="i-heroicons-pencil-square" size="15" />
              </button>
              <button
                class="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md hover:bg-[#ef444433] hover:text-[#ef4444]"
                title="删除分组"
                @click.stop="askDeleteGroup(g)"
              >
                <UIcon name="i-heroicons-trash" size="15" />
              </button>
            </div>
          </div>

          <div
            v-if="groups.length === 0"
            class="flex flex-col items-center justify-center gap-2 py-10"
            :style="{ color: 'var(--text-muted)' }"
          >
            <UIcon name="i-heroicons-rectangle-stack" size="32" class="opacity-30" />
            <p class="text-xs">暂无分组</p>
          </div>
        </div>

        <div
          v-if="warnings.length > 0"
          class="border-t p-2 text-[11px]"
          :style="{ borderColor: 'var(--border)', color: '#f59e0b' }"
        >
          {{ warnings.length }} 个文件无法读取
        </div>
      </aside>

      <!-- 右栏 -->
      <div class="flex min-w-0 flex-1 flex-col gap-3">
        <!-- 搜索行 -->
        <div class="flex shrink-0 items-center gap-2">
          <div
            class="flex min-w-[200px] flex-1 items-center gap-2 rounded-lg border px-2.5 py-1.5"
            :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-base)' }"
          >
            <UIcon name="i-heroicons-magnifying-glass" size="14" :style="{ color: 'var(--text-muted)' }" />
            <input
              v-model="searchQuery"
              class="w-full min-w-0 bg-transparent text-[13px] outline-none"
              :style="{ color: 'var(--text-primary)' }"
              :placeholder="searchScope === 'global' ? '搜索全部分组…' : '搜索当前分组的标题、内容或标签…'"
            />
            <button
              v-if="searchQuery"
              class="flex h-5 w-5 cursor-pointer items-center justify-center rounded hover:bg-[#ffffff14]"
              @click="searchQuery = ''"
            >
              <UIcon name="i-heroicons-x-mark" size="12" :style="{ color: 'var(--text-muted)' }" />
            </button>
          </div>

          <div class="flex shrink-0 overflow-hidden rounded-lg border" :style="{ borderColor: 'var(--border)' }">
            <button
              class="cursor-pointer px-3 py-1.5 text-[12px] transition-all"
              :style="{
                backgroundColor: searchScope === 'group' ? '#6366f118' : 'transparent',
                color: searchScope === 'group' ? ACCENT : 'var(--text-secondary)'
              }"
              @click="searchScope = 'group'"
            >
              组内
            </button>
            <button
              class="cursor-pointer px-3 py-1.5 text-[12px] transition-all"
              :style="{
                backgroundColor: searchScope === 'global' ? '#6366f118' : 'transparent',
                color: searchScope === 'global' ? ACCENT : 'var(--text-secondary)'
              }"
              @click="searchScope = 'global'"
            >
              全局
            </button>
          </div>

          <UButton size="sm" icon="i-heroicons-plus" :disabled="!activeGroupId" @click="openCreateItem">
            新建短语
          </UButton>
        </div>

        <!-- 次级工具栏 -->
        <div class="flex shrink-0 flex-wrap items-center gap-2">
          <template v-if="!batchMode">
            <span class="text-[13px] font-medium" :style="{ color: 'var(--text-primary)' }">
              {{ loaded?.groupFile.group.name || '未选择分组' }}
            </span>
            <span class="text-[12px]" :style="{ color: 'var(--text-muted)' }">
              {{ visibleItems.length }} 条
            </span>
            <button
              class="flex h-7 cursor-pointer items-center gap-1 rounded-md px-2 text-[12px] transition-all"
              :style="{
                backgroundColor: favoriteOnly ? '#f59e0b18' : 'transparent',
                color: favoriteOnly ? '#f59e0b' : 'var(--text-secondary)',
                border: `1px solid ${favoriteOnly ? '#f59e0b66' : 'var(--border)'}`
              }"
              @click="favoriteOnly = !favoriteOnly"
            >
              <UIcon :name="favoriteOnly ? 'i-heroicons-star-solid' : 'i-heroicons-star'" size="13" />
              收藏
            </button>
            <select
              v-model="sortMode"
              class="cursor-pointer rounded-lg border px-2 py-1 text-[12px] outline-none"
              :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-base)', color: 'var(--text-primary)' }"
            >
              <option value="manual">手动排序</option>
              <option value="hot">按热度</option>
              <option value="updated-desc">最近更新</option>
              <option value="created-desc">最近创建</option>
              <option value="title-asc">标题 A-Z</option>
            </select>
            <span
              v-if="sortMode !== 'manual'"
              class="text-[11px]"
              :style="{ color: 'var(--text-muted)' }"
            >
              拖拽仅在手动排序下可用
            </span>
            <div class="flex-1"></div>
            <UButton variant="outline" color="neutral" size="sm" icon="i-heroicons-squares-plus" :disabled="!activeGroupId" @click="batchMode = true">
              批量操作
            </UButton>
          </template>

          <template v-else>
            <span class="text-[13px]" :style="{ color: 'var(--text-primary)' }">
              已选 {{ selectedIds.size }} 条
            </span>
            <UButton variant="ghost" color="neutral" size="sm" @click="toggleSelectAll">
              全选/反选
            </UButton>
            <UButton variant="outline" color="neutral" size="sm" icon="i-heroicons-arrow-right-start-on-rectangle" @click="openMoveDialog">
              移动到
            </UButton>
            <UButton variant="outline" color="error" size="sm" icon="i-heroicons-trash" @click="askDeleteItems([...selectedIds])">
              删除
            </UButton>
            <div class="flex-1"></div>
            <UButton variant="ghost" color="neutral" size="sm" @click="batchMode = false; selectedIds = new Set()">
              退出批量
            </UButton>
          </template>
        </div>

        <!-- 内容区 -->
        <div
          class="min-h-0 flex-1 overflow-y-auto rounded-xl border"
          :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-card)' }"
        >
          <!-- loading -->
          <div v-if="loading" class="flex items-center justify-center py-16">
            <div class="flex items-center gap-2 text-sm" :style="{ color: 'var(--text-secondary)' }">
              <UIcon name="i-heroicons-arrow-path" size="16" class="animate-spin" /> 加载中…
            </div>
          </div>

          <!-- 全局搜索结果 -->
          <div v-else-if="searchScope === 'global'">
            <div
              v-if="globalLoading"
              class="flex items-center justify-center py-16"
              :style="{ color: 'var(--text-secondary)' }"
            >
              <UIcon name="i-heroicons-arrow-path" size="16" class="animate-spin" />
              <span class="ml-2 text-sm">搜索中…</span>
            </div>
            <div
              v-else-if="globalResults.length === 0"
              class="flex flex-col items-center justify-center gap-2 py-16"
              :style="{ color: 'var(--text-muted)' }"
            >
              <UIcon name="i-heroicons-magnifying-glass" size="36" class="opacity-30" />
              <p class="text-sm">{{ searchQuery ? '未找到匹配的短语' : '输入关键词开始全局搜索' }}</p>
            </div>
            <div v-else class="divide-y" :style="{ borderColor: 'var(--border)' }">
              <div class="px-3 py-2 text-[11px]" :style="{ color: 'var(--text-muted)' }">
                共 {{ globalTotal }} 条{{ globalTruncated ? '（仅显示前 300 条）' : '' }}
              </div>
              <div
                v-for="r in globalResults"
                :key="r.key"
                class="cursor-pointer px-3 py-2.5 transition-colors hover:bg-[#6366f10d]"
                @click="jumpToResult(r)"
              >
                <div class="mb-1 flex items-center gap-2">
                  <span
                    class="rounded-full px-2 py-0.5 text-[11px] font-medium"
                    :style="{ backgroundColor: '#6366f118', color: ACCENT }"
                  >
                    {{ r.groupName }}
                  </span>
                  <span class="text-[13px] font-medium" :style="{ color: 'var(--text-primary)' }">
                    {{ r.item.title || '（无标题）' }}
                  </span>
                  <UIcon v-if="r.item.pinned" name="i-heroicons-bookmark" size="12" :style="{ color: ACCENT }" />
                  <UIcon v-if="r.item.favorite" name="i-heroicons-star-solid" size="12" style="color: #f59e0b" />
                  <span class="ml-auto flex items-center gap-1 text-[11px]" :style="{ color: 'var(--text-muted)' }">
                    <UIcon name="i-heroicons-fire" size="11" /> {{ r.stats.copyCount }}
                  </span>
                </div>
                <div class="text-[12px] leading-relaxed" :style="{ color: 'var(--text-secondary)' }">
                  <template v-for="(seg, i) in segments(excerpt(r.item.content, 160))" :key="i">
                    <span :style="seg.hit ? { backgroundColor: '#f59e0b33', color: 'var(--text-primary)' } : {}">{{
                      seg.text
                    }}</span>
                  </template>
                </div>
              </div>
            </div>
          </div>

          <!-- 组内列表 -->
          <div v-else-if="!loaded" class="flex flex-col items-center justify-center gap-2 py-16" :style="{ color: 'var(--text-muted)' }">
            <UIcon name="i-heroicons-chat-bubble-left-right" size="40" class="opacity-30" />
            <p class="text-sm">{{ groups.length ? '请选择左侧分组' : '先新建一个分组' }}</p>
          </div>
          <div v-else-if="visibleItems.length === 0" class="flex flex-col items-center justify-center gap-2 py-16" :style="{ color: 'var(--text-muted)' }">
            <UIcon name="i-heroicons-document-text" size="40" class="opacity-30" />
            <p class="text-sm">
              {{ searchQuery || favoriteOnly ? '没有匹配的短语' : '暂无短语，点击「新建短语」添加' }}
            </p>
          </div>
          <div v-else class="divide-y" :style="{ borderColor: 'var(--border)' }">
            <div
              v-for="(item, itemIndex) in visibleItems"
              :key="item.id"
              :data-item-id="item.id"
              class="qp-row group px-4 py-3 transition-colors"
              :class="{
                'qp-row-active': highlightedId === item.id,
                'qp-row-pinned': item.pinned,
                'qp-row-dragging': draggingId === item.id,
                'qp-row-drop': dragOverId === item.id && draggingId !== item.id
              }"
              :draggable="dragEnabled"
              @dragstart="onDragStart($event, item.id)"
              @dragover="onDragOver($event, item.id)"
              @dragend="onDragEnd"
              @drop.prevent="onDrop(item.id)"
            >
              <div class="flex items-start gap-2.5">
                <input
                  v-if="batchMode"
                  type="checkbox"
                  class="qp-check"
                  :checked="selectedIds.has(item.id)"
                  @change="toggleSelect(item.id)"
                />
                <UIcon
                  v-else-if="dragEnabled"
                  name="i-heroicons-bars-3"
                  size="16"
                  class="qp-drag"
                  :style="{ color: 'var(--text-muted)' }"
                />
                <span
                  v-else
                  class="mt-0.5 shrink-0 text-[11px] tabular-nums"
                  :style="{ color: 'var(--text-muted)' }"
                >
                  {{ itemIndex + 1 }}
                </span>

                <!-- 主内容：双击可复制 -->
                <div class="min-w-0 flex-1" @dblclick="onRowDblClick(item)">
                  <!-- 标题行 -->
                  <div class="mb-1 flex items-center gap-1.5">
                    <span
                      v-if="item.title"
                      class="min-w-0 flex-1 truncate text-[14px] font-medium"
                      :style="{ color: 'var(--text-primary)' }"
                    >
                      {{ item.title }}
                    </span>
                    <span v-else class="min-w-0 flex-1"></span>

                    <button
                      class="qp-flag"
                      :class="{ 'is-on': item.pinned }"
                      :title="item.pinned ? '取消置顶' : '置顶'"
                      @click.stop="toggleFlag(item, 'pinned')"
                      @dblclick.stop
                    >
                      <UIcon name="i-heroicons-bookmark" size="14" />
                    </button>
                    <button
                      class="qp-flag"
                      :class="{ 'is-on-fav': item.favorite }"
                      :title="item.favorite ? '取消收藏' : '收藏'"
                      @click.stop="toggleFlag(item, 'favorite')"
                      @dblclick.stop
                    >
                      <UIcon :name="item.favorite ? 'i-heroicons-star-solid' : 'i-heroicons-star'" size="14" />
                    </button>
                    <span
                      v-if="hotkeyLabelByItemId.get(item.id)"
                      class="qp-kbd shrink-0"
                      :title="`全局快捷键 ${hotkeyLabelByItemId.get(item.id)}`"
                    >
                      {{ hotkeyLabelByItemId.get(item.id) }}
                    </span>
                    <span v-for="t in item.tags" :key="t" class="qp-tag shrink-0">{{ t }}</span>
                  </div>

                  <!-- 内容 -->
                  <div
                    class="select-text whitespace-pre-wrap break-all text-[13px] leading-relaxed"
                    :class="expandedIds.has(item.id) ? '' : item.title ? 'qp-clamp-2' : 'qp-clamp-3'"
                    :style="{ color: 'var(--text-secondary)' }"
                  >
                    <template v-for="(seg, i) in segments(item.content)" :key="i">
                      <span :style="seg.hit ? { backgroundColor: '#f59e0b33', borderRadius: '2px', color: 'var(--text-primary)' } : {}">{{ seg.text }}</span>
                    </template>
                  </div>
                  <button
                    v-if="isLongContent(item)"
                    class="qp-more"
                    @click.stop="toggleExpand(item.id)"
                    @dblclick.stop
                  >
                    {{ expandedIds.has(item.id) ? '收起' : '展开全文' }}
                  </button>

                  <!-- 元信息 -->
                  <div class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]" :style="{ color: 'var(--text-muted)' }">
                    <span class="flex items-center gap-1">
                      <UIcon name="i-heroicons-fire" size="12" /> 复制 {{ statsOf(item.id).copyCount }}
                    </span>
                    <span class="flex items-center gap-1">
                      <UIcon name="i-heroicons-pencil" size="12" /> 编辑 {{ statsOf(item.id).editCount }}
                    </span>
                    <span>改于 {{ formatTime(item.updatedAt) }}</span>
                    <span v-if="!batchMode" class="ml-auto hidden group-hover:inline">双击内容即复制</span>
                  </div>
                </div>

                <!-- 操作区（放大后的按钮组） -->
                <div class="flex shrink-0 items-center gap-1.5">
                  <button
                    class="qp-copy"
                    :class="{ 'is-copied': isCopied(item) }"
                    title="复制到剪贴板"
                    @click.stop="copyItem(item)"
                    @dblclick.stop
                  >
                    <UIcon :name="isCopied(item) ? 'i-heroicons-check' : 'i-heroicons-clipboard-document'" size="17" />
                    <span>{{ isCopied(item) ? '已复制' : '复制' }}</span>
                  </button>
                  <div class="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                    <button
                      class="qp-act"
                      title="编辑后复制"
                      @click.stop="openCopyDialog(item)"
                      @dblclick.stop
                    >
                      <UIcon name="i-heroicons-clipboard-document-check" size="17" />
                    </button>
                    <button
                      class="qp-act"
                      :class="{ 'is-on': !!hotkeyLabelByItemId.get(item.id) }"
                      :title="hotkeyLabelByItemId.get(item.id) ? `已绑定 ${hotkeyLabelByItemId.get(item.id)}` : '绑定快捷键'"
                      @click.stop="openHotkeyFor(item)"
                      @dblclick.stop
                    >
                      <UIcon name="i-heroicons-command-line" size="17" />
                    </button>
                    <button class="qp-act" title="编辑" @click.stop="openEditItem(item)" @dblclick.stop>
                      <UIcon name="i-heroicons-pencil-square" size="17" />
                    </button>
                    <button class="qp-act qp-act-danger" title="删除" @click.stop="askDeleteItems([item.id])" @dblclick.stop>
                      <UIcon name="i-heroicons-trash" size="17" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 初始化 / 切换数据目录 -->
    <div
      v-if="showInit"
      class="fixed inset-0 z-[60] flex items-center justify-center"
      style="background-color: rgba(0, 0, 0, 0.5)"
    >
      <div
        class="w-[480px] max-w-[90vw] rounded-2xl border p-6 shadow-2xl"
        :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
      >
        <div class="mb-4 flex items-center gap-3">
          <div
            class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
            :style="{ backgroundColor: '#6366f11f', color: ACCENT }"
          >
            <UIcon name="i-heroicons-folder-open" size="24" />
          </div>
          <div>
            <h2 class="text-base font-semibold" :style="{ color: 'var(--text-primary)' }">
              选择短语数据目录
            </h2>
            <p class="mt-0.5 text-xs" :style="{ color: 'var(--text-secondary)' }">
              一个分组对应一个 .json 文件，另有同名 .meta.json 记录使用次数
            </p>
          </div>
        </div>

        <label class="qp-label">数据目录</label>
        <div class="flex gap-2">
          <input v-model="initDir" class="qp-input" placeholder="选择一个目录…" />
          <UButton variant="outline" color="neutral" @click="browseInitDir">浏览</UButton>
        </div>
        <p class="mt-2 text-[11px]" :style="{ color: 'var(--text-muted)' }">
          默认是工具数据目录下的 quick-phrase，可改到任意位置（如网盘同步目录）
        </p>

        <div class="mt-5 flex justify-end gap-2">
          <UButton variant="ghost" color="neutral" @click="showInit = false">稍后再说</UButton>
          <UButton @click="confirmInit">开始使用</UButton>
        </div>
      </div>
    </div>

    <!-- 新建 / 重命名分组 -->
    <div
      v-if="showGroupDialog"
      class="fixed inset-0 z-[60] flex items-center justify-center"
      style="background-color: rgba(0, 0, 0, 0.5)"
      @click.self="showGroupDialog = false"
    >
      <div
        class="w-[400px] max-w-[90vw] rounded-2xl border p-5 shadow-2xl"
        :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
      >
        <h3 class="mb-4 text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">
          {{ groupDialogMode === 'create' ? '新建分组' : '重命名分组' }}
        </h3>
        <label class="qp-label">分组名称</label>
        <input
          v-model="groupNameInput"
          class="qp-input"
          placeholder="如：客服话术"
          @keydown.enter="submitGroupDialog"
        />
        <p class="mt-2 text-[11px]" :style="{ color: 'var(--text-muted)' }">
          名称会作为文件名（自动去除 \ / : * ? " &lt; &gt; | 等非法字符）
        </p>
        <div class="mt-5 flex justify-end gap-2">
          <UButton variant="ghost" color="neutral" @click="showGroupDialog = false">取消</UButton>
          <UButton @click="submitGroupDialog">确定</UButton>
        </div>
      </div>
    </div>

    <!-- 新建 / 编辑短语 -->
    <div
      v-if="showItemDialog"
      class="fixed inset-0 z-[60] flex items-center justify-center"
      style="background-color: rgba(0, 0, 0, 0.5)"
      @click.self="showItemDialog = false"
    >
      <div
        class="w-[560px] max-w-[92vw] rounded-2xl border p-5 shadow-2xl"
        :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
      >
        <h3 class="mb-4 text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">
          {{ itemDialogMode === 'create' ? '新建短语' : '编辑短语' }}
        </h3>
        <div class="space-y-3">
          <div>
            <label class="qp-label">标题（可选）</label>
            <input v-model="formTitle" class="qp-input" placeholder="便于识别的简短名称" />
          </div>
          <div>
            <label class="qp-label">内容</label>
            <textarea
              v-model="formContent"
              rows="6"
              class="qp-input resize-none"
              placeholder="支持变量：{date} {time} {datetime} {year} {month} {day} {weekday} {clipboard} {nl}"
            ></textarea>
          </div>
          <div>
            <label class="qp-label">标签（逗号分隔，最多 10 个）</label>
            <input v-model="formTags" class="qp-input" placeholder="客服, 问候" />
          </div>
          <div class="flex items-center gap-4">
            <label class="flex cursor-pointer items-center gap-1.5 text-[13px]" :style="{ color: 'var(--text-primary)' }">
              <input v-model="formPinned" type="checkbox" class="cursor-pointer" /> 置顶
            </label>
            <label class="flex cursor-pointer items-center gap-1.5 text-[13px]" :style="{ color: 'var(--text-primary)' }">
              <input v-model="formFavorite" type="checkbox" class="cursor-pointer" /> 收藏
            </label>
          </div>
        </div>
        <div class="mt-5 flex justify-end gap-2">
          <UButton variant="ghost" color="neutral" @click="showItemDialog = false">取消</UButton>
          <UButton @click="submitItemDialog">保存</UButton>
        </div>
      </div>
    </div>

    <!-- 编辑后复制 -->
    <div
      v-if="showCopyDialog"
      class="fixed inset-0 z-[60] flex items-center justify-center"
      style="background-color: rgba(0, 0, 0, 0.5)"
      @click.self="showCopyDialog = false"
    >
      <div
        class="w-[600px] max-w-[92vw] rounded-2xl border p-5 shadow-2xl"
        :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
      >
        <h3 class="mb-3 text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">
          编辑后复制
        </h3>

        <label class="qp-label">内容（可直接改）</label>
        <textarea v-model="copyContent" rows="6" class="qp-input resize-none"></textarea>

        <div class="mt-2 flex flex-wrap gap-1.5">
          <button
            v-for="v in TEMPLATE_VARS"
            :key="v.token"
            class="cursor-pointer rounded-md border px-2 py-0.5 text-[11px] transition-all hover:border-[#6366f1]"
            :style="{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }"
            :title="v.label"
            @click="insertVar(v.token)"
          >
            {{ v.token }}
          </button>
        </div>

        <div class="mt-3">
          <div class="mb-1 flex items-center justify-between">
            <span class="qp-label">解析后预览</span>
            <button
              class="cursor-pointer text-[11px] hover:underline"
              :style="{ color: ACCENT }"
              @click="refreshCopyContext"
            >
              刷新
            </button>
          </div>
          <div
            class="select-text max-h-32 overflow-y-auto whitespace-pre-wrap break-all rounded-lg border px-3 py-2 text-[12px] leading-relaxed"
            :style="{
              borderColor: 'var(--border)',
              backgroundColor: 'var(--bg-base)',
              color: 'var(--text-secondary)'
            }"
          >
            {{ copyPreview }}
          </div>
          <p v-if="copyCtx?.clipboardError" class="mt-1 text-[11px]" style="color: #f59e0b">
            {{ copyCtx.clipboardError }}
          </p>
        </div>

        <label class="mt-3 flex cursor-pointer items-center gap-1.5 text-[13px]" :style="{ color: 'var(--text-primary)' }">
          <input v-model="copySaveBack" type="checkbox" class="cursor-pointer" />
          同时保存回原短语
        </label>

        <div class="mt-5 flex justify-end gap-2">
          <UButton variant="ghost" color="neutral" @click="showCopyDialog = false">取消</UButton>
          <UButton icon="i-heroicons-clipboard-document" @click="confirmCopy">复制</UButton>
        </div>
      </div>
    </div>

    <!-- 删除分组确认 -->
    <div
      v-if="showDeleteGroup"
      class="fixed inset-0 z-[60] flex items-center justify-center"
      style="background-color: rgba(0, 0, 0, 0.5)"
      @click.self="showDeleteGroup = false"
    >
      <div
        class="w-[420px] max-w-[90vw] rounded-2xl border p-5 shadow-2xl"
        :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
      >
        <div class="mb-3 flex items-center gap-3">
          <div
            class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style="background-color: #ef44441f; color: #ef4444"
          >
            <UIcon name="i-heroicons-exclamation-triangle" size="22" />
          </div>
          <div>
            <h3 class="text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">删除分组</h3>
            <p class="mt-0.5 text-xs" :style="{ color: 'var(--text-secondary)' }">此操作无法撤销</p>
          </div>
        </div>
        <p class="text-[13px]" :style="{ color: 'var(--text-secondary)' }">
          确定删除「{{ pendingDeleteGroup?.name }}」及其 {{ pendingDeleteGroup?.itemCount ?? 0 }} 条短语吗？对应的
          .json 与 .meta.json 文件都会被删除。
        </p>
        <div class="mt-5 flex justify-end gap-2">
          <UButton variant="ghost" color="neutral" @click="showDeleteGroup = false">取消</UButton>
          <UButton color="error" icon="i-heroicons-trash" @click="confirmDeleteGroup">删除</UButton>
        </div>
      </div>
    </div>

    <!-- 删除短语确认 -->
    <div
      v-if="showDeleteItems"
      class="fixed inset-0 z-[60] flex items-center justify-center"
      style="background-color: rgba(0, 0, 0, 0.5)"
      @click.self="showDeleteItems = false"
    >
      <div
        class="w-[400px] max-w-[90vw] rounded-2xl border p-5 shadow-2xl"
        :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
      >
        <h3 class="mb-3 text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">删除短语</h3>
        <p class="text-[13px]" :style="{ color: 'var(--text-secondary)' }">
          确定删除选中的 {{ pendingDeleteIds.length }} 条短语吗？此操作无法撤销。
        </p>
        <div class="mt-5 flex justify-end gap-2">
          <UButton variant="ghost" color="neutral" @click="showDeleteItems = false">取消</UButton>
          <UButton color="error" icon="i-heroicons-trash" @click="confirmDeleteItems">删除</UButton>
        </div>
      </div>
    </div>

    <!-- 移动到分组 -->
    <div
      v-if="showMoveDialog"
      class="fixed inset-0 z-[60] flex items-center justify-center"
      style="background-color: rgba(0, 0, 0, 0.5)"
      @click.self="showMoveDialog = false"
    >
      <div
        class="w-[400px] max-w-[90vw] rounded-2xl border p-5 shadow-2xl"
        :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
      >
        <h3 class="mb-3 text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">
          移动 {{ selectedIds.size }} 条短语
        </h3>
        <label class="qp-label">目标分组</label>
        <select v-model="moveTargetId" class="qp-input cursor-pointer">
          <option v-for="g in groups.filter((x) => x.id !== activeGroupId)" :key="g.id" :value="g.id">
            {{ g.name }}（{{ g.itemCount }} 条）
          </option>
        </select>
        <p class="mt-2 text-[11px]" :style="{ color: 'var(--text-muted)' }">复制/编辑次数会一起迁移</p>
        <div class="mt-5 flex justify-end gap-2">
          <UButton variant="ghost" color="neutral" @click="showMoveDialog = false">取消</UButton>
          <UButton @click="confirmMove">移动</UButton>
        </div>
      </div>
    </div>

    <!-- 导入预览 -->
    <div
      v-if="showImportDialog && importPreview"
      class="fixed inset-0 z-[60] flex items-center justify-center"
      style="background-color: rgba(0, 0, 0, 0.5)"
      @click.self="showImportDialog = false"
    >
      <div
        class="w-[520px] max-w-[92vw] rounded-2xl border p-5 shadow-2xl"
        :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
      >
        <h3 class="mb-1 text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">导入备份</h3>
        <p class="mb-3 text-[11px]" :style="{ color: 'var(--text-muted)' }">
          来源：{{ importPreview.sourceName }} · {{ importPreview.groups.length }} 个分组
        </p>

        <div
          class="mb-3 max-h-48 overflow-y-auto rounded-lg border"
          :style="{ borderColor: 'var(--border)' }"
        >
          <div
            v-for="g in importPreview.groups"
            :key="g.sourceGroupId"
            class="flex items-center gap-2 border-b px-3 py-2 text-[12px] last:border-b-0"
            :style="{ borderColor: 'var(--border)', color: 'var(--text-primary)' }"
          >
            <span class="min-w-0 flex-1 truncate">{{ g.name }}</span>
            <span :style="{ color: 'var(--text-muted)' }">{{ g.itemCount }} 条</span>
            <span
              v-if="g.conflict"
              class="rounded-full px-1.5 py-0.5 text-[10px]"
              style="background-color: #f59e0b22; color: #f59e0b"
            >
              冲突
            </span>
          </div>
        </div>

        <label class="qp-label">重名时的处理方式</label>
        <div class="space-y-1.5">
          <label class="flex cursor-pointer items-center gap-2 text-[13px]" :style="{ color: 'var(--text-primary)' }">
            <input v-model="importStrategy" type="radio" value="rename" class="cursor-pointer" />
            改名导入（保留两边，新分组自动加序号）
          </label>
          <label class="flex cursor-pointer items-center gap-2 text-[13px]" :style="{ color: 'var(--text-primary)' }">
            <input v-model="importStrategy" type="radio" value="overwrite" class="cursor-pointer" />
            覆盖（用备份内容替换同名分组）
          </label>
          <label class="flex cursor-pointer items-center gap-2 text-[13px]" :style="{ color: 'var(--text-primary)' }">
            <input v-model="importStrategy" type="radio" value="skip" class="cursor-pointer" />
            跳过（保留现有分组）
          </label>
        </div>

        <p v-for="(w, i) in importPreview.warnings" :key="i" class="mt-2 text-[11px]" style="color: #f59e0b">
          {{ w }}
        </p>

        <div class="mt-5 flex justify-end gap-2">
          <UButton variant="ghost" color="neutral" @click="showImportDialog = false">取消</UButton>
          <UButton icon="i-heroicons-arrow-down-tray" @click="confirmImport">开始导入</UButton>
        </div>
      </div>
    </div>

    <!-- 导出 -->
    <div
      v-if="showExportDialog"
      class="fixed inset-0 z-[60] flex items-center justify-center"
      style="background-color: rgba(0, 0, 0, 0.5)"
      @click.self="showExportDialog = false"
    >
      <div
        class="w-[420px] max-w-[90vw] rounded-2xl border p-5 shadow-2xl"
        :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
      >
        <h3 class="mb-3 text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">导出</h3>

        <label class="qp-label">范围</label>
        <div class="mb-3 flex gap-2">
          <button
            class="flex-1 cursor-pointer rounded-lg border px-3 py-2 text-[13px] transition-all"
            :style="{
              borderColor: exportScope === 'group' ? ACCENT : 'var(--border)',
              backgroundColor: exportScope === 'group' ? '#6366f118' : 'var(--bg-base)',
              color: exportScope === 'group' ? ACCENT : 'var(--text-primary)'
            }"
            @click="exportScope = 'group'"
          >
            当前分组
          </button>
          <button
            class="flex-1 cursor-pointer rounded-lg border px-3 py-2 text-[13px] transition-all"
            :style="{
              borderColor: exportScope === 'library' ? ACCENT : 'var(--border)',
              backgroundColor: exportScope === 'library' ? '#6366f118' : 'var(--bg-base)',
              color: exportScope === 'library' ? ACCENT : 'var(--text-primary)'
            }"
            @click="exportScope = 'library'"
          >
            整个短语库
          </button>
        </div>

        <label class="qp-label">格式</label>
        <div class="flex gap-2">
          <button
            class="flex-1 cursor-pointer rounded-lg border px-3 py-2 text-[13px] transition-all"
            :style="{
              borderColor: exportFormat === 'json' ? ACCENT : 'var(--border)',
              backgroundColor: exportFormat === 'json' ? '#6366f118' : 'var(--bg-base)',
              color: exportFormat === 'json' ? ACCENT : 'var(--text-primary)'
            }"
            @click="exportFormat = 'json'"
          >
            JSON 备份
          </button>
          <button
            class="flex-1 cursor-pointer rounded-lg border px-3 py-2 text-[13px] transition-all disabled:opacity-40"
            :style="{
              borderColor: exportFormat === 'csv' ? ACCENT : 'var(--border)',
              backgroundColor: exportFormat === 'csv' ? '#6366f118' : 'var(--bg-base)',
              color: exportFormat === 'csv' ? ACCENT : 'var(--text-primary)'
            }"
            :disabled="exportScope === 'library'"
            @click="exportFormat = 'csv'"
          >
            CSV（仅单分组）
          </button>
        </div>

        <div class="mt-5 flex justify-end gap-2">
          <UButton variant="ghost" color="neutral" @click="showExportDialog = false">取消</UButton>
          <UButton icon="i-heroicons-arrow-up-tray" @click="confirmExport">导出</UButton>
        </div>
      </div>
    </div>

    <!-- 快捷键管理 -->
    <HotkeyManager
      :open="showHotkeyManager"
      :group-id="activeGroupId"
      :group-name="loaded ? loaded.groupFile.group.name : ''"
      :initial-item-id="hotkeyTargetItemId"
      :items="loaded ? loaded.groupFile.items : []"
      @close="showHotkeyManager = false"
      @saved="refreshHotkeyBindings"
    />

    <!-- Toast -->
    <div
      v-if="toast"
      class="fixed bottom-6 right-6 z-[70] flex items-center gap-2 rounded-lg border px-4 py-2.5 text-[13px] shadow-xl"
      :style="{
        borderColor: toast.type === 'error' ? '#ef4444' : '#10b981',
        backgroundColor: 'var(--bg-card)',
        color: toast.type === 'error' ? '#ef4444' : '#10b981'
      }"
    >
      <UIcon :name="toast.type === 'error' ? 'i-heroicons-x-circle' : 'i-heroicons-check-circle'" size="16" />
      {{ toast.message }}
    </div>
  </div>
</template>
