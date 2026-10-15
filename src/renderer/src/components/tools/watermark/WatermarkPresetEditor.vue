<script setup lang="ts">
import { ref, computed, watch, onBeforeUnmount } from 'vue'
import type { WatermarkPreset, PreviewFileParams } from '../../../../../shared/types/watermark'
import { ipcClient } from '../../../ipc/client'
import { renderTextAsImage, createSampleImage, stripDataUrl } from '../../../utils/watermark-text'

const props = defineProps<{
  open: boolean
  /** 已有预设列表 */
  presets: WatermarkPreset[]
  /** 预览用样本图路径，按优先级从高到低 */
  samplePaths: string[]
  /** 打开后直接进入该预设的编辑态；不传则为新建 */
  editPresetId?: string
}>()

const emit = defineEmits<{
  close: []
  saved: [preset: WatermarkPreset]
  delete: [id: string]
}>()

// ——— 表单 ———
const formName = ref('')
const formType = ref<'text' | 'image'>('text')
const formContent = ref('')
const formOpacity = ref(80)
const formPosition = ref<WatermarkPreset['position']>('center')
const formRotation = ref(0)
const formFontSize = ref(36)
const formColor = ref('#000000')
const formScale = ref(100)
const formTileGapX = ref(0)
const formTileGapY = ref(0)
const presetImageBase64 = ref('')
const imageInputRef = ref<HTMLInputElement | null>(null)
const editingPresetId = ref<string | null>(null)
const saving = ref(false)
const errorMsg = ref('')

const isEditing = computed(() => editingPresetId.value !== null)

const positionOptions = [
  { label: '居中', value: 'center' as const },
  { label: '平铺', value: 'tile' as const },
  { label: '左上', value: 'top-left' as const },
  { label: '右上', value: 'top-right' as const },
  { label: '左下', value: 'bottom-left' as const },
  { label: '右下', value: 'bottom-right' as const }
]

// ——— 预览 ———
const previewOriginal = ref('')
const previewResult = ref('')
const previewing = ref(false)
const sampleImagePath = ref('')
const showImagePreview = ref('')
const previewZoom = ref(1)
let previewTimer: ReturnType<typeof setTimeout> | null = null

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
    formType,
    formContent,
    formOpacity,
    formPosition,
    formRotation,
    formFontSize,
    formColor,
    formScale,
    formTileGapX,
    formTileGapY,
    presetImageBase64
  ],
  () => {
    if (previewTimer) clearTimeout(previewTimer)
    previewTimer = setTimeout(() => {
      requestPreview()
    }, 300)
  }
)

// 打开时初始化
watch(
  () => props.open,
  (v) => {
    if (!v) return
    errorMsg.value = ''
    previewOriginal.value = ''
    previewResult.value = ''
    editingPresetId.value = null
    resetForm()

    // 指定了要编辑的预设则直接进入编辑态，否则为新建
    const target = props.editPresetId
      ? props.presets.find((p) => p.id === props.editPresetId)
      : undefined

    ensureSample().then(() => {
      if (target) startEdit(target)
    })
  }
)

function resetForm(): void {
  formName.value = ''
  formType.value = 'text'
  formContent.value = ''
  formOpacity.value = 80
  formPosition.value = 'center'
  formRotation.value = 0
  formFontSize.value = 36
  formColor.value = '#000000'
  formScale.value = 100
  formTileGapX.value = 0
  formTileGapY.value = 0
  presetImageBase64.value = ''
}

function startEdit(preset: WatermarkPreset): void {
  editingPresetId.value = preset.id
  formName.value = preset.name
  formType.value = preset.type
  formContent.value = preset.type === 'text' ? preset.content : ''
  presetImageBase64.value = preset.type === 'image' ? preset.content : ''
  formOpacity.value = preset.opacity
  formPosition.value = preset.position
  formRotation.value = preset.rotation
  formFontSize.value = preset.fontSize || 36
  formColor.value = preset.color || '#000000'
  formScale.value = preset.scale || 100
  formTileGapX.value = preset.tileGapX || 0
  formTileGapY.value = preset.tileGapY || 0
  previewOriginal.value = ''
  previewResult.value = ''
  ensureSample().then(() => requestPreview())
}

