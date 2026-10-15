<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import type { WatermarkPreset, FileInfo, ImageInfo } from '../../../../shared/types/watermark'
import { ipcClient } from '../../ipc/client'
import { renderTextAsImage, stripDataUrl, WATERMARK_POSITION_OPTIONS } from '../../utils/watermark-text'
import WatermarkPresetEditor from '../../components/tools/watermark/WatermarkPresetEditor.vue'

// ——— 通知 ———
const notification = ref('')
const notiType = ref<'success' | 'error' | 'info'>('success')
let notiTimer: ReturnType<typeof setTimeout> | null = null
function notify(msg: string, type: 'success' | 'error' | 'info' = 'success'): void {
  notification.value = msg
  notiType.value = type
  if (notiTimer) clearTimeout(notiTimer)
  notiTimer = setTimeout(() => { notification.value = '' }, 3000)
}

// ——— 文件选择 ———
const fileInfo = ref<FileInfo | null>(null)
const selectingFile = ref(false)

async function selectFile(): Promise<void> {
  selectingFile.value = true
  try {
    const result = await ipcClient.watermark.openFile()
    if (result) {
      fileInfo.value = result
      await extractImages(result.path, result.type)
    }
  } catch (err) {
    notify(`文件选择失败: ${err}`, 'error')
  } finally {
    selectingFile.value = false
  }
}

// ——— 图片提取 ———
const images = ref<ImageInfo[]>([])
const selectedFilenames = ref<Set<string>>(new Set())
const extracting = ref(false)
const tempDir = ref('')

async function extractImages(filePath: string, fileType: 'docx' | 'pptx'): Promise<void> {
  extracting.value = true
  try {
    const result = await ipcClient.watermark.extract(filePath, fileType)
    if (result) {
      images.value = result.images
      tempDir.value = result.tempDir
      // 默认全选
      selectedFilenames.value = new Set(result.images.map(i => i.filename))
    } else {
      images.value = []
      selectedFilenames.value = new Set()
    }
  } catch (err) {
    notify(`图片提取失败: ${err}`, 'error')
  } finally {
    extracting.value = false
  }
}

const allSelected = computed(() => {
  return images.value.length > 0 && selectedFilenames.value.size === images.value.length
})

function toggleAll(): void {
  if (allSelected.value) {
    selectedFilenames.value = new Set()
  } else {
    selectedFilenames.value = new Set(images.value.map(i => i.filename))
  }
}

function toggleImage(filename: string): void {
  const s = new Set(selectedFilenames.value)
  if (s.has(filename)) {
    s.delete(filename)
  } else {
    s.add(filename)
  }
  selectedFilenames.value = s
}

const selectedCount = computed(() => selectedFilenames.value.size)

// ——— 水印预设 ———
const presets = ref<WatermarkPreset[]>([])
const selectedPresetId = ref<string>('')
const loadingPresets = ref(false)

const selectedPreset = computed(() => {
  return presets.value.find(p => p.id === selectedPresetId.value) || null
})

async function loadPresets(): Promise<void> {
  loadingPresets.value = true
  try {
    presets.value = await ipcClient.watermark.getPresets()
    if (presets.value.length > 0 && !selectedPresetId.value) {
      selectedPresetId.value = presets.value[0].id
    }
  } catch (err) {
    notify(`加载预设失败: ${err}`, 'error')
  } finally {
    loadingPresets.value = false
  }
}

onMounted(loadPresets)

// ——— 管理预设模态（弹窗逻辑已抽到 WatermarkPresetEditor 组件）———
const showPresetModal = ref(false)
/** 打开弹窗后直接进入编辑态的预设 id；空串表示新建 */
const editTargetId = ref('')

/** 弹窗预览用的样本图：优先已勾选的文档内图片，其次第一张 */
const samplePaths = computed<string[]>(() => {
  const arr: string[] = []
  const firstSelected = images.value.find(i => selectedFilenames.value.has(i.filename))
  if (firstSelected?.path) arr.push(firstSelected.path)
  if (images.value[0]?.path) arr.push(images.value[0].path)
  return arr
})

async function onPresetSaved(preset: WatermarkPreset): Promise<void> {
  try {
    await ipcClient.watermark.savePreset(preset)
    notify('预设保存成功', 'success')
    await loadPresets()
    selectedPresetId.value = preset.id
    showPresetModal.value = false
  } catch (err) {
    notify(`保存失败: ${err}`, 'error')
  }
}

