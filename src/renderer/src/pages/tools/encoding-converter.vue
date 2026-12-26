<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  TEXT_FORMAT_LABELS,
  imageDataUrl,
  parseImageDataUrl,
  convertTextFormat,
  type TextFormat
} from '../../../../shared/textTranscoder'
import { useQuickClipboard } from '../../composables/useQuickClipboard'

const { copiedKey, notice, copyText, pasteText, copyImage, pasteImage } = useQuickClipboard()
const formatOptions = Object.entries(TEXT_FORMAT_LABELS) as [TextFormat, string][]
const source = ref<TextFormat>('text')
const target = ref<TextFormat>('base64')
const input = ref('')
const result = computed<{ text: string; error: string }>(() => {
  if (!input.value) return { text: '', error: '' }
  try {
    return { text: convertTextFormat(input.value, source.value, target.value), error: '' }
  } catch (error) {
    return { text: '', error: error instanceof Error ? error.message : String(error) }
  }
})

async function pasteInput(): Promise<void> {
  const text = await pasteText()
  if (text !== null) input.value = text
}
function swapFormats(): void {
  const previousSource = source.value
  source.value = target.value
  target.value = previousSource
  if (result.value.text) input.value = result.value.text
}

const imageInput = ref('')
const imagePreview = ref('')
const imagePure = ref('')
const imageMime = ref('')
const imageBytes = ref(0)
const imageError = ref('')
const imageDragging = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)

function imageFromDataUrl(dataUrl: string): void {
  imageError.value = ''
  try {
    const parsed = parseImageDataUrl(dataUrl)
    const normalized = imageDataUrl(parsed.mime, parsed.bytes)
    imagePreview.value = normalized
    imagePure.value = normalized.slice(normalized.indexOf(',') + 1)
    imageMime.value = parsed.mime
    imageBytes.value = parsed.bytes.byteLength
  } catch (error) {
    imagePreview.value = ''
    imagePure.value = ''
    imageMime.value = ''
    imageBytes.value = 0
    imageError.value = error instanceof Error ? error.message : String(error)
  }
}
function convertImageInput(): void {
  if (!imageInput.value.trim()) {
    imageError.value = ''
    imagePreview.value = ''
    imagePure.value = ''
    return
  }
  imageFromDataUrl(imageInput.value)
}
async function pasteImageBase64(): Promise<void> {
  const text = await pasteText()
  if (text === null) return
  imageInput.value = text
  convertImageInput()
}
function readImageFile(file: File): void {
  if (!file.type.startsWith('image/')) {
    imageError.value = '请选择 PNG、JPEG、GIF、WebP 或 BMP 图片文件'
    return
  }
  const reader = new FileReader()
  reader.onload = () => imageFromDataUrl(String(reader.result))
  reader.onerror = () => (imageError.value = '读取图片文件失败')
  reader.readAsDataURL(file)
}
function chooseFile(): void {
  fileInput.value?.click()
}
function onFileChange(event: Event): void {
  const inputEl = event.target as HTMLInputElement
  const file = inputEl.files?.[0]
  if (file) readImageFile(file)
  inputEl.value = ''
}
function onDrop(event: DragEvent): void {
  imageDragging.value = false
  const file = event.dataTransfer?.files?.[0]
  if (file) readImageFile(file)
}
function onImagePaste(event: ClipboardEvent): void {
  const file = Array.from(event.clipboardData?.files ?? []).find((item) => item.type.startsWith('image/'))
  if (file) {
    event.preventDefault()
    readImageFile(file)
  }
}
async function pasteClipboardImage(): Promise<void> {
  const dataUrl = await pasteImage()
  if (dataUrl) {
    imageInput.value = dataUrl
    imageFromDataUrl(dataUrl)
  }
}
async function copyPastedImage(): Promise<void> {
  if (imagePreview.value) await copyImage(imagePreview.value, 'image')
}
</script>

