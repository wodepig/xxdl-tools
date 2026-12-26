<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  analyzeUrl,
  convertUrlEncoding,
  formatQueryEntries,
  parseQueryEntries,
  UrlFormatError,
  type UrlQueryEntry
} from '../../../../shared/urlFormatter'
import { useQuickClipboard } from '../../composables/useQuickClipboard'

const { copiedKey, notice, copyText, pasteText } = useQuickClipboard()
const input = ref('')
const mode = ref<'url' | 'query'>('url')

const parsed = computed<{ analysis: ReturnType<typeof analyzeUrl> | null; error: string }>(() => {
  if (!input.value.trim()) return { analysis: null, error: '' }
  try {
    return { analysis: analyzeUrl(input.value), error: '' }
  } catch (error) {
    return { analysis: null, error: error instanceof UrlFormatError ? error.message : String(error) }
  }
})
const queryEntries = computed<UrlQueryEntry[]>(() => {
  if (!input.value.trim()) return []
  try {
    return parseQueryEntries(input.value)
  } catch {
    return []
  }
})
const queryFormatted = computed(() => formatQueryEntries(queryEntries.value))

async function pasteInput(): Promise<void> {
  const text = await pasteText()
  if (text !== null) input.value = text
}
function clearInput(): void {
  input.value = ''
}

const encInput = ref('')
const encOutput = ref('')
const encError = ref('')
const encScope = ref<'component' | 'uri'>('component')
const encDirection = ref<'encode' | 'decode'>('encode')
function transformUrl(): void {
  encError.value = ''
  if (!encInput.value) {
    encOutput.value = ''
    return
  }
  try {
    encOutput.value = convertUrlEncoding(encInput.value, encDirection.value, encScope.value)
  } catch (error) {
    encOutput.value = ''
    encError.value = error instanceof Error ? error.message : String(error)
  }
}
async function pasteEnc(): Promise<void> {
  const text = await pasteText()
  if (text === null) return
  encInput.value = text
  transformUrl()
}
function swapEncoding(): void {
  const from = encOutput.value
  encDirection.value = encDirection.value === 'encode' ? 'decode' : 'encode'
  encInput.value = from || encInput.value
  transformUrl()
}
</script>

