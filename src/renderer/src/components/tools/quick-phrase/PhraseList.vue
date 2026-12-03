<script setup lang="ts">
import type {
  QuickPhraseItem,
  QuickPhraseItemStats,
  QuickPhraseLoadedGroup,
  QuickPhraseGroupSummary,
  QuickPhraseSearchResult,
  QuickPhraseSearchScope
} from '../../../../../shared/types/quick-phrase'

const ACCENT = '#6366f1'

defineProps<{
  loading: boolean
  searchScope: QuickPhraseSearchScope
  searchQuery: string
  globalLoading: boolean
  globalResults: QuickPhraseSearchResult[]
  globalTotal: number
  globalTruncated: boolean
  loaded: QuickPhraseLoadedGroup | null
  groups: QuickPhraseGroupSummary[]
  favoriteOnly: boolean
  visibleItems: QuickPhraseItem[]
  highlightedId: string
  draggingId: string
  dragOverId: string
  dragEnabled: boolean
  batchMode: boolean
  selectedIds: Set<string>
  expandedIds: Set<string>
  hotkeyLabelByItemId: Map<string, string>
  segments: (text: string) => { text: string; hit: boolean }[]
  excerpt: (text: string, max?: number) => string
  statsOf: (itemId: string) => QuickPhraseItemStats
  formatTime: (iso: string | null) => string
  isCopied: (item: QuickPhraseItem) => boolean
  isLongContent: (item: QuickPhraseItem) => boolean
}>()

const emit = defineEmits<{
  jump: [r: QuickPhraseSearchResult]
  'drag-start': [e: DragEvent, id: string]
  'drag-over': [e: DragEvent, id: string]
  'drag-end': []
  drop: [id: string]
  'toggle-select': [id: string]
  'row-dblclick': [item: QuickPhraseItem]
  'toggle-flag': [item: QuickPhraseItem, field: 'pinned' | 'favorite']
  'toggle-expand': [id: string]
  copy: [item: QuickPhraseItem]
  'copy-dialog': [item: QuickPhraseItem]
  'hotkey-for': [item: QuickPhraseItem]
  edit: [item: QuickPhraseItem]
  delete: [ids: string[]]
}>()
</script>

<template>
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
                @click="emit('jump', r)"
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
              @dragstart="emit('drag-start', $event, item.id)"
              @dragover="emit('drag-over', $event, item.id)"
              @dragend="emit('drag-end')"
              @drop.prevent="emit('drop', item.id)"
            >
              <div class="flex items-start gap-2.5">
                <input
                  v-if="batchMode"
                  type="checkbox"
                  class="qp-check"
                  :checked="selectedIds.has(item.id)"
                  @change="emit('toggle-select', item.id)"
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
                <div class="min-w-0 flex-1" @dblclick="emit('row-dblclick', item)">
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
                      @click.stop="emit('toggle-flag', item, 'pinned')"
                      @dblclick.stop
                    >
                      <UIcon name="i-heroicons-bookmark" size="14" />
                    </button>
                    <button
                      class="qp-flag"
                      :class="{ 'is-on-fav': item.favorite }"
                      :title="item.favorite ? '取消收藏' : '收藏'"
                      @click.stop="emit('toggle-flag', item, 'favorite')"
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
                    @click.stop="emit('toggle-expand', item.id)"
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
                    @click.stop="emit('copy', item)"
                    @dblclick.stop
                  >
                    <UIcon :name="isCopied(item) ? 'i-heroicons-check' : 'i-heroicons-clipboard-document'" size="17" />
                    <span>{{ isCopied(item) ? '已复制' : '复制' }}</span>
                  </button>
                  <div class="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                    <button
                      class="qp-act"
                      title="编辑后复制"
                      @click.stop="emit('copy-dialog', item)"
                      @dblclick.stop
                    >
                      <UIcon name="i-heroicons-clipboard-document-check" size="17" />
                    </button>
                    <button
                      class="qp-act"
                      :class="{ 'is-on': !!hotkeyLabelByItemId.get(item.id) }"
                      :title="hotkeyLabelByItemId.get(item.id) ? `已绑定 ${hotkeyLabelByItemId.get(item.id)}` : '绑定快捷键'"
                      @click.stop="emit('hotkey-for', item)"
                      @dblclick.stop
                    >
                      <UIcon name="i-heroicons-command-line" size="17" />
                    </button>
                    <button class="qp-act" title="编辑" @click.stop="emit('edit', item)" @dblclick.stop>
                      <UIcon name="i-heroicons-pencil-square" size="17" />
                    </button>
                    <button class="qp-act qp-act-danger" title="删除" @click.stop="emit('delete', [item.id])" @dblclick.stop>
                      <UIcon name="i-heroicons-trash" size="17" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
</template>