async function onPresetDelete(id: string): Promise<void> {
  try {
    await ipcClient.watermark.deletePreset(id)
    notify('预设已删除', 'info')
    await loadPresets()
  } catch (err) {
    notify(`删除失败: ${err}`, 'error')
  }
}

// ——— 应用水印 ———
const applying = ref(false)
const resultPath = ref('')

async function applyWatermark(): Promise<void> {
  if (!fileInfo.value) {
    notify('请先选择文件', 'error')
    return
  }
  if (selectedFilenames.value.size === 0) {
    notify('请至少选择一张图片', 'error')
    return
  }
  if (!selectedPreset.value) {
    notify('请选择水印预设', 'error')
    return
  }

  applying.value = true
  resultPath.value = ''
  try {
    let textAsImagePath: string | undefined

    // 如果是文字水印，先渲染为图片
    if (selectedPreset.value.type === 'text' && selectedPreset.value.content) {
      const fontSize = selectedPreset.value.fontSize || 36
      const color = selectedPreset.value.color || '#000000'
      const scale = selectedPreset.value.scale || 100
      const dataUrl = renderTextAsImage(selectedPreset.value.content, fontSize, color, scale)
      textAsImagePath = await ipcClient.watermark.saveTempImage(stripDataUrl(dataUrl))
    }

    const path = await ipcClient.watermark.apply({
      filePath: fileInfo.value.path,
      fileType: fileInfo.value.type,
      imageFilenames: Array.from(selectedFilenames.value),
      presetId: selectedPreset.value.id,
      textAsImagePath
    })
    if (path) {
      resultPath.value = path
      notify('水印添加完成！', 'success')
    } else {
      notify('水印添加失败，请重试', 'error')
    }
  } catch (err) {
    notify(`水印添加失败: ${err}`, 'error')
  } finally {
    applying.value = false
  }
}

async function openOutputFolder(): Promise<void> {
  if (!resultPath.value) return
  try {
    await ipcClient.watermark.openFolder(resultPath.value)
  } catch (err) {
    notify(`打开文件夹失败: ${err}`, 'error')
  }
}
</script>