<template>
  <div class="tool-page tt-page tool-url-formatter" style="--tt-accent:#0ea5e9">
    <div class="tt-hero">
      <div>
        <h1>URL 格式化工具</h1>
        <p>只在本地拆解 URL 和查询参数，帮助看清编码后的内容，不会访问链接。粘贴后立即整理，也可单独转换百分号编码。</p>
      </div>
      <span class="tt-pill">本地解析</span>
    </div>

    <div class="tt-grid">
      <section class="tt-card">
        <div class="tt-card-head">
          <h2><span class="tt-dot" />输入与解析模式</h2>
          <div class="tt-seg" role="group" aria-label="输入类型">
            <button :class="{ active: mode === 'url' }" @click="mode = 'url'">完整 URL</button>
            <button :class="{ active: mode === 'query' }" @click="mode = 'query'">查询参数</button>
          </div>
        </div>
        <div class="tt-card-body">
          <div class="tt-field">
            <div class="tt-label">
              <span>{{ mode === 'url' ? 'URL（包含协议）' : '查询字符串（可带 ?）' }}</span>
              <span class="tt-actions">
                <button class="tt-btn sm" @click="pasteInput">粘贴</button>
                <button class="tt-btn sm" :disabled="!input" @click="clearInput">清空</button>
              </span>
            </div>
            <textarea
              v-model="input"
              class="tt-textarea"
              :placeholder="mode === 'url' ? 'https://example.com/search?q=%E4%B8%AD%E6%96%87&page=2#result' : 'q=%E4%B8%AD%E6%96%87&page=2&tag=a&tag=b'"
              spellcheck="false"
            />
          </div>
          <div v-if="mode === 'url' && parsed.error" class="tt-error">{{ parsed.error }}</div>
          <div v-if="mode === 'query' && input && !queryEntries.length && !input.includes('=')" class="tt-hint">
            没有发现查询参数；可以输入 a=1&b=2 这样的内容。
          </div>
          <div class="tt-actions">
            <span class="tt-hint">{{ input.length }} 字符 · 原始输入不会被改写</span>
          </div>
        </div>
      </section>

      <section v-if="mode === 'url'" class="tt-card">
        <div class="tt-card-head">
          <h2><span class="tt-dot" />标准化与结构化结果</h2>
          <button v-if="parsed.analysis" class="tt-btn sm" :class="{ 'is-copied': copiedKey === 'normalized' }" @click="copyText(parsed.analysis.normalized, 'normalized', '标准化 URL')">
            {{ copiedKey === 'normalized' ? '已复制' : '复制标准化 URL' }}
          </button>
        </div>
        <div class="tt-card-body">
          <div v-if="!parsed.analysis && !parsed.error" class="tt-hint">粘贴一个 URL 后在这里查看标准化结果和各组成部分。</div>
          <template v-if="parsed.analysis">
            <div>
              <div class="tt-label"><span>标准化 URL</span></div>
              <div class="tt-output">{{ parsed.analysis.normalized }}</div>
            </div>
            <dl class="tt-kv">
              <template v-for="item in [
                ['协议', parsed.analysis.protocol],
                ['主机', parsed.analysis.hostname],
                ['端口', parsed.analysis.port || '（默认）'],
                ['路径', parsed.analysis.pathname || '/'],
                ['查询', parsed.analysis.query || '（无）'],
                ['锚点', parsed.analysis.hash || '（无）'],
                ...(parsed.analysis.username ? [['用户', parsed.analysis.username]] : [])
              ]" :key="item[0]">
                <dt>{{ item[0] }}</dt>
                <dd class="tt-inline">
                  <span>{{ item[1] }}</span>
                  <button class="tt-btn sm" :disabled="!item[1] || item[1].startsWith('（')" @click="copyText(String(item[1]), 'field-' + item[0], String(item[0]))">复制</button>
                </dd>
              </template>
            </dl>
            <div v-if="parsed.analysis.password" class="tt-hint">该 URL 包含用户信息片段；格式化结果会展示原始内容，请留意截图或分享风险。</div>
            <div class="tt-divider" />
            <div>
              <div class="tt-label">
                <span>可读格式化文本</span>
                <button class="tt-btn sm" :class="{ 'is-copied': copiedKey === 'formatted' }" @click="copyText(parsed.analysis.formatted, 'formatted', '格式化文本')">
                  {{ copiedKey === 'formatted' ? '已复制' : '复制格式化文本' }}
                </button>
              </div>
              <div class="tt-output">{{ parsed.analysis.formatted }}</div>
            </div>
          </template>
        </div>
      </section>

      <section v-if="mode === 'query'" class="tt-card">
        <div class="tt-card-head">
          <h2><span class="tt-dot" />查询参数 · {{ queryEntries.length }} 项</h2>
          <button v-if="queryEntries.length" class="tt-btn sm" :class="{ 'is-copied': copiedKey === 'query-formatted' }" @click="copyText(queryFormatted, 'query-formatted', '格式化参数')">
            {{ copiedKey === 'query-formatted' ? '已复制' : '复制全部' }}
          </button>
        </div>
        <div class="tt-card-body">
          <div v-if="!queryEntries.length" class="tt-hint">解析后的参数会按原始顺序列在这里，重复 key 分别保留。</div>
          <div v-for="entry in queryEntries" :key="entry.index" class="tt-param">
            <span class="tt-param-index">{{ entry.index }}</span>
            <div class="tt-param-code">
              <div><span class="tt-muted">解码</span> {{ entry.key || '（空）' }} {{ entry.hasEquals ? '=' : '（无值）' }} {{ entry.value }}</div>
              <div class="tt-param-raw">原始 {{ entry.rawKey }}{{ entry.hasEquals ? '=' + entry.rawValue : '' }}</div>
            </div>
            <div class="tt-actions">
              <button class="tt-btn sm" :disabled="!entry.key" @click="copyText(entry.key, 'k' + entry.index, '参数名')">复制名</button>
              <button class="tt-btn sm" :disabled="!entry.value" @click="copyText(entry.value, 'v' + entry.index, '参数值')">复制值</button>
            </div>
          </div>
        </div>
      </section>
    </div>

    <section class="tt-card">
      <div class="tt-card-head">
        <h2><span class="tt-dot" />百分号编码 / 解码</h2>
        <span class="tt-hint">与上方 URL 解析互不影响</span>
      </div>
      <div class="tt-card-body">
        <div class="tt-tools">
          <div class="tt-inline">
            <div class="tt-seg">
              <button :class="{ active: encDirection === 'encode' }" @click="encDirection = 'encode'; transformUrl()">编码</button>
              <button :class="{ active: encDirection === 'decode' }" @click="encDirection = 'decode'; transformUrl()">解码</button>
            </div>
            <div class="tt-seg">
              <button :class="{ active: encScope === 'component' }" @click="encScope = 'component'; transformUrl()">组件</button>
              <button :class="{ active: encScope === 'uri' }" @click="encScope = 'uri'; transformUrl()">整段 URI</button>
            </div>
          </div>
          <div class="tt-actions">
            <button class="tt-btn sm" @click="pasteEnc">粘贴并转换</button>
            <button class="tt-btn sm" :disabled="!encOutput && !encInput" @click="swapEncoding">反向转换</button>
          </div>
        </div>
        <div class="tt-grid">
          <div class="tt-field">
            <div class="tt-label"><span>输入</span><span>{{ encInput.length }} 字符</span></div>
            <textarea v-model="encInput" class="tt-textarea short" spellcheck="false" placeholder="输入要编码或解码的文字" @input="transformUrl" />
          </div>
          <div class="tt-field">
            <div class="tt-label">
              <span>结果</span>
              <button class="tt-btn sm" :disabled="!encOutput" :class="{ 'is-copied': copiedKey === 'enc-out' }" @click="copyText(encOutput, 'enc-out', '编码结果')">{{ copiedKey === 'enc-out' ? '已复制' : '复制' }}</button>
            </div>
            <textarea :value="encOutput" readonly class="tt-textarea short" spellcheck="false" placeholder="结果会显示在这里" />
          </div>
        </div>
        <div v-if="encError" class="tt-error">{{ encError }}</div>
        <div class="tt-hint">组件模式编码空格、斜杠和中文等；整段 URI 模式保留 URL 分隔符。解码遇到残缺的百分号会直接报错。</div>
      </div>
    </section>

    <Teleport to="body"><div v-if="notice" class="tt-notice">{{ notice }}</div></Teleport>
  </div>
</template>
