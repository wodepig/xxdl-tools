<script setup lang="ts">
/**
 * 全局搜索命令面板（Ctrl / ⌘ + K）。
 *
 * - 空关键词展示最近在搜索中点击过的工具（最多 5 个）与页面；
 * - 默认内容搜索不查提示词，只有点击「搜索提示词」后才单独查询；
 * - 输入防抖 200ms，只传短 snippet；
 * - ↑↓ 选择、Enter 打开、Esc / 点背景关闭；
 * - 不执行任何业务写操作，只做 router.push。
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ipcClient } from '../../ipc/client'
import { useWorkbenchStore } from '../../stores/workbenchStore'
import { resolveIcon, safeIcon } from '../../utils/icons'
import type { SearchGroup, SearchHit } from '../../../../shared/types/search'

interface PaletteHit {
  type: string
  id: string
  title: string
  subtitle: string
  snippet: string
  routeName: string
  routeQuery: Record<string, string>
  /** 工具等类型自己的图标；未提供时回退到按类型映射的图标 */
  icon?: string
}

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()

const router = useRouter()
const workbench = useWorkbenchStore()

const keyword = ref('')
const loading = ref(false)
const contentGroups = ref<SearchGroup[]>([])
const promptGroups = ref<SearchGroup[]>([])
const promptState = ref<'idle' | 'loading' | 'done' | 'error'>('idle')
const searchedKeyword = ref('')
const recentToolIds = ref<string[]>([])
const activeIndex = ref(0)
const inputRef = ref<HTMLInputElement | null>(null)
const RECENT_VISIBLE_LIMIT = 6
const RECENT_STORE_LIMIT = 20

const PAGES: PaletteHit[] = [
  {
    type: 'page',
    id: 'dashboard',
    title: '首页总览',
    subtitle: '页面',
    snippet: '',
    routeName: 'dashboard',
    routeQuery: {}
  },
  {
    type: 'page',
    id: 'project',
    title: '项目',
    subtitle: '页面',
    snippet: '',
    routeName: 'project',
    routeQuery: {}
  },
  {
    type: 'page',
    id: 'todo',
    title: '待办',
    subtitle: '页面',
    snippet: '',
    routeName: 'todo',
    routeQuery: {}
  },
  {
    type: 'page',
    id: 'tasks',
    title: '任务',
    subtitle: '页面',
    snippet: '',
    routeName: 'tasks',
    routeQuery: {}
  },
  {
    type: 'page',
    id: 'tool-manage',
    title: '工具管理',
    subtitle: '页面',
    snippet: '',
    routeName: 'tool-manage',
    routeQuery: {}
  },
  {
    type: 'page',
    id: 'settings',
    title: '应用设置',
    subtitle: '页面',
    snippet: '',
    routeName: 'settings',
    routeQuery: {}
  }
]

const TYPE_LABELS: Record<string, string> = {
  project: '项目',
  task: '任务',
  prompt: '提示词',
  todo: '待办',
  lead: '线索',
  asset: '资料',
  page: '页面',
  tool: '工具'
}

const TYPE_ICONS: Record<string, string> = {
  project: 'i-heroicons-folder',
  task: 'i-heroicons-clipboard-document-list',
  prompt: 'i-heroicons-document-text',
  todo: 'i-heroicons-check-circle',
  lead: 'i-heroicons-light-bulb',
  asset: 'i-heroicons-bookmark-square',
  page: 'i-heroicons-squares-2x2',
  tool: 'i-heroicons-wrench-screwdriver'
}

function toPalette(hit: SearchHit): PaletteHit {
  return {
    ...hit,
    icon: hit.icon && resolveIcon(hit.icon) ? hit.icon : undefined
  }
}

