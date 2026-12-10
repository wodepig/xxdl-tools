<script setup lang="ts">
/**
 * 统一提示词编辑器（CodeMirror 6）。
 *
 * 只负责「编辑体验」，不持有业务数据：
 *   - v-model 仍是纯文本 Markdown 源文，复制 / 落库 / 草稿契约完全不变；
 *   - 行号、Markdown / 围栏代码块高亮、代码折叠、搜索替换、多光标、撤销栈由 CM6 提供；
 *   - @ 资料提及用 autocompletion 原生补全，替换原 textarea 浮层实现；
 *   - Ctrl / ⌘ + 滚轮通过 fontResize 事件交给父组件，共享现有字号偏好；
 *   - 主题全部映射到 --ds-*，不引 Worker、不依赖 CDN、不改 CSP。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { basicSetup } from 'codemirror'
import { EditorView, keymap, placeholder as cmPlaceholder } from '@codemirror/view'
import { Compartment, EditorState, Prec } from '@codemirror/state'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { HighlightStyle, indentUnit, LanguageDescription, syntaxHighlighting } from '@codemirror/language'
import {
  autocompletion,
  startCompletion,
  closeCompletion,
  completionStatus,
  moveCompletionSelection,
  acceptCompletion,
  setSelectedCompletion,
  selectedCompletionIndex,
  type CompletionResult,
  type CompletionSource
} from '@codemirror/autocomplete'
import { openSearchPanel } from '@codemirror/search'
import { tags } from '@lezer/highlight'
import type { ProjectAsset } from '../../../../shared/types/project'
import { ASSET_CATEGORY_LABELS } from '../../../../shared/types/project'
import { assetMentionText, scoreProjectAsset } from './form-utils'

const props = withDefaults(
  defineProps<{
    modelValue: string
    fontSize?: number
    assets?: ProjectAsset[]
    scope?: 'project' | 'public'
    placeholder?: string
    readonly?: boolean
    /** 父级保存状态文案，显示在编辑器底部状态栏 */
    status?: string
    /** 是否在工具栏显示「保存」按钮（父级已有底部主按钮时关掉，避免两个保存入口） */
    showSave?: boolean
  }>(),
  {
    fontSize: 13,
    assets: () => [],
    scope: 'project',
    placeholder: '',
    readonly: false,
    status: '',
    showSave: true
  }
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
  /** @ 提及插入了某条资料：父级据此累加使用热度 */
  'asset-used': [assetId: string]
  save: []
  fontResize: [delta: number]
  openPhrases: []
}>()

const hostRef = ref<HTMLElement | null>(null)
const view = shallowRef<EditorView | null>(null)
const cursor = ref({ line: 1, col: 1 })
const docLength = ref(props.modelValue.length)
const scopeLabel = computed(() => (props.scope === 'public' ? '公共资料' : '本项目资料'))

const readonlyCompartment = new Compartment()
const placeholderCompartment = new Compartment()
/** 父级回写 v-model 时整文替换，不触发 update 回环 */
let syncingExternal = false

// ——— 双主题：颜色只引用 --ds-*，light / dark 由 html[data-theme] 切换 ———