function cancelEdit(): void {
  editingPresetId.value = null
  resetForm()
  previewOriginal.value = ''
  previewResult.value = ''
}

async function ensureSample(): Promise<string> {
  if (sampleImagePath.value) return sampleImagePath.value
  const path = await createSampleImage((b64) => ipcClient.watermark.saveTempImage(b64))
  if (path) sampleImagePath.value = path
  return sampleImagePath.value
}

/** 样本图优先级：调用方传入的路径 → 内置样本 */
function getSamplePath(): string {
  const external = props.samplePaths.find((p) => !!p)
  return external || sampleImagePath.value
}

function canPreview(): boolean {
  if (formType.value === 'text' && !formContent.value.trim()) return false
  if (formType.value === 'image' && !presetImageBase64.value) return false
  return true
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
  const samplePath = await ensureSample()
  if (!samplePath || !canPreview()) return

  const target = getSamplePath() || samplePath

  let watermarkImagePath: string | undefined
  if (formType.value === 'image' && presetImageBase64.value) {
    watermarkImagePath = await ipcClient.watermark.saveTempImage(presetImageBase64.value)
  } else if (formType.value === 'text' && formContent.value.trim()) {
    const dataUrl = renderTextAsImage(
      formContent.value.trim(),
      formFontSize.value,
      formColor.value,
      formScale.value
    )
    watermarkImagePath = await ipcClient.watermark.saveTempImage(stripDataUrl(dataUrl))
  }

  const preset: PreviewFileParams['preset'] = {
    name: formName.value || '预览',
    type: 'image',
    content: '',
    opacity: formOpacity.value,
    position: formPosition.value,
    rotation: formRotation.value,
    fontSize: formType.value === 'text' ? formFontSize.value : undefined,
    color: formType.value === 'text' ? formColor.value : undefined,
    scale: formScale.value,
    tileGapX: formTileGapX.value,
    tileGapY: formTileGapY.value,
    watermarkImagePath
  }

  previewing.value = true
  try {
    const result = await ipcClient.watermark.previewFile({ imagePath: target, preset })
    if (result) {
      previewOriginal.value = result.original
      previewResult.value = result.watermarked
    }
  } catch (err) {
    console.error('[WatermarkPresetEditor] 预览失败:', err)
  } finally {
    previewing.value = false
  }
}

function handleImageUpload(event: Event): void {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  const reader = new FileReader()
  reader.onload = () => {
    presetImageBase64.value = stripDataUrl(reader.result as string)
  }
  reader.readAsDataURL(file)
  input.value = ''
}