<template>
  <div class="tool-page tt-page tool-encoding-converter" style="--tt-accent:#14b8a6">
    <div class="tt-hero">
      <div>
        <h1>字符转码工具</h1>
        <p>文本、Base64、Unicode 转义、ISO-8859-1 十六进制字节任意互转；图片独立与 Base64 互转。所有转换都在本地完成，错误输入会明确指出原因。</p>
      </div>
      <span class="tt-pill">本地转码</span>
    </div>

    <section class="tt-card">
      <div class="tt-card-head">
        <h2><span class="tt-dot" />文本格式互转</h2>
        <div class="tt-inline">
          <select v-model="source" class="tt-select" aria-label="源格式">
            <option v-for="[value, label] in formatOptions" :key="value" :value="value">{{ label }}</option>
          </select>
          <button class="tt-btn sm" title="交换源格式和目标格式" @click="swapFormats">⇄ 互转</button>
          <select v-model="target" class="tt-select" aria-label="目标格式">
            <option v-for="[value, label] in formatOptions" :key="value" :value="value">{{ label }}</option>
          </select>
        </div>
      </div>
      <div class="tt-card-body">
        <div class="tt-grid">
          <div class="tt-field">
            <div class="tt-label">
              <span>输入 · {{ TEXT_FORMAT_LABELS[source] }}</span>
              <span class="tt-actions">
                <button class="tt-btn sm" @click="pasteInput">粘贴</button>
                <button class="tt-btn sm" :disabled="!input" @click="input = ''">清空</button>
              </span>
            </div>
            <textarea v-model="input" class="tt-textarea tall" spellcheck="false" placeholder="输入需要转码的内容…" />
            <div class="tt-hint" style="margin-top:6px">{{ input.length }} 字符</div>
          </div>
          <div class="tt-field">
            <div class="tt-label">
              <span>结果 · {{ TEXT_FORMAT_LABELS[target] }}</span>
              <span class="tt-actions">
                <span v-if="result.text" class="tt-hint">{{ result.text.length }} 字符</span>
                <button class="tt-btn sm" :disabled="!result.text" :class="{ 'is-copied': copiedKey === 'text-result' }" @click="copyText(result.text, 'text-result', '转码结果')">
                  {{ copiedKey === 'text-result' ? '已复制' : '复制' }}
                </button>
              </span>
            </div>
            <textarea :value="result.text" readonly class="tt-textarea tall" spellcheck="false" placeholder="转换结果会实时显示在这里" />
            <div class="tt-hint" style="margin-top:6px">先还原为 Unicode 文本，再编码成目标格式，因此四种格式可以任意两两互转。</div>
          </div>
        </div>
        <div v-if="result.error" class="tt-error">{{ result.error }}</div>
        <div class="tt-hint">Unicode 输出保留可打印 ASCII，其余用 \uXXXX；ISO-8859-1 按严格 Latin-1 映射为空格分隔的十六进制字节，中文等 U+00FF 以上字符不能表示。</div>
      </div>
    </section>

    <section class="tt-card" @paste="onImagePaste">
      <div class="tt-card-head">
        <h2><span class="tt-dot" />Base64 ⇄ 图片</h2>
        <span class="tt-hint">支持 PNG / JPEG / GIF / WebP / BMP</span>
      </div>
      <div class="tt-card-body">
        <div class="tt-grid">
          <div class="tt-field">
            <div class="tt-label">
              <span>图片 Base64 / Data URL</span>
              <span class="tt-actions">
                <button class="tt-btn sm" @click="pasteImageBase64">粘贴</button>
                <button class="tt-btn sm" @click="chooseFile">选择图片</button>
                <button class="tt-btn sm" @click="pasteClipboardImage">粘贴图片</button>
              </span>
            </div>
            <input ref="fileInput" class="tt-file-input" type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/bmp" @change="onFileChange" />
            <textarea v-model="imageInput" class="tt-textarea" spellcheck="false" placeholder="粘贴 data:image/png;base64,… 或纯 Base64；也可以拖入/选择图片" @input="convertImageInput" />
            <div
              class="tt-image-preview tt-drop"
              :class="{ 'is-over': imageDragging }"
              tabindex="0"
              @click="chooseFile"
              @dragover.prevent="imageDragging = true"
              @dragleave="imageDragging = false"
              @drop.prevent="onDrop"
            >
              <img v-if="imagePreview" :src="imagePreview" alt="Base64 解码后的图片预览" />
              <span v-else class="tt-hint">点击选择、拖入或 Ctrl+V 粘贴图片；图片只会本地预览</span>
            </div>
            <div v-if="imageMime" class="tt-inline">
              <span class="tt-pill">{{ imageMime }}</span>
              <span class="tt-hint">{{ imageBytes }} 字节</span>
              <button class="tt-btn sm" :class="{ 'is-copied': copiedKey === 'image' }" @click="copyPastedImage">{{ copiedKey === 'image' ? '已复制图片' : '复制图片' }}</button>
            </div>
            <div v-if="imageError" class="tt-error">{{ imageError }}</div>
          </div>
          <div class="tt-field">
            <div class="tt-label">
              <span>完整 Data URL</span>
              <button class="tt-btn sm" :disabled="!imagePreview" :class="{ 'is-copied': copiedKey === 'data-url' }" @click="copyText(imagePreview, 'data-url', 'Data URL')">{{ copiedKey === 'data-url' ? '已复制' : '复制' }}</button>
            </div>
            <textarea :value="imagePreview" readonly class="tt-textarea short" spellcheck="false" placeholder="完整 data:image/…;base64,… 显示在这里" />
            <div class="tt-label" style="margin-top:8px">
              <span>纯 Base64（不含 data URL 头）</span>
              <button class="tt-btn sm" :disabled="!imagePure" :class="{ 'is-copied': copiedKey === 'image-pure' }" @click="copyText(imagePure, 'image-pure', '纯 Base64')">{{ copiedKey === 'image-pure' ? '已复制' : '复制' }}</button>
            </div>
            <textarea :value="imagePure" readonly class="tt-textarea short" spellcheck="false" placeholder="图片转码后的纯 Base64" />
          </div>
        </div>
        <div class="tt-hint">图片模式不是文本编码：只接受可识别魔数的光栅位图；不渲染 SVG/HTML，也不会把非图片 Base64 当图片加载。</div>
      </div>
    </section>
    <Teleport to="body"><div v-if="notice" class="tt-notice">{{ notice }}</div></Teleport>
  </div>
</template>