const editorThemeSpec = {
  '&': {
    color: 'var(--ds-text)',
    backgroundColor: 'var(--ds-panel)',
    fontSize: 'inherit',
    height: '100%'
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'var(--ds-mono)',
    lineHeight: '1.75',
    overflow: 'auto'
  },
  '.cm-content': {
    padding: '12px 0',
    caretColor: 'var(--ds-accent)'
  },
  '.cm-line': { padding: '0 14px', minHeight: '1.75em' },
  '.cm-gutters': {
    backgroundColor: 'var(--ds-panel-2)',
    color: 'var(--ds-text-3)',
    borderRight: '1px solid var(--ds-line)',
    minWidth: '38px'
  },
  '.cm-lineNumbers .cm-gutterElement': {
    padding: '0 8px 0 6px',
    minWidth: '28px',
    // 空行也必须有行高，否则某些字体/缩放组合下 gutter 行号会塌成 0 高
    minHeight: '1.75em',
    lineHeight: '1.75'
  },
  '.cm-lineNumbers .cm-gutterElement:first-child': {
    minHeight: '0'
  },
  '.cm-foldGutter .cm-gutterElement': { padding: '0 3px' },
  '.cm-activeLineGutter': {
    backgroundColor: 'var(--ds-accent-soft)',
    color: 'var(--ds-text-2)'
  },
  '.cm-activeLine': { backgroundColor: 'var(--ds-accent-soft)' },
  // 选区用中性半透明；!important 用来压过基础主题的 `.cm-content :focus::selection { background: highlight }`
  '&.cm-focused .cm-content ::selection, .cm-content ::selection, .cm-content::selection': {
    backgroundColor: 'var(--ds-sel-bg) !important'
  },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
    backgroundColor: 'var(--ds-sel-bg) !important'
  },
  '.cm-selectionMatch': { backgroundColor: 'var(--ds-accent-soft)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--ds-accent)' },
  '.cm-foldPlaceholder': {
    backgroundColor: 'var(--ds-panel-2)',
    border: '1px solid var(--ds-line)',
    color: 'var(--ds-text-3)',
    borderRadius: '4px',
    padding: '0 4px'
  },
  '.cm-tooltip': {
    backgroundColor: 'var(--ds-panel)',
    border: '1px solid var(--ds-line)',
    borderRadius: '8px',
    boxShadow: 'var(--ds-shadow)',
    color: 'var(--ds-text)',
    overflow: 'hidden'
  },
  '.cm-tooltip-autocomplete > ul': {
    maxHeight: '240px',
    fontFamily: 'var(--ds-sans)'
  },
  '.cm-tooltip-autocomplete > ul > li': { padding: '6px 10px' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    backgroundColor: 'var(--ds-accent-soft)',
    color: 'var(--ds-accent)'
  },
  '.cm-tooltip-autocomplete > ul > completion-section': {
    padding: '5px 10px 3px',
    color: 'var(--ds-text-3)',
    fontSize: '10.5px',
    borderBottom: '1px solid var(--ds-line-soft)'
  },
  '.cm-completionLabel': { color: 'var(--ds-text)' },
  '.cm-completionDetail': {
    color: 'var(--ds-text-3)',
    fontStyle: 'normal'
  },
  '.cm-panels': {
    backgroundColor: 'var(--ds-panel-2)',
    color: 'var(--ds-text)'
  },
  '.cm-search': { padding: '8px 10px', fontSize: '12px' },
  '.cm-search input, .cm-textfield': {
    backgroundColor: 'var(--ds-panel)',
    color: 'var(--ds-text)',
    border: '1px solid var(--ds-line)',
    borderRadius: '5px',
    padding: '3px 6px',
    outline: 'none'
  },
  '.cm-search input:focus, .cm-textfield:focus': { borderColor: 'var(--ds-accent)' },
  '.cm-search button, .cm-button': {
    background: 'var(--ds-panel)',
    color: 'var(--ds-text-2)',
    border: '1px solid var(--ds-line)',
    borderRadius: '5px',
    padding: '3px 7px',
    cursor: 'pointer'
  },
  '.cm-search button:hover, .cm-button:hover': {
    background: 'var(--ds-accent-soft)',
    color: 'var(--ds-accent)'
  }
}

const markdownHighlight = HighlightStyle.define([
  { tag: tags.heading1, color: 'var(--ds-accent)', fontWeight: '700' },
  { tag: tags.heading2, color: 'var(--ds-accent)', fontWeight: '700' },
  { tag: tags.heading3, color: 'var(--ds-accent)', fontWeight: '600' },
  { tag: tags.heading4, color: 'var(--ds-accent)', fontWeight: '600' },
  { tag: tags.heading5, color: 'var(--ds-accent)', fontWeight: '600' },
  { tag: tags.heading6, color: 'var(--ds-accent)', fontWeight: '600' },
  { tag: tags.strong, color: 'var(--ds-text)', fontWeight: '700' },
  { tag: tags.emphasis, color: 'var(--ds-text)', fontStyle: 'italic' },
  { tag: tags.strikethrough, color: 'var(--ds-text-3)', textDecoration: 'line-through' },
  { tag: tags.link, color: 'var(--ds-sky)', textDecoration: 'underline' },
  { tag: tags.url, color: 'var(--ds-sky)', textDecoration: 'underline' },
  { tag: tags.monospace, color: 'var(--ds-purple)' },
  { tag: tags.quote, color: 'var(--ds-text-3)', fontStyle: 'italic' },
  { tag: tags.list, color: 'var(--ds-accent)' },
  { tag: tags.contentSeparator, color: 'var(--ds-text-3)' },
  { tag: tags.keyword, color: 'var(--ds-purple)' },
  { tag: tags.string, color: 'var(--ds-green)' },
  { tag: tags.number, color: 'var(--ds-amber)' },
  { tag: tags.bool, color: 'var(--ds-amber)' },
  { tag: tags.null, color: 'var(--ds-amber)' },
  { tag: tags.atom, color: 'var(--ds-amber)' },
  { tag: tags.function(tags.variableName), color: 'var(--ds-sky)' },
  { tag: tags.definition(tags.variableName), color: 'var(--ds-sky)' },
  { tag: tags.typeName, color: 'var(--ds-green)' },
  { tag: tags.className, color: 'var(--ds-amber)' },
  { tag: tags.propertyName, color: 'var(--ds-sky)' },
  { tag: tags.comment, color: 'var(--ds-text-3)', fontStyle: 'italic' },
  { tag: tags.operator, color: 'var(--ds-rose)' },
  { tag: tags.meta, color: 'var(--ds-text-3)' },
  { tag: tags.invalid, color: 'var(--ds-rose)' }
])