async function save(): Promise<void> {
  errorMsg.value = ''
  if (!formName.value.trim()) {
    errorMsg.value = '请输入预设名称'
    return
  }
  if (formType.value === 'text' && !formContent.value.trim()) {
    errorMsg.value = '请输入水印文字内容'
    return
  }
  if (formType.value === 'image' && !presetImageBase64.value) {
    errorMsg.value = '请上传水印图片'
    return
  }

  saving.value = true
  try {
    const preset: WatermarkPreset = {
      id: editingPresetId.value || `preset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: formName.value.trim(),
      type: formType.value,
      content:
        formType.value === 'text' ? formContent.value.trim() : presetImageBase64.value,
      opacity: formOpacity.value,
      position: formPosition.value,
      rotation: formRotation.value,
      fontSize: formType.value === 'text' ? formFontSize.value : undefined,
      color: formType.value === 'text' ? formColor.value : undefined,
      scale: formScale.value,
      tileGapX: formTileGapX.value,
      tileGapY: formTileGapY.value
    }
    emit('saved', preset)
  } catch (err) {
    errorMsg.value = `保存失败: ${err}`
  } finally {
    saving.value = false
  }
}

onBeforeUnmount(() => {
  if (previewTimer) clearTimeout(previewTimer)
})

void previewOriginal
</script>

<template>
  <Teleport to="body">
    <Transition name="wpe-modal">
      <div
        v-if="open"
        class="fixed inset-0 z-40 flex items-center justify-center"
        style="background-color: rgba(0, 0, 0, 0.5)"
        @click.self="emit('close')"
      >
        <div
          class="mx-4 max-h-[80vh] w-full max-w-lg overflow-y-auto rounded-xl border shadow-2xl"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
        >
          <!-- 头部 -->
          <div
            class="flex items-center justify-between border-b px-5 py-4"
            :style="{ borderColor: 'var(--border)' }"
          >
            <span class="text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">
              {{ isEditing ? '编辑预设' : '管理预设' }}
            </span>
            <button
              class="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-opacity hover:opacity-70"
              :style="{ color: 'var(--text-muted)' }"
              @click="emit('close')"
            >
              <UIcon name="i-heroicons-x-mark" size="16" />
            </button>
          </div>

          <div class="space-y-6 p-5">
            <!-- 已有预设 -->
            <div v-if="presets.length > 0">
              <div class="mb-2 text-xs font-medium" :style="{ color: 'var(--text-muted)' }">
                已有预设
              </div>
              <div class="space-y-2">
                <div
                  v-for="p in presets"
                  :key="p.id"
                  class="flex items-center justify-between rounded-lg border px-3.5 py-2.5"
                  :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-base)' }"
                >
                  <div class="flex items-center gap-2.5">
                    <UIcon
                      :name="p.type === 'text' ? 'i-heroicons-font-case' : 'i-heroicons-photo'"
                      size="14"
                      :style="{ color: p.type === 'text' ? '#6366f1' : '#10b981' }"
                    />
                    <span class="text-sm" :style="{ color: 'var(--text-primary)' }">{{ p.name }}</span>
                    <span class="text-[10px]" :style="{ color: 'var(--text-muted)' }">
                      {{ p.type === 'text' ? '文字' : '图片' }}
                    </span>
                  </div>
                  <div class="flex items-center gap-1.5">
                    <UButton
                      variant="ghost"
                      color="neutral"
                      size="xs"
                      square
                      title="编辑预设"
                      @click="startEdit(p)"
                    >
                      <UIcon name="i-heroicons-pencil-square" size="14" />
                    </UButton>
                    <UButton
                      variant="ghost"
                      color="error"
                      size="xs"
                      square
                      title="删除预设"
                      @click="emit('delete', p.id)"
                    >
                      <UIcon name="i-heroicons-trash" size="14" />
                    </UButton>
                  </div>
                </div>
              </div>
            </div>

            <!-- 表单 -->
            <div>
              <div class="mb-3 text-xs font-medium" :style="{ color: 'var(--text-muted)' }">
                {{ isEditing ? '编辑预设' : '新建预设' }}
              </div>
              <div class="space-y-4">
                <!-- 名称 -->
                <div>
                  <label class="mb-1 block text-xs" :style="{ color: 'var(--text-muted)' }">名称</label>
                  <input
                    v-model="formName"
                    type="text"
                    placeholder="预设名称…"
                    class="w-full rounded-lg border px-3.5 py-2.5 text-sm outline-none transition-all"
                    :style="{
                      backgroundColor: 'var(--bg-base)',
                      borderColor: 'var(--border)',
                      color: 'var(--text-primary)'
                    }"
                  />
                </div>

                <!-- 类型 -->
                <div>
                  <label class="mb-1 block text-xs" :style="{ color: 'var(--text-muted)' }">类型</label>
                  <div class="flex gap-2">
                    <button
                      class="flex-1 cursor-pointer rounded-lg border px-3 py-2 text-sm font-medium transition-all"
                      :style="{
                        borderColor: formType === 'text' ? '#6366f1' : 'var(--border)',
                        backgroundColor: formType === 'text' ? '#6366f118' : 'var(--bg-base)',
                        color: formType === 'text' ? '#6366f1' : 'var(--text-primary)'
                      }"
                      @click="formType = 'text'"
                    >
                      文字水印
                    </button>
                    <button
                      class="flex-1 cursor-pointer rounded-lg border px-3 py-2 text-sm font-medium transition-all"
                      :style="{
                        borderColor: formType === 'image' ? '#10b981' : 'var(--border)',
                        backgroundColor: formType === 'image' ? '#10b98118' : 'var(--bg-base)',
                        color: formType === 'image' ? '#10b981' : 'var(--text-primary)'
                      }"
                      @click="formType = 'image'"
                    >
                      图片水印
                    </button>
                  </div>
                </div>

                <!-- 内容 -->
                <div>
                  <label class="mb-1 block text-xs" :style="{ color: 'var(--text-muted)' }">内容</label>
                  <textarea
                    v-if="formType === 'text'"
                    v-model="formContent"
                    placeholder="输入水印文字…"
                    rows="2"
                    class="w-full resize-none rounded-lg border px-3.5 py-2.5 text-sm outline-none transition-all"
                    :style="{
                      backgroundColor: 'var(--bg-base)',
                      borderColor: 'var(--border)',
                      color: 'var(--text-primary)'
                    }"
                  ></textarea>
                  <div
                    v-else
                    class="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed py-6 transition-all"
                    :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-base)' }"
                    @click="imageInputRef?.click()"
                  >
                    <input
                      ref="imageInputRef"
                      type="file"
                      accept="image/*"
                      class="hidden"
                      @change="handleImageUpload"
                    />
                    <div v-if="!presetImageBase64" class="flex flex-col items-center gap-2">
                      <UIcon
                        name="i-heroicons-cloud-arrow-up"
                        size="24"
                        :style="{ color: 'var(--text-muted)' }"
                      />
                      <span class="text-xs" :style="{ color: 'var(--text-muted)' }">
                        点击上传水印图片
                      </span>
                    </div>
                    <img
                      v-else
                      :src="`data:image/png;base64,${presetImageBase64}`"
                      class="max-h-24 max-w-full rounded object-contain"
                      alt="水印图片预览"
                    />
                  </div>
                </div>

                <!-- 透明度 -->
                <div>
                  <label
                    class="mb-1 flex items-center justify-between text-xs"
                    :style="{ color: 'var(--text-muted)' }"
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
                    class="w-full cursor-pointer accent-[#6366f1]"
                  />
                </div>

                <!-- 位置 -->
                <div>
                  <label class="mb-1 block text-xs" :style="{ color: 'var(--text-muted)' }">位置</label>
                  <select
                    v-model="formPosition"
                    class="w-full cursor-pointer rounded-lg border px-3.5 py-2.5 text-sm outline-none transition-all"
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

                <!-- 平铺间距 -->
                <div v-if="formPosition === 'tile'" class="grid grid-cols-2 gap-3">
                  <div>
                    <label class="mb-1 block text-xs" :style="{ color: 'var(--text-muted)' }">
                      水平间距(px)
                    </label>
                    <input
                      v-model.number="formTileGapX"
                      type="number"
                      min="0"
                      max="500"
                      class="w-full rounded-lg border px-3.5 py-2.5 text-sm outline-none transition-all"
                      :style="{
                        backgroundColor: 'var(--bg-base)',
                        borderColor: 'var(--border)',
                        color: 'var(--text-primary)'
                      }"
                    />
                  </div>
                  <div>
                    <label class="mb-1 block text-xs" :style="{ color: 'var(--text-muted)' }">
                      垂直间距(px)
                    </label>
                    <input
                      v-model.number="formTileGapY"
                      type="number"
                      min="0"
                      max="500"
                      class="w-full rounded-lg border px-3.5 py-2.5 text-sm outline-none transition-all"
                      :style="{
                        backgroundColor: 'var(--bg-base)',
                        borderColor: 'var(--border)',
                        color: 'var(--text-primary)'
                      }"
                    />
                  </div>
                </div>

                <!-- 旋转 -->
                <div>
                  <label
                    class="mb-1 flex items-center justify-between text-xs"
                    :style="{ color: 'var(--text-muted)' }"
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
                    class="w-full cursor-pointer accent-[#6366f1]"
                  />
                </div>

                <!-- 字号 -->
                <div v-if="formType === 'text'">
                  <label
                    class="mb-1 flex items-center justify-between text-xs"
                    :style="{ color: 'var(--text-muted)' }"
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

                <!-- 颜色 -->
                <div v-if="formType === 'text'">
                  <label class="mb-1 block text-xs" :style="{ color: 'var(--text-muted)' }">颜色</label>
                  <div class="flex items-center gap-3">
                    <input
                      v-model="formColor"
                      type="color"
                      class="h-9 w-12 cursor-pointer rounded border"
                      :style="{ borderColor: 'var(--border)' }"
                    />
                    <span class="font-mono text-xs" :style="{ color: 'var(--text-muted)' }">
                      {{ formColor }}
                    </span>
                  </div>
                </div>

                <!-- 缩放 -->
                <div v-if="formType === 'image'">
                  <label
                    class="mb-1 flex items-center justify-between text-xs"
                    :style="{ color: 'var(--text-muted)' }"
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
                    class="w-full cursor-pointer accent-[#6366f1]"
                  />
                </div>

                <!-- 预览 -->
                <div
                  class="rounded-lg border p-3"
                  :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-base)' }"
                >
                  <div
                    class="mb-2 flex items-center justify-between text-[10px] font-medium"
                    :style="{ color: 'var(--text-muted)' }"
                  >
                    <span>
                      水印效果预览
                      <span v-if="!canPreview()" class="ml-2" style="color: #f59e0b">
                        （填写水印内容后自动预览）
                      </span>
                      <span
                        v-else-if="samplePaths.some((p) => !!p)"
                        class="ml-2"
                        style="color: #10b981"
                      >
                        （使用实际图片演示）
                      </span>
                      <span v-else-if="sampleImagePath" class="ml-2">
                        （使用内置样本图片演示）
                      </span>
                    </span>
                    <UButton variant="ghost" color="neutral" size="xs" :loading="previewing" @click="requestPreview">
                      <UIcon name="i-heroicons-arrow-path" size="12" />
                      刷新预览
                    </UButton>
                  </div>
                  <div class="flex flex-col items-center gap-3">
                    <div
                      class="mx-auto flex cursor-pointer items-center justify-center overflow-hidden rounded border transition-opacity hover:opacity-90"
                      :style="{
                        borderColor: 'var(--border)',
                        backgroundColor: 'var(--bg-card)',
                        width: '320px',
                        height: '240px'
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
                        <UIcon name="i-heroicons-arrow-path" size="24" class="animate-spin" style="color: #6366f1" />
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

                <!-- 按钮 -->
                <div class="flex gap-2">
                  <UButton
                    v-if="isEditing"
                    variant="ghost"
                    color="neutral"
                    size="md"
                    class="flex-1"
                    @click="cancelEdit"
                  >
                    取消
                  </UButton>
                  <UButton
                    variant="solid"
                    color="primary"
                    size="md"
                    :icon="isEditing ? 'i-heroicons-pencil-square' : 'i-heroicons-check'"
                    :loading="saving"
                    class="flex-1"
                    @click="save"
                  >
                    {{ isEditing ? '更新预设' : '保存预设' }}
                  </UButton>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Transition>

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
        <img :src="showImagePreview" class="max-h-screen max-w-screen object-contain" alt="水印效果" />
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
  </Teleport>
</template>

<style scoped>
.wpe-modal-enter-active,
.wpe-modal-leave-active {
  transition: opacity 0.2s ease;
}
.wpe-modal-enter-from,
.wpe-modal-leave-to {
  opacity: 0;
}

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
