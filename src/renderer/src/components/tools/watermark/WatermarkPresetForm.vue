<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import type { WatermarkPreset, PreviewFileParams } from '../../../../../shared/types/watermark'
import { MAX_WATERMARK_ITEMS } from '../../../../../shared/watermark-preset'
import { ipcClient } from '../../../ipc/client'
import { createSampleImage, stripDataUrl } from '../../../utils/watermark-text'
import {
  makeEditableItem,
  materializePreviewItems,
  toEditableItems,
  toPresetItems
} from '../../../utils/watermark-items'
import type { EditableItem } from '../../../utils/watermark-items'

const props = defineProps<{
  /** 传入则为编辑该预设；null / undefined 为新建 */
  preset?: WatermarkPreset | null
  /** 预览用样本图路径，按优先级从高到低；都不传则用内置样本图 */
  samplePaths?: string[]
  /** 由父级接管保存时的 loading 态 */
  saving?: boolean
}>()

const emit = defineEmits<{
  saved: [preset: WatermarkPreset]
  cancel: []
}>()

const isEditing = computed(() => !!props.preset)

// ——— 表单 ———
const formName = ref('')
const formItems = ref<EditableItem[]>([makeEditableItem()])
const formOpacity = ref(80)
const formPosition = ref<WatermarkPreset['position']>('center')
const formRotation = ref(0)
const formFontSize = ref(36)
const formColor = ref('#000000')
const formScale = ref(100)
const formTileGapX = ref(0)
const formTileGapY = ref(0)
const activeUploadIndex = ref(-1)
const imageInputRef = ref<HTMLInputElement | null>(null)
const nameInputRef = ref<HTMLInputElement | null>(null)
const errorMsg = ref('')

/** 编辑中的预设 id；新建时先占一个，连点保存不会产生两条预设 */
const editingId = ref('')

const canAddItem = computed(() => formItems.value.length < MAX_WATERMARK_ITEMS)
const hasTextItem = computed(() => formItems.value.some((item) => item.type === 'text'))
const renderableCount = computed(() => toPresetItems(formItems.value).length)
/** 非平铺位置下只有第 1 组生效 */
const nonTileMultiple = computed(() => formPosition.value !== 'tile' && formItems.value.length > 1)

const positionOptions = [
  { label: '居中', value: 'center' as const },
  { label: '平铺', value: 'tile' as const },
  { label: '左上', value: 'top-left' as const },
  { label: '右上', value: 'top-right' as const },
  { label: '左下', value: 'bottom-left' as const },
  { label: '右下', value: 'bottom-right' as const }
]