// ——— @ 资料提及：把 @ 后的内容当资料库筛选条件（支持多词） ———

const MENTION_QUERY_RE = /@([^\n@]*)$/
const MENTION_VALID_TEXT = /^@[^\n@]*$/

/**
 * 用 from/to 之间的 @query 现算补全结果。
 * 关键：filter:false 时 CM6 不会自己再过滤，也不会重新调用 source；
 * 必须提供 update，在每次输入/删除后同步重算，@ 后的内容才是真正的筛选条件。
 */
function buildMentionResult(from: number, to: number, query: string): CompletionResult {
  const assets = props.assets.filter((a) => !a.isArchived && !a.isDeleted)
  const matched = assets
    .map((asset) => ({ asset, score: scoreProjectAsset(asset, query) }))
    .filter((entry) => entry.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.asset.sortOrder - b.asset.sortOrder ||
        a.asset.id.localeCompare(b.asset.id)
    )
  const total = matched.length
  const shown = matched.slice(0, 60)
  const section = query
    ? `搜索「${query}」 · ${total} 条${total > shown.length ? `（显示前 ${shown.length}）` : ''}`
    : `${scopeLabel.value} · ${total} 条${total > shown.length ? `（显示前 ${shown.length}）` : ''}`

  const result: CompletionResult = {
    from,
    to,
    filter: false,
    options: shown.length
      ? shown.map(({ asset }) => ({
          label: asset.label,
          // 详情展示：正文前 40 字 + 分类，便于判断是不是要的那段
          detail: `${asset.content.trim().slice(0, 40) || '（空正文）'} · ${ASSET_CATEGORY_LABELS[asset.category]}`,
          section,
          // 用函数形式 apply：插入正文并通知父级累加该资料的使用热度
          apply: (view, _completion, applyFrom, applyTo) => {
            const text = assetMentionText(asset)
            view.dispatch({
              changes: { from: applyFrom, to: applyTo, insert: text },
              selection: { anchor: applyFrom + text.length },
              scrollIntoView: true
            })
            emit('asset-used', asset.id)
          },
          type: 'text' as const
        }))
      : [
          {
            label: assets.length ? '没有匹配的资料' : `暂无${scopeLabel.value}`,
            detail: assets.length
              ? `「${query}」没有命中；换个关键词，或先去资料库添加`
              : props.scope === 'public'
                ? '先在资料库添加公共资料，再输入 @ 引用'
                : '先在项目资料库添加资料，再输入 @ 引用',
            section,
            apply: () => {},
            type: 'text' as const
          }
        ],
    // 输入/删除时同步重算；text 必须是 @ + 查询词，且不能跨行/嵌套 @。
    update: (current, nextFrom, nextTo, context) => {
      const text = context.state.sliceDoc(nextFrom, nextTo)
      if (!MENTION_VALID_TEXT.test(text)) return null
      const nextQuery = text.slice(1).trim()
      if (nextQuery === query) return current
      return buildMentionResult(nextFrom, nextTo, nextQuery)
    }
  }
  return result
}

