<script setup lang="ts">
/**
 * 全局搜索命令面板（Ctrl / ⌘ + K）。
 *
 * - 第一组是本地页面与工具，后面是主进程 search:query 返回的内容结果；
 * - 输入防抖 200ms，只传短 snippet；
 * - ↑↓ 选择、Enter 打开、Esc / 点背景关闭；
 * - 不执行任何业务写操作，只做 router.push。
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ipcClient } from '../../ipc/client'
import { useWorkbenchStore } from '../../stores/workbenchStore'
import type { SearchGroup, SearchHit } from '../../../../shared/types/search'

interface PaletteHit {
  type: string
  id: string
  title: string
  subtitle: string
  snippet: string
  routeName: string
  routeQuery: Record<string, string>
}

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()

const router = useRouter()
const workbench = useWorkbenchStore()

const keyword = ref('')
const loading = ref(false)
const contentGroups = ref<SearchGroup[]>([])
const activeIndex = ref(0)
const inputRef = ref<HTMLInputElement | null>(null)

const PAGES: PaletteHit[] = [
  { type: 'page', id: 'dashboard', title: '首页总览', subtitle: '页面', snippet: '', routeName: 'dashboard', routeQuery: {} },
  { type: 'page', id: 'project', title: '项目', subtitle: '页面', snippet: '', routeName: 'project', routeQuery: {} },
  { type: 'page', id: 'todo', title: '待办', subtitle: '页面', snippet: '', routeName: 'todo', routeQuery: {} },
  { type: 'page', id: 'tasks', title: '任务', subtitle: '页面', snippet: '', routeName: 'tasks', routeQuery: {} },
  { type: 'page', id: 'tool-manage', title: '工具管理', subtitle: '页面', snippet: '', routeName: 'tool-manage', routeQuery: {} },
  { type: 'page', id: 'settings', title: '应用设置', subtitle: '页面', snippet: '', routeName: 'settings', routeQuery: {} }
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
  return { ...hit }
}

const localGroups = computed<{ key: string; label: string; hits: PaletteHit[] }[]>(() => {
  const k = keyword.value.trim().toLowerCase()
  const pages = PAGES.filter((p) => !k || p.title.toLowerCase().includes(k)).slice(0, 4)
  const tools: PaletteHit[] = k
    ? workbench.enabledTools.value
        .filter((t) => t.name.toLowerCase().includes(k) || t.description.toLowerCase().includes(k))
        .slice(0, 4)
        .map((t) => ({
          type: 'tool',
          id: t.toolId,
          title: t.name,
          subtitle: '工具',
          snippet: t.description,
          routeName: 'tool',
          routeQuery: { id: t.toolId }
        }))
    : []
  const groups: { key: string; label: string; hits: PaletteHit[] }[] = []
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
  return [...localGroups.value, ...content]
})

const flat = computed<PaletteHit[]>(() => groups.value.flatMap((g) => g.hits))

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
  close()
  if (target.type === 'tool') {
    await router.push(`/tools/${target.id}`)
    return
  }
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

function scheduleSearch(): void {
  if (searchTimer) clearTimeout(searchTimer)
  const kw = keyword.value.trim()
  if (!kw) {
    contentGroups.value = []
    loading.value = false
    activeIndex.value = 0
    return
  }
  loading.value = true
  searchTimer = setTimeout(async () => {
    const seq = ++requestSeq
    try {
      const res = await ipcClient.search.query(kw)
      if (seq !== requestSeq) return
      contentGroups.value = res.groups
      activeIndex.value = 0
    } catch {
      if (seq === requestSeq) contentGroups.value = []
    } finally {
      if (seq === requestSeq) loading.value = false
    }
  }, 200)
}

watch(keyword, scheduleSearch)

watch(
  () => props.open,
  async (open) => {
    if (open) {
      keyword.value = ''
      contentGroups.value = []
      activeIndex.value = 0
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
            placeholder="搜索项目 / 任务 / 提示词 / 待办 / 线索 / 资料…（Esc 关闭）"
            maxlength="120"
            @keydown="onKeydown"
          />
          <span class="gs-kbd">Esc</span>
        </div>

        <div class="gs-body">
          <div v-if="loading" class="gs-status">正在搜索…</div>
          <div v-else-if="!flat.length" class="gs-status">
            {{ keyword.trim() ? '没有匹配的内容，换个关键词试试。' : '输入关键词开始搜索；不带关键词时只显示页面与工具。' }}
          </div>
          <template v-else>
            <div v-for="g in groups" :key="g.key" class="gs-group">
              <div class="gs-group-title">{{ g.label }}</div>
              <button
                v-for="h in g.hits"
                :key="h.type + ':' + h.id"
                class="gs-item"
                :class="{ active: indexOfHit(h) === activeIndex }"
                @mouseenter="activeIndex = indexOfHit(h)"
                @click="choose(h)"
              >
                <span class="gs-item-ico"><UIcon :name="TYPE_ICONS[h.type] || 'i-heroicons-magnifying-glass'" :size="14" /></span>
                <span class="gs-item-main">
                  <span class="gs-item-title">{{ h.title }}</span>
                  <span v-if="h.snippet" class="gs-item-snippet">{{ h.snippet }}</span>
                </span>
                <span class="gs-item-sub">{{ h.subtitle || TYPE_LABELS[h.type] }}</span>
              </button>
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
.gs-foot {
  flex: none;
  display: flex;
  gap: 12px;
  padding: 9px 16px;
  border-top: 1px solid var(--ds-line-soft);
  color: var(--ds-text-3);
}
</style>
