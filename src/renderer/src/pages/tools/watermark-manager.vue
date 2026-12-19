<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { WatermarkPreset } from '../../../../shared/types/watermark'
import { normalizeWatermarkItems } from '../../../../shared/watermark-preset'
import { ipcClient } from '../../ipc/client'
import { presetContentSummary, presetMetaSummary } from '../../utils/watermark-preset-view'
import WatermarkPresetForm from '../../components/tools/watermark/WatermarkPresetForm.vue'

const ACCENT = '#06b6d4'

// ——— 通知 ———
const notification = ref('')
const notiType = ref<'success' | 'error' | 'info'>('success')
let notiTimer: ReturnType<typeof setTimeout> | null = null
function notify(msg: string, type: 'success' | 'error' | 'info' = 'success'): void {
  notification.value = msg
  notiType.value = type
  if (notiTimer) clearTimeout(notiTimer)
  notiTimer = setTimeout(() => {
    notification.value = ''
  }, 3000)
}

// ——— 列表与选中态 ———
const presets = ref<WatermarkPreset[]>([])
const loading = ref(true)
const selectedId = ref('')
/** 右侧是否处于「新建」状态 */
const creating = ref(false)
const saving = ref(false)
/** 表单 key：切换预设时强制重建，避免旧表单状态残留 */
const formKey = ref(0)
/** 待二次确认删除的预设 id */
const pendingDeleteId = ref('')

const currentPreset = computed(() => presets.value.find((p) => p.id === selectedId.value) ?? null)
const formPreset = computed(() => (creating.value ? null : currentPreset.value))

function itemCountText(preset: WatermarkPreset): string {
  const count = normalizeWatermarkItems(preset).length
  return count > 1 ? `${count} 组` : presetContentSummary(preset)
}

async function load(): Promise<void> {
  loading.value = true
  try {
    presets.value = await ipcClient.watermark.getPresets()
    if (presets.value.length === 0) {
      selectedId.value = ''
      creating.value = true
      return
    }
    if (!presets.value.some((p) => p.id === selectedId.value)) {
      selectedId.value = presets.value[0].id
      creating.value = false
      formKey.value += 1
    }
  } catch (err) {
    notify(`加载预设失败: ${err}`, 'error')
  } finally {
    loading.value = false
  }
}

onMounted(load)

function selectPreset(id: string): void {
  if (pendingDeleteId.value === id) return
  pendingDeleteId.value = ''
  creating.value = false
  selectedId.value = id
  formKey.value += 1
}

function startCreate(): void {
  pendingDeleteId.value = ''
  creating.value = true
  selectedId.value = ''
  formKey.value += 1
}

async function onSaved(preset: WatermarkPreset): Promise<void> {
  saving.value = true
  try {
    await ipcClient.watermark.savePreset(preset)
    notify('预设已保存', 'success')
    await load()
    creating.value = false
    selectedId.value = preset.id
    formKey.value += 1
  } catch (err) {
    notify(`保存失败: ${err}`, 'error')
  } finally {
    saving.value = false
  }
}