function toolPalette(t: {
  toolId: string
  name: string
  description: string
  icon?: string | null
}): PaletteHit {
  return {
    type: 'tool',
    id: t.toolId,
    title: t.name,
    subtitle: '工具',
    snippet: t.description,
    routeName: 'tool',
    routeQuery: { id: t.toolId },
    icon: safeIcon(t.icon)
  }
}

const recentTools = computed<PaletteHit[]>(() => {
  if (keyword.value.trim()) return []
  const byId = new Map(workbench.enabledTools.value.map((t) => [t.toolId, t]))
  return recentToolIds.value
    .map((id) => byId.get(id))
    .filter((t): t is NonNullable<typeof t> => !!t)
    .slice(0, RECENT_VISIBLE_LIMIT)
    .map(toolPalette)
})

const localGroups = computed<{ key: string; label: string; hits: PaletteHit[] }[]>(() => {
  const k = keyword.value.trim().toLowerCase()
  const pages = PAGES.filter((p) => !k || p.title.toLowerCase().includes(k)).slice(0, 4)
  const tools: PaletteHit[] = k
    ? workbench.enabledTools.value
        .filter((t) => t.name.toLowerCase().includes(k) || t.description.toLowerCase().includes(k))
        .slice(0, 4)
        .map(toolPalette)
    : []
  const groups: { key: string; label: string; hits: PaletteHit[] }[] = []
  if (!k && recentTools.value.length) {
    groups.push({ key: 'recent-tool', label: '最近使用', hits: recentTools.value })
  }
  if (pages.length) groups.push({ key: 'page', label: '页面', hits: pages })
  if (tools.length) groups.push({ key: 'tool', label: '工具', hits: tools })
  return groups
})

const groups = computed(() => {
  const content = contentGroups.value.map((g) => ({
    key: g.type,
    label: g.label,
    hits: g.hits.map(toPalette)
  }))
  const prompt = promptGroups.value.map((g) => ({
    key: g.type,
    label: g.label,
    hits: g.hits.map(toPalette)
  }))
  return [...localGroups.value, ...content, ...prompt]
})

const flat = computed<PaletteHit[]>(() => groups.value.flatMap((g) => g.hits))
const trimmedKeyword = computed(() => keyword.value.trim())
const promptReady = computed(
  () => !loading.value && !!trimmedKeyword.value && searchedKeyword.value === trimmedKeyword.value
)
const promptActionLabel = computed(() => {
  if (promptState.value === 'loading') return '正在搜索提示词…'
  if (promptState.value === 'done') return '已搜索提示词'
  if (promptState.value === 'error') return '重试搜索提示词'
  return '搜索提示词'
})

function indexOfHit(hit: PaletteHit): number {
  return flat.value.findIndex((h) => h.type === hit.type && h.id === hit.id)
}

function move(delta: number): void {
  if (!flat.value.length) return
  activeIndex.value = (activeIndex.value + delta + flat.value.length) % flat.value.length
}

async function choose(hit?: PaletteHit): Promise<void> {
  const target = hit ?? flat.value[activeIndex.value]
  if (!target) return
  if (target.type === 'tool') {
    await rememberRecentTool(target.id)
    close()
    await router.push(`/tools/${target.id}`)
    return
  }
  close()
  await router.push({ name: target.routeName, query: target.routeQuery })
}

function close(): void {
  emit('close')
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    e.preventDefault()
    close()
  } else if (e.key === 'ArrowDown') {
    e.preventDefault()
    move(1)
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    move(-1)
  } else if (e.key === 'Enter') {
    e.preventDefault()
    void choose()
  }
}

let searchTimer: ReturnType<typeof setTimeout> | null = null
let requestSeq = 0
let promptRequestSeq = 0
let recentRequestSeq = 0

function resetPromptSearch(): void {
  promptRequestSeq++
  promptGroups.value = []
  promptState.value = 'idle'
}