const mentionSource: CompletionSource = (context) => {
  const match = context.matchBefore(MENTION_QUERY_RE)
  if (!match) return null
  const from = match.from
  // 邮箱 / 普通单词中间的 @ 不触发
  const prev = from > 0 ? context.state.doc.sliceString(from - 1, from) : ''
  if (prev && /[A-Za-z0-9._-]/.test(prev)) return null
  return buildMentionResult(from, context.pos, (match[1] ?? '').trim())
}

// ——— 编辑动作 ———

function focus(): void {
  view.value?.focus()
}
function refresh(): void {
  view.value?.requestMeasure()
}
function getView(): EditorView | null {
  return view.value
}
function getSelectionText(): string {
  const v = view.value
  if (!v) return ''
  const range = v.state.selection.main
  return v.state.doc.sliceString(range.from, range.to)
}
function insertText(text: string): void {
  const v = view.value
  if (!v || !text) return
  const range = v.state.selection.main
  v.dispatch({
    changes: { from: range.from, to: range.to, insert: text },
    selection: { anchor: range.from + text.length },
    scrollIntoView: true
  })
  v.focus()
}
/** 全选当前提示词（工具栏按钮/任务行全选共用） */
function selectAll(): void {
  const v = view.value
  if (!v) return
  v.dispatch({
    selection: { anchor: 0, head: v.state.doc.length },
    scrollIntoView: true
  })
  v.focus()
}
function wrapSelection(before: string, after: string, emptyText: string): void {
  const v = view.value
  if (!v) return
  const range = v.state.selection.main
  const selected = v.state.doc.sliceString(range.from, range.to) || emptyText
  const text = before + selected + after
  v.dispatch({
    changes: { from: range.from, to: range.to, insert: text },
    selection: {
      anchor: range.from + before.length,
      head: range.from + before.length + selected.length
    },
    scrollIntoView: true
  })
  v.focus()
}
function toggleLinePrefix(prefix: string): void {
  const v = view.value
  if (!v) return
  const range = v.state.selection.main
  const startLine = v.state.doc.lineAt(range.from)
  const endLine = v.state.doc.lineAt(range.to)
  const lines: string[] = []
  for (let n = startLine.number; n <= endLine.number; n++) {
    lines.push(v.state.doc.line(n).text)
  }
  const allHave = lines.every((line) => line.startsWith(prefix))
  const next = lines
    .map((line) => (allHave ? line.slice(prefix.length) : prefix + line))
    .join('\n')
  v.dispatch({
    changes: { from: startLine.from, to: endLine.to, insert: next },
    selection: { anchor: startLine.from, head: startLine.from + next.length },
    scrollIntoView: true
  })
  v.focus()
}
function insertLink(): void {
  const v = view.value
  if (!v) return
  const range = v.state.selection.main
  const label = v.state.doc.sliceString(range.from, range.to) || '链接文字'
  const text = `[${label}](https://)`
  v.dispatch({
    changes: { from: range.from, to: range.to, insert: text },
    selection: { anchor: range.from + label.length + 3, head: range.from + text.length - 1 },
    scrollIntoView: true
  })
  v.focus()
}
function insertMention(): void {
  insertText('@')
  if (view.value) void nextTick(() => startCompletion(view.value!))
}
function updateCursor(): void {
  const v = view.value
  if (!v) return
  const head = v.state.selection.main.head
  const line = v.state.doc.lineAt(head)
  cursor.value = { line: line.number, col: head - line.from + 1 }
  docLength.value = v.state.doc.length
}

function withCompletion(
  command: (view: EditorView) => boolean
): (view: EditorView) => boolean {
  return (view) => (completionStatus(view.state) === 'active' ? command(view) : false)
}

/** Tab：补全面板打开时直接选第一条，而不是先移动当前高亮项 */
function acceptFirstCompletion(view: EditorView): boolean {
  if (completionStatus(view.state) !== 'active') return false
  if (selectedCompletionIndex(view.state) !== 0) {
    view.dispatch({ effects: setSelectedCompletion(0) })
  }
  return acceptCompletion(view)
}