<template>
  <div class="flex h-full flex-col overflow-hidden">
    <div class="flex-1 overflow-y-auto p-6">
      <div class="mx-auto max-w-5xl space-y-6">

        <!-- ===== 通知 ===== -->
        <Teleport to="body">
          <Transition name="fade">
            <div
              v-if="notification"
              class="fixed right-6 top-20 z-50 rounded-lg px-4 py-2.5 text-sm font-medium shadow-lg"
              :style="{
                backgroundColor: notiType === 'success' ? '#10b981' : notiType === 'error' ? '#ef4444' : '#6366f1',
                color: '#fff'
              }"
            >
              {{ notification }}
            </div>
          </Transition>
        </Teleport>

        <!-- ===== 1. 文件选择 ===== -->
        <div
          class="rounded-xl border"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
        >
          <div
            class="flex items-center justify-between border-b px-5 py-3.5"
            :style="{ borderColor: 'var(--border)' }"
          >
            <div class="flex items-center gap-2.5">
              <div class="h-2.5 w-2.5 rounded-full" style="background-color: #6366f1"></div>
              <span class="text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">选择文件</span>
            </div>
          </div>
          <div class="p-5">
            <div v-if="!fileInfo" class="flex items-center gap-3">
              <UButton
                variant="solid"
                color="primary"
                size="md"
                icon="i-heroicons-document-plus"
                :loading="selectingFile"
                @click="selectFile"
              >
                选择文件
              </UButton>
              <span class="text-xs" :style="{ color: 'var(--text-muted)' }">支持 DOCX / PPTX 格式</span>
            </div>
            <div v-else class="flex items-center justify-between">
              <div class="flex items-center gap-3">
                <div
                  class="flex h-10 w-10 items-center justify-center rounded-lg"
                  :style="{
                    backgroundColor: fileInfo.type === 'docx' ? '#6366f118' : '#f59e0b18',
                    color: fileInfo.type === 'docx' ? '#6366f1' : '#f59e0b'
                  }"
                >
                  <UIcon
                    :name="fileInfo.type === 'docx' ? 'i-heroicons-document-text' : 'i-heroicons-presentation-chart-bar'"
                    size="20"
                  />
                </div>
                <div>
                  <div class="text-sm font-medium" :style="{ color: 'var(--text-primary)' }">{{ fileInfo.name }}</div>
                  <div class="text-xs" :style="{ color: 'var(--text-muted)' }">
                    类型：{{ fileInfo.type === 'docx' ? 'Word 文档' : 'PowerPoint 演示文稿' }}
                  </div>
                </div>
              </div>
              <UButton variant="ghost" color="neutral" size="sm" icon="i-heroicons-arrow-path" @click="selectFile">
                重新选择
              </UButton>
            </div>
          </div>
        </div>

        <!-- ===== 2. 图片列表 ===== -->
        <div
          v-if="images.length > 0"
          class="rounded-xl border"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
        >
          <div
            class="flex items-center justify-between border-b px-5 py-3.5"
            :style="{ borderColor: 'var(--border)' }"
          >
            <div class="flex items-center gap-2.5">
              <div class="h-2.5 w-2.5 rounded-full" style="background-color: #10b981"></div>
              <span class="text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">
                图片列表
              </span>
              <span class="text-xs" :style="{ color: 'var(--text-muted)' }">
                (已选 {{ selectedCount }}/{{ images.length }} 张)
              </span>
            </div>
            <UButton variant="ghost" color="neutral" size="xs" @click="toggleAll">
              <template v-if="extracting">
                <UIcon name="i-heroicons-arrow-path" size="12" class="animate-spin" />
              </template>
              {{ allSelected ? '取消全选' : '全选' }}
            </UButton>
          </div>
          <div class="p-5">
            <div v-if="extracting" class="flex items-center justify-center py-8">
              <UIcon name="i-heroicons-arrow-path" size="24" class="animate-spin" :style="{ color: 'var(--primary)' }" />
              <span class="ml-2 text-sm" :style="{ color: 'var(--text-muted)' }">正在提取图片…</span>
            </div>
            <div
              v-else
              class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6"
            >
              <div
                v-for="img in images"
                :key="img.filename"
                class="group relative cursor-pointer rounded-lg border p-2 transition-all"
                :class="{ 'ring-2': selectedFilenames.has(img.filename) }"
                :style="{
                  borderColor: selectedFilenames.has(img.filename) ? 'var(--primary)' : 'var(--border)',
                  backgroundColor: 'var(--bg-elevated)',
                  '--tw-ring-color': 'var(--primary)'
                }"
                @click="toggleImage(img.filename)"
              >
                <!-- 勾选框 -->
                <div
                  class="absolute right-2 top-2 z-10 flex h-5 w-5 items-center justify-center rounded border-2 text-white transition-all"
                  :style="{
                    borderColor: selectedFilenames.has(img.filename) ? 'var(--primary)' : 'var(--border)',
                    backgroundColor: selectedFilenames.has(img.filename) ? 'var(--primary)' : 'transparent'
                  }"
                >
                  <UIcon v-if="selectedFilenames.has(img.filename)" name="i-heroicons-check" size="10" />
                </div>
                <!-- 缩略图 -->
                <div class="mb-1.5 flex aspect-[4/3] items-center justify-center overflow-hidden rounded-md">
                  <img
                    :src="img.preview"
                    :alt="img.filename"
                    class="max-h-full max-w-full object-contain"
                  />
                </div>
                <!-- 文件名 -->
                <div
                  class="truncate text-center text-[10px]"
                  :style="{ color: 'var(--text-muted)' }"
                  :title="img.filename"
                >
                  {{ img.filename }}
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- ===== 3. 水印预设 ===== -->
        <div
          class="rounded-xl border"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
        >
          <div
            class="flex items-center justify-between border-b px-5 py-3.5"
            :style="{ borderColor: 'var(--border)' }"
          >
            <div class="flex items-center gap-2.5">
              <div class="h-2.5 w-2.5 rounded-full" style="background-color: #f59e0b"></div>
              <span class="text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">水印预设</span>
            </div>
          </div>
          <div class="space-y-4 p-5">
            <!-- 预设选择 + 操作 -->
            <div class="flex items-center gap-3">
              <div class="relative flex-1">
                <select
                  v-if="presets.length > 0"
                  v-model="selectedPresetId"
                  class="w-full cursor-pointer rounded-lg border px-4 py-2.5 pr-10 text-sm outline-none transition-all"
                  :style="{ backgroundColor: 'var(--bg-base)', borderColor: 'var(--border)', color: 'var(--text-primary)' }"
                >
                  <option v-for="p in presets" :key="p.id" :value="p.id" class="text-sm">{{ p.name }}</option>
                </select>
                <div
                  v-else
                  class="rounded-lg border px-4 py-2.5 text-sm"
                  :style="{ backgroundColor: 'var(--bg-base)', borderColor: 'var(--border)', color: 'var(--text-muted)' }"
                >
                  {{ loadingPresets ? '加载中…' : '暂无预设，请先创建' }}
                </div>
              </div>
               <UButton
                 v-if="selectedPreset"
                 variant="ghost"
                 color="neutral"
                 size="sm"
                 square
                 icon="i-heroicons-pencil-square"
                 title="编辑预设"
                 @click="editTargetId = selectedPreset.id; showPresetModal = true"
               />
               <UButton
                 v-if="selectedPreset"
                 variant="ghost"
                 color="error"
                 size="sm"
                 square
                 icon="i-heroicons-trash"
                 title="删除预设"
                 @click="onPresetDelete(selectedPreset.id)"
               />
              <UButton
                variant="soft"
                color="warning"
                icon="i-heroicons-plus"
                @click="editTargetId = ''; showPresetModal = true"
              >
                新建预设
              </UButton>
            </div>

            <!-- 当前预设信息 -->
            <div
              v-if="selectedPreset"
              class="rounded-lg px-4 py-3 text-xs space-y-1"
              :style="{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }"
            >
              <div class="flex items-center gap-4">
                <span>
                  类型：
                  <span class="font-medium" :style="{ color: 'var(--text-primary)' }">
                    {{ selectedPreset.type === 'text' ? '文字水印' : '图片水印' }}
                  </span>
                </span>
                <span>
                  透明度：
                  <span class="font-medium" :style="{ color: 'var(--text-primary)' }">{{ selectedPreset.opacity }}%</span>
                </span>
                <span>
                  位置：
                  <span class="font-medium" :style="{ color: 'var(--text-primary)' }">
                    {{ WATERMARK_POSITION_OPTIONS.find(p => p.value === selectedPreset!.position)?.label }}
                  </span>
                </span>
                <span>
                  旋转：
                  <span class="font-medium" :style="{ color: 'var(--text-primary)' }">{{ selectedPreset.rotation }}°</span>
                </span>
              </div>
            </div>
          </div>
        </div>

        <!-- ===== 4. 应用水印 ===== -->
        <div
          class="rounded-xl border"
          :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }"
        >
          <div
            class="flex items-center justify-between border-b px-5 py-3.5"
            :style="{ borderColor: 'var(--border)' }"
          >
            <div class="flex items-center gap-2.5">
              <div class="h-2.5 w-2.5 rounded-full" style="background-color: #06b6d4"></div>
              <span class="text-sm font-semibold" :style="{ color: 'var(--text-primary)' }">执行操作</span>
            </div>
          </div>
          <div class="space-y-4 p-5">
            <UButton
              variant="solid"
              color="primary"
              size="lg"
              icon="i-heroicons-sparkles"
              :loading="applying"
              :disabled="!fileInfo || selectedFilenames.size === 0 || !selectedPreset"
              class="w-full sm:w-auto"
              @click="applyWatermark"
            >
              开始添加水印
            </UButton>

            <!-- 结果 -->
            <div
              v-if="resultPath"
              class="rounded-lg border px-4 py-3"
              :style="{ borderColor: 'rgba(16,185,129,0.3)', backgroundColor: 'rgba(16,185,129,0.05)' }"
            >
              <div class="flex items-center justify-between">
                <div class="flex items-center gap-2">
                  <UIcon name="i-heroicons-check-circle" size="16" style="color: #10b981" />
                  <span class="text-sm" :style="{ color: 'var(--text-primary)' }">
                    已保存到：
                  </span>
                  <span
                    class="max-w-[300px] truncate text-sm font-mono"
                    :style="{ color: '#10b981' }"
                    :title="resultPath"
                  >
                    {{ resultPath }}
                  </span>
                </div>
                <UButton variant="soft" color="neutral" size="sm" icon="i-heroicons-folder-open" @click="openOutputFolder">
                  打开文件夹
                </UButton>
              </div>
            </div>
          </div>
        </div>

      </div>
    </div>

    <!-- 水印预设编辑弹窗（与批量图片加水印工具共用） -->
    <WatermarkPresetEditor
      :open="showPresetModal"
      :presets="presets"
      :sample-paths="samplePaths"
      :edit-preset-id="editTargetId"
      @close="showPresetModal = false"
      @saved="onPresetSaved"
      @delete="onPresetDelete"
    />
  </div>
</template>

<style scoped>
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}

/* 弹窗过渡已随 WatermarkPresetEditor 组件移走 */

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