function scheduleSearch(): void {
  if (searchTimer) clearTimeout(searchTimer)
  const kw = keyword.value.trim()
  resetPromptSearch()
  searchedKeyword.value = ''
  if (!kw) {
    requestSeq++
    contentGroups.value = []
    loading.value = false
    activeIndex.value = 0
    return
  }
  loading.value = true
  contentGroups.value = []
  activeIndex.value = 0
  const seq = ++requestSeq
  searchTimer = setTimeout(async () => {
    try {
      const res = await ipcClient.search.query(kw)
      if (seq !== requestSeq) return
      // 默认查询在主进程已排除提示词；这里再兜底过滤，确保不会隐式展示。
      contentGroups.value = res.groups.filter((g) => g.type !== 'prompt')
    } catch {
      if (seq === requestSeq) contentGroups.value = []
    } finally {
      if (seq === requestSeq) {
        loading.value = false
        searchedKeyword.value = kw
        activeIndex.value = 0
      }
    }
  }, 200)
}

watch(keyword, scheduleSearch)

async function searchPrompts(): Promise<void> {
  const kw = trimmedKeyword.value
  if (
    !kw ||
    !promptReady.value ||
    promptState.value === 'loading' ||
    promptState.value === 'done'
  ) {
    return
  }
  const seq = ++promptRequestSeq
  promptState.value = 'loading'
  promptGroups.value = []
  try {
    const res = await ipcClient.search.queryPrompts(kw)
    if (seq !== promptRequestSeq || keyword.value.trim() !== kw) return
    promptGroups.value = res.groups.filter((g) => g.type === 'prompt')
    promptState.value = 'done'
  } catch {
    if (seq === promptRequestSeq && keyword.value.trim() === kw) promptState.value = 'error'
  }
}

async function loadRecentTools(): Promise<void> {
  const seq = ++recentRequestSeq
  try {
    const res = await ipcClient.search.recentTools()
    if (seq === recentRequestSeq) recentToolIds.value = res.toolIds
  } catch {
    if (seq === recentRequestSeq) recentToolIds.value = []
  }
}

async function rememberRecentTool(toolId: string): Promise<void> {
  const seq = ++recentRequestSeq
  recentToolIds.value = [toolId, ...recentToolIds.value.filter((id) => id !== toolId)].slice(
    0,
    RECENT_STORE_LIMIT
  )
  try {
    const res = await ipcClient.search.recordRecentTool(toolId)
    if (seq === recentRequestSeq) recentToolIds.value = res.toolIds
  } catch {
    // 持久化失败不阻塞打开工具；本会话仍保留乐观顺序。
  }
}

watch(
  () => props.open,
  async (open) => {
    if (open) {
      if (searchTimer) clearTimeout(searchTimer)
      requestSeq++
      resetPromptSearch()
      searchedKeyword.value = ''
      keyword.value = ''
      contentGroups.value = []
      loading.value = false
      activeIndex.value = 0
      void loadRecentTools()
      await nextTick()
      inputRef.value?.focus()
    }
  }
)

watch(
  () => flat.value.length,
  () => {
    if (activeIndex.value >= flat.value.length) activeIndex.value = 0
  }
)

onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer)
})

defineExpose({ focus: () => inputRef.value?.focus() })
</script>