const customKeymap = keymap.of([
  // @ 补全面板的键盘操作：上下移动 / Enter 确认 / Tab 直接取第一条
  { key: 'ArrowDown', run: withCompletion(moveCompletionSelection(true)) },
  { key: 'ArrowUp', run: withCompletion(moveCompletionSelection(false)) },
  { key: 'PageDown', run: withCompletion(moveCompletionSelection(true, 'page')) },
  { key: 'PageUp', run: withCompletion(moveCompletionSelection(false, 'page')) },
  { key: 'Enter', run: withCompletion(acceptCompletion) },
  { key: 'Tab', run: acceptFirstCompletion },
  { key: 'Escape', run: withCompletion(closeCompletion) },
  {
    key: 'Mod-s',
    run: () => {
      emit('save')
      return true
    }
  },
  {
    key: 'Mod-b',
    run: () => {
      wrapSelection('**', '**', '粗体文本')
      return true
    }
  },
  {
    key: 'Mod-i',
    run: () => {
      wrapSelection('*', '*', '斜体文本')
      return true
    }
  },
  {
    key: 'Mod-k',
    run: () => {
      insertLink()
      return true
    }
  }
])

/** 只内置提示词里常见的围栏语言，按需动态加载，不带无关语言分块 */
const codeLanguages = [
  LanguageDescription.of({
    name: 'JavaScript',
    alias: ['js', 'jsx', 'ts', 'typescript', 'tsx'],
    load: async () => (await import('@codemirror/lang-javascript')).javascript({ typescript: true, jsx: true })
  }),
  LanguageDescription.of({
    name: 'Python',
    alias: ['py'],
    load: async () => (await import('@codemirror/lang-python')).python()
  }),
  LanguageDescription.of({
    name: 'JSON',
    load: async () => (await import('@codemirror/lang-json')).json()
  }),
  LanguageDescription.of({
    name: 'HTML',
    alias: ['htm'],
    load: async () => (await import('@codemirror/lang-html')).html()
  }),
  LanguageDescription.of({
    name: 'CSS',
    load: async () => (await import('@codemirror/lang-css')).css()
  }),
  LanguageDescription.of({
    name: 'SQL',
    load: async () => (await import('@codemirror/lang-sql')).sql()
  }),
  LanguageDescription.of({
    name: 'XML',
    alias: ['svg'],
    load: async () => (await import('@codemirror/lang-xml')).xml()
  }),
  LanguageDescription.of({
    name: 'YAML',
    alias: ['yml'],
    load: async () => (await import('@codemirror/lang-yaml')).yaml()
  }),
  LanguageDescription.of({
    name: 'C++',
    alias: ['cpp', 'cxx', 'cc', 'hpp', 'h'],
    load: async () => (await import('@codemirror/lang-cpp')).cpp()
  }),
  LanguageDescription.of({
    name: 'Java',
    load: async () => (await import('@codemirror/lang-java')).java()
  }),
  LanguageDescription.of({
    name: 'Go',
    alias: ['golang'],
    load: async () => (await import('@codemirror/lang-go')).go()
  }),
  LanguageDescription.of({
    name: 'Rust',
    alias: ['rs'],
    load: async () => (await import('@codemirror/lang-rust')).rust()
  }),
  LanguageDescription.of({
    name: 'PHP',
    load: async () => (await import('@codemirror/lang-php')).php()
  })
]

const extensions = [
  Prec.highest(customKeymap),
  basicSetup,
  EditorView.theme(editorThemeSpec),
  // 软换行：长行折在当前可视宽度内，不再向右无限延伸
  EditorView.lineWrapping,
  markdown({ base: markdownLanguage, codeLanguages }),
  syntaxHighlighting(markdownHighlight),
  indentUnit.of('  '),
  EditorState.tabSize.of(2),
  placeholderCompartment.of(cmPlaceholder(props.placeholder)),
  readonlyCompartment.of(EditorView.editable.of(!props.readonly)),
  autocompletion({
    override: [mentionSource],
    activateOnTyping: true,
    defaultKeymap: false,
    maxRenderedOptions: 60
  }),
  EditorView.domEventHandlers({
    wheel(event) {
      if (!event.ctrlKey && !event.metaKey) return false
      event.preventDefault()
      emit('fontResize', event.deltaY < 0 ? 1 : -1)
      return true
    }
  }),
  EditorView.updateListener.of((update) => {
    if (update.docChanged && !syncingExternal) {
      emit('update:modelValue', update.state.doc.toString())
    }
    if (update.selectionSet || update.docChanged) updateCursor()
  })
]