function newPresetId(): string {
  return `preset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
}

// ——— 内容条目操作 ———
function addItem(): void {
  if (!canAddItem.value) return
  formItems.value = [...formItems.value, makeEditableItem()]
}

function removeItem(index: number): void {
  if (formItems.value.length <= 1) return
  formItems.value = formItems.value.filter((_, i) => i !== index)
}

function moveItem(index: number, delta: number): void {
  const target = index + delta
  if (target < 0 || target >= formItems.value.length) return
  const next = [...formItems.value]
  const tmp = next[index]
  next[index] = next[target]
  next[target] = tmp
  formItems.value = next
}

function switchItemType(index: number, type: 'text' | 'image'): void {
  const item = formItems.value[index]
  if (!item || item.type === type) return
  // 只切类型，文字与图片两个槽位都保留，切回来不丢内容
  formItems.value = formItems.value.map((it, i) => (i === index ? { ...it, type } : it))
}

function pickImage(index: number): void {
  activeUploadIndex.value = index
  imageInputRef.value?.click()
}

function handleImageUpload(event: Event): void {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  const index = activeUploadIndex.value
  input.value = ''
  if (!file || index < 0) return
  const reader = new FileReader()
  reader.onload = () => {
    const base64 = stripDataUrl(reader.result as string)
    formItems.value = formItems.value.map((it, i) =>
      i === index ? { ...it, imageBase64: base64 } : it
    )
  }
  reader.readAsDataURL(file)
}

// ——— 预览 ———
const previewResult = ref('')
const previewing = ref(false)
const sampleImagePath = ref('')
const showImagePreview = ref('')
const previewZoom = ref(1)
let previewTimer: ReturnType<typeof setTimeout> | null = null
let previewSeq = 0

function handlePreviewZoom(e: WheelEvent): void {
  const delta = e.deltaY > 0 ? -0.1 : 0.1
  previewZoom.value = Math.max(0.2, Math.min(5, previewZoom.value + delta))
}

watch(showImagePreview, (val) => {
  if (!val) previewZoom.value = 1
})

// 表单字段变化时自动预览（防抖 300ms）
watch(
  [
    formItems,
    formOpacity,
    formPosition,
    formRotation,
    formFontSize,
    formColor,
    formScale,
    formTileGapX,
    formTileGapY
  ],
  () => {
    if (previewTimer) clearTimeout(previewTimer)
    previewTimer = setTimeout(() => {
      requestPreview()
    }, 300)
  },
  { deep: true }
)

function resetForm(): void {
  formName.value = ''
  formItems.value = [makeEditableItem()]
  formOpacity.value = 80
  formPosition.value = 'center'
  formRotation.value = 0
  formFontSize.value = 36
  formColor.value = '#000000'
  formScale.value = 100
  formTileGapX.value = 0
  formTileGapY.value = 0
  previewResult.value = ''
}

function applyPreset(preset: WatermarkPreset): void {
  editingId.value = preset.id
  formName.value = preset.name
  formItems.value = toEditableItems(preset)
  formOpacity.value = preset.opacity
  formPosition.value = preset.position
  formRotation.value = preset.rotation
  formFontSize.value = preset.fontSize || 36
  formColor.value = preset.color || '#000000'
  // 老图片预设没存 scale 时引擎默认是 20%，别在编辑时悄悄改成 100%
  formScale.value = preset.scale ?? (preset.type === 'image' ? 20 : 100)
  formTileGapX.value = preset.tileGapX || 0
  formTileGapY.value = preset.tileGapY || 0
  previewResult.value = ''
}

// 初始化：有预设进编辑态，没有则是新建
if (props.preset) {
  applyPreset(props.preset)
  void ensureSample().then(() => requestPreview())
} else {
  resetForm()
  editingId.value = newPresetId()
  void nextTick(() => nameInputRef.value?.focus())
}

async function ensureSample(): Promise<string> {
  if (sampleImagePath.value) return sampleImagePath.value
  const path = await createSampleImage((b64) => ipcClient.watermark.saveTempImage(b64))
  if (path) sampleImagePath.value = path
  return sampleImagePath.value
}

/** 样本图优先级：调用方传入的路径 → 内置样本 */
function getSamplePath(): string {
  const external = (props.samplePaths ?? []).find((p) => !!p)
  return external || sampleImagePath.value
}

function requestPreview(): void {
  if (previewTimer) {
    clearTimeout(previewTimer)
    previewTimer = null
  }
  void doPreview()
}

async function doPreview(): Promise<void> {
  previewResult.value = ''
  const items = toPresetItems(formItems.value)
  if (items.length === 0) return

  const samplePath = await ensureSample()
  if (!samplePath) return

  const seq = ++previewSeq
  previewing.value = true
  try {
    const paths = await materializePreviewItems(items, {
      fontSize: formFontSize.value,
      color: formColor.value,
      scale: formScale.value,
      saveTempImage: (b64) => ipcClient.watermark.saveTempImage(b64)
    })
    if (seq !== previewSeq) return

    const previewItems = items
      .map((item, index) => ({
        type: item.type,
        imagePath: paths[index] ?? undefined,
        content: item.type === 'image' ? item.content : undefined
      }))
      .filter((item) => (item.type === 'image' ? !!item.content : !!item.imagePath))

    const preset: PreviewFileParams['preset'] = {
      name: formName.value || '预览',
      opacity: formOpacity.value,
      position: formPosition.value,
      rotation: formRotation.value,
      fontSize: formFontSize.value,
      color: formColor.value,
      scale: formScale.value,
      tileGapX: formTileGapX.value,
      tileGapY: formTileGapY.value,
      items: previewItems
    }

    const target = getSamplePath() || samplePath
    const result = await ipcClient.watermark.previewFile({ imagePath: target, preset })
    if (seq !== previewSeq) return
    if (result) previewResult.value = result.watermarked
  } catch (err) {
    console.error('[WatermarkPresetForm] 预览失败:', err)
  } finally {
    if (seq === previewSeq) previewing.value = false
  }
}

function save(): void {
  errorMsg.value = ''
  if (!formName.value.trim()) {
    errorMsg.value = '请输入预设名称'
    nameInputRef.value?.focus()
    return
  }
  const items = toPresetItems(formItems.value)
  if (items.length === 0) {
    errorMsg.value = '请至少填写一组水印内容'
    return
  }

  const first = items[0]
  const preset: WatermarkPreset = {
    id: editingId.value || newPresetId(),
    name: formName.value.trim(),
    type: first.type,
    content: first.content,
    items,
    opacity: formOpacity.value,
    position: formPosition.value,
    rotation: formRotation.value,
    fontSize: hasTextItem.value ? formFontSize.value : undefined,
    color: hasTextItem.value ? formColor.value : undefined,
    scale: formScale.value,
    tileGapX: formTileGapX.value,
    tileGapY: formTileGapY.value
  }
  emit('saved', preset)
}

onBeforeUnmount(() => {
  if (previewTimer) clearTimeout(previewTimer)
})
</script>

<template>
  <div class="flex flex-col">
    <!-- 表单头部 -->
    <div
      class="flex items-center justify-between gap-3 border-b px-5 py-3.5"
      :style="{ borderColor: 'var(--border)' }"
    >
      <div class="flex min-w-0 items-center gap-2">
        <span class="text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">
          {{ isEditing ? '编辑预设' : '新建预设' }}
        </span>
        <span v-if="isEditing" class="truncate text-[11px]" :style="{ color: 'var(--text-muted)' }">
          {{ preset?.name }}
        </span>
      </div>
      <span class="shrink-0 text-[11px]" :style="{ color: 'var(--text-muted)' }">
        修改后记得保存
      </span>
    </div>

    <div class="space-y-5 p-5">
      <!-- 名称 -->
      <div>
        <label class="mb-1.5 block text-xs font-medium" :style="{ color: 'var(--text-secondary)' }">
          名称
        </label>
        <input
          ref="nameInputRef"
          v-model="formName"
          type="text"
          placeholder="例如：合同内部件 · 平铺"
          class="w-full rounded-lg border px-3.5 py-2.5 text-sm outline-none transition-all"
          :style="{
            backgroundColor: 'var(--bg-base)',
            borderColor: 'var(--border)',
            color: 'var(--text-primary)'
          }"
        />
      </div>

      <!-- 内容（多组） -->
      <div>
        <div class="mb-1.5 flex items-center justify-between">
          <label class="text-xs font-medium" :style="{ color: 'var(--text-secondary)' }">
            内容
            <span class="ml-1 font-normal" :style="{ color: 'var(--text-muted)' }">
              {{ formItems.length }} / {{ MAX_WATERMARK_ITEMS }}
            </span>
          </label>
          <UButton
            variant="outline"
            color="neutral"
            size="xs"
            icon="i-heroicons-plus"
            :disabled="!canAddItem"
            @click="addItem"
          >
            添加一组
          </UButton>
        </div>
        <p class="mb-2 text-[11px] leading-relaxed" :style="{ color: 'var(--text-muted)' }">
          多组内容只在「平铺」位置生效：第 1 行铺第 1 组，第 2 行铺第 2 组，依次循环。
        </p>

        <div
          v-if="nonTileMultiple"
          class="mb-2 flex items-start gap-1.5 rounded-lg border px-2.5 py-2 text-[11px]"
          :style="{
            borderColor: '#f59e0b',
            backgroundColor: 'rgba(245,158,11,0.08)',
            color: '#d97706'
          }"
        >
          <UIcon name="i-heroicons-exclamation-triangle" size="12" class="mt-0.5 shrink-0" />
          <span>当前位置不是平铺，只会绘制第 1 组内容</span>
        </div>

        <input
          ref="imageInputRef"
          type="file"
          accept="image/*"
          class="hidden"
          @change="handleImageUpload"
        />

        <div class="space-y-2">
          <div
            v-for="(item, idx) in formItems"
            :key="item.key"
            class="space-y-2 rounded-lg border p-2.5"
            :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-base)' }"
          >
            <div class="flex items-center justify-between gap-2">
              <div class="flex min-w-0 items-center gap-1.5">
                <span
                  class="flex h-4 w-4 shrink-0 items-center justify-center rounded text-[10px] font-medium"
                  :style="{ backgroundColor: 'var(--border)', color: 'var(--text-secondary)' }"
                >
                  {{ idx + 1 }}
                </span>
                <button
                  class="cursor-pointer rounded px-1.5 py-0.5 text-[10px] transition-colors"
                  :style="{
                    backgroundColor: item.type === 'text' ? '#6366f118' : 'transparent',
                    color: item.type === 'text' ? '#6366f1' : 'var(--text-muted)'
                  }"
                  @click="switchItemType(idx, 'text')"
                >
                  文字
                </button>
                <button
                  class="cursor-pointer rounded px-1.5 py-0.5 text-[10px] transition-colors"
                  :style="{
                    backgroundColor: item.type === 'image' ? '#10b98118' : 'transparent',
                    color: item.type === 'image' ? '#10b981' : 'var(--text-muted)'
                  }"
                  @click="switchItemType(idx, 'image')"
                >
                  图片
                </button>
                <span
                  v-if="formPosition !== 'tile' && idx > 0"
                  class="shrink-0 text-[10px]"
                  :style="{ color: 'var(--text-muted)' }"
                >
                  仅平铺生效
                </span>
              </div>
              <div class="flex shrink-0 items-center gap-0.5">
                <button
                  class="flex h-5 w-5 cursor-pointer items-center justify-center rounded transition-opacity hover:opacity-70 disabled:cursor-not-allowed disabled:opacity-30"
                  :style="{ color: 'var(--text-secondary)' }"
                  :disabled="idx === 0"
                  title="上移"
                  @click="moveItem(idx, -1)"
                >
                  <UIcon name="i-heroicons-chevron-up" size="12" />
                </button>
                <button
                  class="flex h-5 w-5 cursor-pointer items-center justify-center rounded transition-opacity hover:opacity-70 disabled:cursor-not-allowed disabled:opacity-30"
                  :style="{ color: 'var(--text-secondary)' }"
                  :disabled="idx === formItems.length - 1"
                  title="下移"
                  @click="moveItem(idx, 1)"
                >
                  <UIcon name="i-heroicons-chevron-down" size="12" />
                </button>
                <button
                  class="flex h-5 w-5 cursor-pointer items-center justify-center rounded transition-opacity hover:opacity-70 disabled:cursor-not-allowed disabled:opacity-30"
                  style="color: #ef4444"
                  :disabled="formItems.length <= 1"
                  title="删除这一组"
                  @click="removeItem(idx)"
                >
                  <UIcon name="i-heroicons-trash" size="12" />
                </button>
              </div>
            </div>

            <textarea
              v-if="item.type === 'text'"
              v-model="item.text"
              placeholder="输入水印文字…"
              rows="2"
              class="w-full resize-none rounded-lg border px-3 py-2 text-sm outline-none transition-all"
              :style="{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border)',
                color: 'var(--text-primary)'
              }"
            ></textarea>

            <div
              v-else
              class="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed py-4 transition-all"
              :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-card)' }"
              @click="pickImage(idx)"
            >
              <div v-if="!item.imageBase64" class="flex flex-col items-center gap-1.5">
                <UIcon
                  name="i-heroicons-cloud-arrow-up"
                  size="20"
                  :style="{ color: 'var(--text-muted)' }"
                />
                <span class="text-[10px]" :style="{ color: 'var(--text-muted)' }">
                  点击上传水印图片
                </span>
              </div>
              <img
                v-else
                :src="`data:image/png;base64,${item.imageBase64}`"
                class="max-h-20 max-w-full rounded object-contain"
                alt="水印图片预览"
              />
            </div>
          </div>
        </div>
      </div>

      <!-- 排布参数 -->
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="mb-1.5 block text-xs" :style="{ color: 'var(--text-secondary)' }">
            位置
          </label>
          <select
            v-model="formPosition"
            class="w-full cursor-pointer rounded-lg border px-3 py-2 text-sm outline-none transition-all"
            :style="{
              backgroundColor: 'var(--bg-base)',
              borderColor: 'var(--border)',
              color: 'var(--text-primary)'
            }"
          >
            <option v-for="opt in positionOptions" :key="opt.value" :value="opt.value">
              {{ opt.label }}
            </option>
          </select>
        </div>
        <div>
          <label
            class="mb-1.5 flex items-center justify-between text-xs"
            :style="{ color: 'var(--text-secondary)' }"
          >
            <span>透明度</span>
            <span class="font-medium" :style="{ color: 'var(--text-primary)' }">
              {{ formOpacity }}%
            </span>
          </label>
          <input
            v-model.number="formOpacity"
            type="range"
            min="0"
            max="100"
            class="mt-3 w-full cursor-pointer accent-[#6366f1]"
          />
        </div>
      </div>

      <div class="grid grid-cols-2 gap-3">
        <div v-if="formPosition === 'tile'">
          <label class="mb-1.5 block text-xs" :style="{ color: 'var(--text-secondary)' }">
            水平间距(px)
          </label>
          <input
            v-model.number="formTileGapX"
            type="number"
            min="0"
            max="500"
            class="w-full rounded-lg border px-3 py-2 text-sm outline-none transition-all"
            :style="{
              backgroundColor: 'var(--bg-base)',
              borderColor: 'var(--border)',
              color: 'var(--text-primary)'
            }"
          />
        </div>
        <div v-if="formPosition === 'tile'">
          <label class="mb-1.5 block text-xs" :style="{ color: 'var(--text-secondary)' }">
            垂直间距(px)
          </label>
          <input
            v-model.number="formTileGapY"
            type="number"
            min="0"
            max="500"
            class="w-full rounded-lg border px-3 py-2 text-sm outline-none transition-all"
            :style="{
              backgroundColor: 'var(--bg-base)',
              borderColor: 'var(--border)',
              color: 'var(--text-primary)'
            }"
          />
        </div>
        <div v-if="hasTextItem">
          <label class="mb-1.5 block text-xs" :style="{ color: 'var(--text-secondary)' }">
            颜色
          </label>
          <div class="flex items-center gap-2">
            <input
              v-model="formColor"
              type="color"
              class="h-9 w-12 cursor-pointer rounded border"
              :style="{ borderColor: 'var(--border)' }"
            />
            <span class="font-mono text-[11px]" :style="{ color: 'var(--text-muted)' }">
              {{ formColor }}
            </span>
          </div>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-3">
        <div>
          <label
            class="mb-1.5 flex items-center justify-between text-xs"
            :style="{ color: 'var(--text-secondary)' }"
          >
            <span>旋转角度</span>
            <span class="font-medium" :style="{ color: 'var(--text-primary)' }">
              {{ formRotation }}°
            </span>
          </label>
          <input
            v-model.number="formRotation"
            type="range"
            min="-90"
            max="90"
            class="mt-3 w-full cursor-pointer accent-[#6366f1]"
          />
        </div>
        <div>
          <label
            class="mb-1.5 flex items-center justify-between text-xs"
            :style="{ color: 'var(--text-secondary)' }"
          >
            <span>缩放比例</span>
            <span class="font-medium" :style="{ color: 'var(--text-primary)' }">
              {{ formScale }}%
            </span>
          </label>
          <input
            v-model.number="formScale"
            type="range"
            min="10"
            max="200"
            class="mt-3 w-full cursor-pointer accent-[#6366f1]"
          />
        </div>
      </div>

      <div v-if="hasTextItem">
        <label
          class="mb-1.5 flex items-center justify-between text-xs"
          :style="{ color: 'var(--text-secondary)' }"
        >
          <span>字号</span>
          <span class="font-medium" :style="{ color: 'var(--text-primary)' }">
            {{ formFontSize }}px
          </span>
        </label>
        <input
          v-model.number="formFontSize"
          type="range"
          min="8"
          max="200"
          class="w-full cursor-pointer accent-[#6366f1]"
        />
      </div>

      <!-- 预览 -->
      <div
        class="rounded-lg border p-3"
        :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-base)' }"
      >
        <div
          class="mb-2 flex items-center justify-between text-[11px] font-medium"
          :style="{ color: 'var(--text-muted)' }"
        >
          <span>
            水印效果预览
            <span v-if="renderableCount === 0" class="ml-2" style="color: #f59e0b">
              （填写水印内容后自动预览）
            </span>
            <span
              v-else-if="(samplePaths ?? []).some((p) => !!p)"
              class="ml-2"
              style="color: #10b981"
            >
              （使用实际图片演示）
            </span>
            <span v-else-if="sampleImagePath" class="ml-2">（使用内置样本图片演示）</span>
          </span>
          <UButton
            variant="ghost"
            color="neutral"
            size="xs"
            :loading="previewing"
            @click="requestPreview"
          >
            <UIcon name="i-heroicons-arrow-path" size="12" />
            刷新
          </UButton>
        </div>
        <div class="flex flex-col items-center gap-3">
          <div
            class="mx-auto flex cursor-pointer items-center justify-center overflow-hidden rounded border transition-opacity hover:opacity-90"
            :style="{
              borderColor: 'var(--border)',
              backgroundColor: 'var(--bg-card)',
              width: '100%',
              height: '220px'
            }"
            @click="showImagePreview = previewResult"
          >
            <img
              v-if="previewResult"
              :src="previewResult"
              class="max-h-full max-w-full object-contain"
              alt="水印效果"
            />
            <div v-else-if="previewing" class="flex h-full w-full items-center justify-center">
              <UIcon
                name="i-heroicons-arrow-path"
                size="24"
                class="animate-spin"
                style="color: #6366f1"
              />
            </div>
            <div v-else class="flex h-full w-full flex-col items-center justify-center gap-1.5">
              <UIcon name="i-heroicons-photo" size="24" :style="{ color: 'var(--text-muted)' }" />
              <span class="text-[10px]" :style="{ color: 'var(--text-muted)' }">
                调整参数后自动预览
              </span>
            </div>
          </div>
        </div>
      </div>

      <p v-if="errorMsg" class="text-xs" style="color: #ef4444">{{ errorMsg }}</p>
    </div>

    <!-- 底部操作 -->
    <div
      class="sticky bottom-0 flex gap-2 border-t px-5 py-3"
      :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-card)' }"
    >
      <UButton
        v-if="isEditing"
        variant="ghost"
        color="neutral"
        size="md"
        class="flex-1"
        @click="emit('cancel')"
      >
        回到列表
      </UButton>
      <UButton
        variant="solid"
        color="primary"
        size="md"
        :icon="isEditing ? 'i-heroicons-check' : 'i-heroicons-plus'"
        :loading="saving"
        class="flex-1"
        @click="save"
      >
        {{ isEditing ? '保存修改' : '创建预设' }}
      </UButton>
    </div>

    <!-- 放大遮罩 -->
    <div
      v-if="showImagePreview"
      class="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80"
      @click="showImagePreview = ''"
      @wheel.prevent="handlePreviewZoom"
    >
      <div
        class="relative flex items-center justify-center transition-transform duration-200 ease-out"
        :style="{ transform: `scale(${previewZoom})` }"
        @click.stop
      >
        <img
          :src="showImagePreview"
          class="max-h-screen max-w-screen object-contain"
          alt="水印效果"
        />
        <UButton
          variant="solid"
          color="neutral"
          size="sm"
          square
          class="absolute -right-3 -top-3 z-10"
          @click.stop="showImagePreview = ''"
        >
          <UIcon name="i-heroicons-x-mark" size="20" />
        </UButton>
      </div>
      <div
        class="absolute bottom-6 left-1/2 -translate-x-1/2 rounded-full bg-black/50 px-4 py-1.5 text-[11px] text-white/80"
      >
        滚轮缩放 · 点击空白关闭
      </div>
    </div>
  </div>
</template>

<style scoped>
select {
  appearance: auto;
  -webkit-appearance: auto;
}

input[type='range'] {
  height: 6px;
  border-radius: 3px;
  outline: none;
}

input[type='color'] {
  padding: 2px;
}
</style>