<template>
  <!-- 必须 Teleport 到 body：.ds-topbar 有 backdrop-filter，会给 position:fixed 的
       后代创建新的包含块，导致遮罩只覆盖 58px 顶栏、面板被挤出视口。 -->
  <Teleport to="body">
    <div v-if="open" class="gs-mask ds-no-drag" @click.self="close">
      <div class="gs-panel" role="dialog" aria-modal="true" aria-label="全局搜索">
        <div class="gs-head">
          <UIcon name="i-heroicons-magnifying-glass" :size="16" />
          <input
            ref="inputRef"
            v-model="keyword"
            class="gs-input"
            placeholder="搜索工具 / 项目 / 任务 / 待办 / 线索 / 资料…（Esc 关闭）"
            maxlength="120"
            @keydown="onKeydown"
          />
          <span class="gs-kbd">Esc</span>
        </div>

        <div class="gs-body">
          <div v-if="loading" class="gs-status">正在搜索…</div>
          <template v-else>
            <template v-if="flat.length">
              <div
                v-for="g in groups"
                :key="g.key"
                class="gs-group"
                :class="{ 'is-recent-grid': g.key === 'recent-tool' }"
              >
                <div class="gs-group-title">{{ g.label }}</div>
                <button
                  v-for="h in g.hits"
                  :key="h.type + ':' + h.id"
                  class="gs-item"
                  :class="{ active: indexOfHit(h) === activeIndex }"
                  @mouseenter="activeIndex = indexOfHit(h)"
                  @click="choose(h)"
                >
                  <span class="gs-item-ico"
                    ><UIcon
                      :name="h.icon || TYPE_ICONS[h.type] || 'i-heroicons-magnifying-glass'"
                      :size="14"
                  /></span>
                  <span class="gs-item-main">
                    <span class="gs-item-title">{{ h.title }}</span>
                    <span v-if="h.snippet" class="gs-item-snippet">{{ h.snippet }}</span>
                  </span>
                  <span class="gs-item-sub">{{ h.subtitle || TYPE_LABELS[h.type] }}</span>
                </button>
              </div>
            </template>
            <div v-else class="gs-status">
              {{
                keyword.trim()
                  ? '工具、项目、任务等默认内容没有匹配，可以继续搜索提示词或更换关键词。'
                  : '输入关键词开始搜索；不带关键词时显示最近使用与页面。'
              }}
            </div>
            <div v-if="promptReady" class="gs-prompt-panel">
              <button
                type="button"
                class="gs-prompt-btn"
                :class="`is-${promptState}`"
                :disabled="promptState === 'loading' || promptState === 'done'"
                @click="searchPrompts"
              >
                <UIcon
                  :name="
                    promptState === 'loading'
                      ? 'i-heroicons-arrow-path'
                      : promptState === 'done'
                        ? 'i-heroicons-check'
                        : 'i-heroicons-document-text'
                  "
                  :size="14"
                  :class="{ 'animate-spin': promptState === 'loading' }"
                />
                <span>{{ promptActionLabel }}</span>
              </button>
              <span class="gs-prompt-hint">
                <template v-if="promptState === 'idle'"
                  >默认不检索提示词；点击后才查询标题与正文。</template
                >
                <template v-else-if="promptState === 'loading'"
                  >正在按需查询提示词标题和正文…</template
                >
                <template v-else-if="promptState === 'done'">
                  {{ promptGroups.length ? '已追加提示词结果。' : '未找到匹配的提示词。' }}
                </template>
                <template v-else>提示词搜索失败，可点击重试。</template>
              </span>
            </div>
          </template>
        </div>

        <div class="gs-foot">
          <span>↑↓ 选择</span>
          <span>Enter 打开</span>
          <span>Esc 关闭</span>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.gs-mask {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 12vh;
  background: rgba(8, 12, 20, 0.42);
  backdrop-filter: blur(3px);
  overscroll-behavior: contain;
}
.gs-panel {
  width: min(680px, calc(100vw - 48px));
  max-height: 68vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--ds-line);
  border-radius: 14px;
  background: var(--ds-panel);
  box-shadow: 0 24px 80px rgba(0, 0, 0, 0.35);
  font-family: var(--ds-sans);
}
/* Teleport 到 body 后不再继承 .ds-app 的盒模型规则，显式声明一次 */
.gs-panel,
.gs-panel * {
  box-sizing: border-box;
}
.gs-head {
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--ds-line-soft);
  color: var(--ds-text-3);
}
.gs-input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  color: var(--ds-text);
  font-size: 14px;
}
.gs-kbd,
.gs-foot span {
  font-size: 11px;
  color: var(--ds-text-3);
  border: 1px solid var(--ds-line);
  border-radius: 5px;
  padding: 1px 6px;
}
.gs-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--ds-line) transparent;
  padding: 6px 8px 10px;
}
.gs-body::-webkit-scrollbar {
  width: 8px;
}
.gs-body::-webkit-scrollbar-track {
  background: transparent;
}
.gs-body::-webkit-scrollbar-thumb {
  border-radius: 8px;
  background: var(--ds-line);
}
.gs-body::-webkit-scrollbar-thumb:hover {
  background: var(--ds-text-3);
}
.gs-group-title {
  padding: 10px 8px 4px;
  font-size: 11px;
  letter-spacing: 0.04em;
  color: var(--ds-text-3);
}
.gs-group.is-recent-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 5px;
}
.is-recent-grid .gs-group-title {
  grid-column: 1 / -1;
  padding-bottom: 2px;
}
.is-recent-grid .gs-item {
  min-width: 0;
  padding: 8px 9px;
  border: 1px solid transparent;
  background: var(--ds-panel-2);
  transition:
    border-color 0.12s,
    background 0.12s;
}
.is-recent-grid .gs-item:hover {
  border-color: var(--ds-line);
}
.is-recent-grid .gs-item.active {
  border-color: color-mix(in srgb, var(--ds-accent) 35%, var(--ds-line));
  background: var(--ds-accent-soft);
}
.is-recent-grid .gs-item-sub {
  display: none;
}
.gs-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 10px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--ds-text);
  text-align: left;
  cursor: pointer;
}
.gs-item.active {
  background: var(--ds-accent-soft);
}
.gs-item-ico {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  flex: none;
  border-radius: 7px;
  background: var(--ds-panel-2);
  color: var(--ds-accent);
}
.gs-item-main {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.gs-item-title {
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gs-item-snippet {
  font-size: 11px;
  color: var(--ds-text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gs-item-sub {
  flex: none;
  max-width: 160px;
  font-size: 11px;
  color: var(--ds-text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gs-status {
  padding: 26px 12px;
  text-align: center;
  font-size: 12px;
  color: var(--ds-text-3);
}
.gs-prompt-panel {
  display: flex;
  align-items: center;
  gap: 9px;
  flex-wrap: wrap;
  margin: 8px 2px 2px;
  padding: 9px 8px 3px;
  border-top: 1px solid var(--ds-line-soft);
}
.gs-prompt-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 30px;
  padding: 0 10px;
  border: 1px solid color-mix(in srgb, var(--ds-accent) 28%, var(--ds-line));
  border-radius: 8px;
  background: var(--ds-accent-soft);
  color: var(--ds-accent);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition:
    border-color 0.12s,
    background 0.12s,
    opacity 0.12s;
}
.gs-prompt-btn:hover:not(:disabled) {
  border-color: var(--ds-accent);
  background: color-mix(in srgb, var(--ds-accent) 18%, transparent);
}
.gs-prompt-btn:focus-visible {
  outline: 2px solid var(--ds-accent);
  outline-offset: 2px;
}
.gs-prompt-btn:disabled {
  cursor: default;
  opacity: 0.72;
}
.gs-prompt-btn.is-done {
  border-color: var(--ds-line-soft);
  background: var(--ds-panel-2);
  color: var(--ds-text-2);
}
.gs-prompt-btn.is-error {
  border-color: color-mix(in srgb, #e11d48 40%, var(--ds-line));
  background: color-mix(in srgb, #e11d48 9%, transparent);
  color: #e11d48;
}
.gs-prompt-hint {
  min-width: 0;
  flex: 1;
  font-size: 11px;
  line-height: 1.5;
  color: var(--ds-text-3);
}
.gs-foot {
  flex: none;
  display: flex;
  gap: 12px;
  padding: 9px 16px;
  border-top: 1px solid var(--ds-line-soft);
  color: var(--ds-text-3);
}
</style>