onMounted(() => {
  if (!hostRef.value) return
  const state = EditorState.create({ doc: props.modelValue, extensions })
  view.value = new EditorView({ state, parent: hostRef.value })
  updateCursor()
})

onBeforeUnmount(() => {
  view.value?.destroy()
  view.value = null
})

watch(
  () => props.modelValue,
  (value) => {
    const v = view.value
    if (!v || syncingExternal) return
    if (v.state.doc.toString() === value) return
    const head = v.state.selection.main.head
    syncingExternal = true
    v.dispatch({
      changes: { from: 0, to: v.state.doc.length, insert: value },
      selection: { anchor: Math.min(head, value.length) },
      scrollIntoView: false
    })
    syncingExternal = false
    docLength.value = value.length
    updateCursor()
  }
)

watch(
  () => props.readonly,
  (readonly) => {
    view.value?.dispatch({
      effects: readonlyCompartment.reconfigure(EditorView.editable.of(!readonly))
    })
  }
)

watch(
  () => props.placeholder,
  (text) => {
    view.value?.dispatch({
      effects: placeholderCompartment.reconfigure(cmPlaceholder(text))
    })
  }
)

defineExpose({ focus, refresh, getView, getSelectionText, insertText, selectAll })
</script>

<template>
  <div class="pe-root" :style="{ fontSize: fontSize + 'px' }">
    <div class="pe-toolbar" role="toolbar" aria-label="Markdown 编辑器工具栏">
      <button type="button" class="pe-tool pe-tool-strong" title="粗体（Ctrl / ⌘ + B）" @mousedown.prevent @click="wrapSelection('**', '**', '粗体文本')">B</button>
      <button type="button" class="pe-tool pe-tool-italic" title="斜体（Ctrl / ⌘ + I）" @mousedown.prevent @click="wrapSelection('*', '*', '斜体文本')">I</button>
      <button type="button" class="pe-tool" title="行内代码" @mousedown.prevent @click="wrapSelection('`', '`', '代码')">&lt;/&gt;</button>
      <button type="button" class="pe-tool" title="代码块" @mousedown.prevent @click="wrapSelection('```\n', '\n```', '代码')">代码块</button>
      <span class="pe-tool-sep" />
      <button type="button" class="pe-tool" title="一级标题" @mousedown.prevent @click="toggleLinePrefix('# ')">H1</button>
      <button type="button" class="pe-tool" title="二级标题" @mousedown.prevent @click="toggleLinePrefix('## ')">H2</button>
      <button type="button" class="pe-tool" title="无序列表" @mousedown.prevent @click="toggleLinePrefix('- ')">• 列表</button>
      <button type="button" class="pe-tool" title="有序列表" @mousedown.prevent @click="toggleLinePrefix('1. ')">1. 列表</button>
      <button type="button" class="pe-tool" title="引用" @mousedown.prevent @click="toggleLinePrefix('> ')">引用</button>
      <button type="button" class="pe-tool" title="插入链接（Ctrl / ⌘ + K）" @mousedown.prevent @click="insertLink">链接</button>
      <span class="pe-tool-sep" />
      <button type="button" class="pe-tool" :title="`插入 @，检索${scopeLabel}`" @mousedown.prevent @click="insertMention">@</button>
      <button type="button" class="pe-tool" title="插入快捷短语" @mousedown.prevent @click="emit('openPhrases')">短语</button>
      <button type="button" class="pe-tool" title="查找 / 替换（Ctrl / ⌘ + F）" @mousedown.prevent @click="view && openSearchPanel(view)">查找</button>
      <button type="button" class="pe-tool" title="全选当前提示词（Ctrl / ⌘ + A）" @mousedown.prevent @click="selectAll">全选</button>
      <span class="pe-tool-spacer" />
      <button
        v-if="showSave"
        type="button"
        class="pe-tool pe-tool-save"
        title="立即保存（Ctrl / ⌘ + S）"
        @mousedown.prevent
        @click="emit('save')"
      >
        保存
      </button>
    </div>

    <div ref="hostRef" class="pe-editor" />

    <div class="pe-status">
      <span>Ln {{ cursor.line }}, Col {{ cursor.col }}</span>
      <span>{{ docLength }} 字符</span>
      <span>Markdown</span>
      <span v-if="status" class="pe-status-msg">{{ status }}</span>
    </div>
  </div>
</template>