async function duplicatePreset(preset: WatermarkPreset): Promise<void> {
  const copy: WatermarkPreset = {
    ...preset,
    id: `preset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: `${preset.name} 副本`,
    items: normalizeWatermarkItems(preset).map((item) => ({ ...item }))
  }
  try {
    await ipcClient.watermark.savePreset(copy)
    notify('已复制为新预设', 'success')
    await load()
    creating.value = false
    selectedId.value = copy.id
    formKey.value += 1
  } catch (err) {
    notify(`复制失败: ${err}`, 'error')
  }
}

function askDelete(id: string): void {
  pendingDeleteId.value = pendingDeleteId.value === id ? '' : id
}

async function confirmDelete(id: string): Promise<void> {
  try {
    await ipcClient.watermark.deletePreset(id)
    pendingDeleteId.value = ''
    notify('预设已删除', 'info')
    const wasSelected = selectedId.value === id
    await load()
    if (wasSelected) {
      if (presets.value.length === 0) {
        creating.value = true
        selectedId.value = ''
      } else {
        creating.value = false
        selectedId.value = presets.value[0].id
      }
      formKey.value += 1
    }
  } catch (err) {
    notify(`删除失败: ${err}`, 'error')
  }
}

function cancelEdit(): void {
  if (presets.value.length === 0) {
    notify('还没有预设，先创建一个', 'info')
    return
  }
  selectPreset(presets.value[0].id)
}
</script>

<template>
  <div class="tool-page tool-watermark-manager relative flex h-full min-h-0 flex-col overflow-hidden">
    <!-- 顶部标题栏 -->
    <div
      class="wm-head flex shrink-0 items-center gap-3 border-b px-1 pb-3"
      :style="{ borderColor: 'var(--border)' }"
    >
      <div
        class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
        :style="{ backgroundColor: 'rgba(6,182,212,0.1)', color: ACCENT }"
      >
        <UIcon name="i-heroicons-swatch" size="18" />
      </div>
      <div class="min-w-0 flex-1">
        <div class="text-[15px] font-semibold" :style="{ color: 'var(--text-primary)' }">
          水印管理
        </div>
        <div class="truncate text-[11px]" :style="{ color: 'var(--text-muted)' }">
          水印预设的唯一维护入口 · DOCX/PPT 水印与批量图片加水印共用这份配置
        </div>
      </div>
      <span class="shrink-0 text-[11px]" :style="{ color: 'var(--text-muted)' }">
        共 {{ presets.length }} 个预设
      </span>
      <UButton variant="soft" color="info" icon="i-heroicons-plus" @click="startCreate">
        新建预设
      </UButton>
    </div>

    <!-- 主体 -->
    <div class="wm-layout flex min-h-0 flex-1 gap-4 pt-3">
      <!-- 左栏：预设列表 -->
      <aside
        class="wm-presets flex w-[300px] shrink-0 flex-col overflow-hidden rounded-xl border"
        :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-card)' }"
      >
        <div
          class="flex items-center justify-between border-b px-3.5 py-2.5"
          :style="{ borderColor: 'var(--border)' }"
        >
          <span
            class="text-[11px] font-semibold uppercase tracking-wider"
            :style="{ color: 'var(--text-secondary)' }"
          >
            预设列表
          </span>
          <span class="text-[10.5px]" :style="{ color: 'var(--text-muted)' }">
            {{ loading ? '加载中…' : `${presets.length} 项` }}
          </span>
        </div>

        <div class="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2">
          <div
            v-for="p in presets"
            :key="p.id"
            class="wp-preset-card group cursor-pointer rounded-lg border px-2.5 py-2 transition-colors"
            :class="{
              'is-active': !creating && p.id === selectedId,
              'is-pending': pendingDeleteId === p.id
            }"
            @click="selectPreset(p.id)"
          >
            <div class="flex items-center gap-2">
              <span
                class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md"
                :style="{
                  backgroundColor:
                    p.type === 'text' ? 'rgba(99,102,241,0.12)' : 'rgba(16,185,129,0.12)',
                  color: p.type === 'text' ? '#6366f1' : '#10b981'
                }"
              >
                <UIcon
                  :name="p.type === 'text' ? 'i-heroicons-font-case' : 'i-heroicons-photo'"
                  size="13"
                />
              </span>
              <span
                class="min-w-0 flex-1 truncate text-[12.5px] font-medium"
                :style="{ color: 'var(--text-primary)' }"
              >
                {{ p.name }}
              </span>
              <span
                class="shrink-0 rounded px-1 py-0.5 text-[9.5px]"
                :style="{ backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }"
              >
                {{ itemCountText(p) }}
              </span>
            </div>

            <div class="mt-1 truncate pl-8 text-[10.5px]" :style="{ color: 'var(--text-muted)' }">
              {{ presetMetaSummary(p) }}
            </div>

            <!-- 二次确认删除 -->
            <div
              v-if="pendingDeleteId === p.id"
              class="mt-2 flex items-center justify-between gap-2 rounded-md px-2 py-1.5"
              style="background-color: rgba(239, 68, 68, 0.08)"
              @click.stop
            >
              <span class="text-[10.5px]" style="color: #ef4444">删除后不可恢复</span>
              <div class="flex items-center gap-1">
                <button
                  class="cursor-pointer rounded px-1.5 py-0.5 text-[10.5px] transition-opacity hover:opacity-70"
                  :style="{ color: 'var(--text-secondary)' }"
                  @click="pendingDeleteId = ''"
                >
                  取消
                </button>
                <button
                  class="cursor-pointer rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-opacity hover:opacity-70"
                  style="background-color: #ef4444; color: #fff"
                  @click="confirmDelete(p.id)"
                >
                  删除
                </button>
              </div>
            </div>

            <!-- 行内操作 -->
            <div
              v-else
              class="mt-1.5 flex items-center justify-end gap-1 opacity-0 transition-opacity group-hover:opacity-100"
              :class="{ 'opacity-100': !creating && p.id === selectedId }"
              @click.stop
            >
              <button
                class="flex h-5 cursor-pointer items-center gap-1 rounded px-1.5 text-[10px] transition-opacity hover:opacity-70"
                :style="{ color: 'var(--text-secondary)' }"
                title="复制一份"
                @click="duplicatePreset(p)"
              >
                <UIcon name="i-heroicons-document-duplicate" size="11" />
                复制
              </button>
              <button
                class="flex h-5 cursor-pointer items-center gap-1 rounded px-1.5 text-[10px] transition-opacity hover:opacity-70"
                style="color: #ef4444"
                title="删除预设"
                @click="askDelete(p.id)"
              >
                <UIcon name="i-heroicons-trash" size="11" />
                删除
              </button>
            </div>
          </div>

          <!-- 列表为空 -->
          <div
            v-if="!loading && presets.length === 0"
            class="flex flex-col items-center gap-2 px-3 py-10 text-center"
            :style="{ color: 'var(--text-muted)' }"
          >
            <UIcon name="i-heroicons-swatch" size="26" class="opacity-30" />
            <span class="text-[11.5px]">还没有水印预设</span>
            <UButton
              variant="soft"
              color="info"
              size="xs"
              icon="i-heroicons-plus"
              @click="startCreate"
            >
              新建第一个
            </UButton>
          </div>
        </div>
      </aside>

      <!-- 右栏：编辑表单 -->
      <section
        class="wm-editor-section flex min-w-0 flex-1 flex-col overflow-y-auto rounded-xl border"
        :style="{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-card)' }"
      >
        <WatermarkPresetForm
          v-if="creating || formPreset"
          :key="formKey"
          :preset="formPreset"
          :saving="saving"
          @saved="onSaved"
          @cancel="cancelEdit"
        />

        <div
          v-else
          class="flex flex-1 flex-col items-center justify-center gap-2"
          :style="{ color: 'var(--text-muted)' }"
        >
          <UIcon name="i-heroicons-cursor-arrow-rays" size="28" class="opacity-30" />
          <span class="text-sm">从左侧选一个预设开始编辑</span>
        </div>
      </section>
    </div>

    <!-- 通知 -->
    <Transition name="fade">
      <div
        v-if="notification"
        class="pointer-events-none absolute right-0 top-12 z-30 rounded-lg border px-3.5 py-2 text-xs shadow-lg"
        :style="{
          backgroundColor: 'var(--bg-card)',
          borderColor:
            notiType === 'error' ? '#ef4444' : notiType === 'info' ? '#06b6d4' : '#10b981',
          color: 'var(--text-primary)'
        }"
      >
        {{ notification }}
      </div>
    </Transition>
  </div>
</template>

<style scoped>
/* 未选中时卡片只做浅色描边提示，选中用主题色描边 + 浅底 */
.wp-preset-card {
  border-color: var(--border);
  background-color: var(--bg-base);
}

.wp-preset-card:hover {
  background-color: var(--bg-card-hover);
}

.wp-preset-card.is-active {
  border-color: #06b6d4;
  background-color: rgba(6, 182, 212, 0.08);
}

.wp-preset-card.is-pending {
  border-color: #ef4444;
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
