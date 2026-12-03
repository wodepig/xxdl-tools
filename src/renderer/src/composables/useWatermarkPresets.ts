import { ref, computed } from 'vue'
import type { WatermarkPreset } from '../../../shared/types/watermark'
import { ipcClient } from '../ipc/client'

/**
 * 水印预设 CRUD。
 *
 * 走已有的 `watermark:get-presets / save-preset / delete-preset`，
 * 与 DOCX/PPT 水印工具共用 workbench.db 里的 tool_watermark_presets 表，两边实时互通。
 */
export function useWatermarkPresets() {
  const presets = ref<WatermarkPreset[]>([])
  const selectedPresetId = ref('')
  const loading = ref(false)

  const selectedPreset = computed(
    () => presets.value.find((p) => p.id === selectedPresetId.value) ?? null
  )

  async function load(): Promise<void> {
    loading.value = true
    try {
      presets.value = await ipcClient.watermark.getPresets()
      if (presets.value.length > 0 && !selectedPresetId.value) {
        selectedPresetId.value = presets.value[0].id
      }
    } catch (err) {
      console.error('[watermark-presets] 加载失败:', err)
    } finally {
      loading.value = false
    }
  }

  async function save(preset: WatermarkPreset): Promise<void> {
    await ipcClient.watermark.savePreset(preset)
    await load()
    selectedPresetId.value = preset.id
  }

  async function remove(id: string): Promise<void> {
    await ipcClient.watermark.deletePreset(id)
    await load()
    if (selectedPresetId.value === id) selectedPresetId.value = ''
  }

  /** 新建预设的 id（加随机后缀，避免两个页面同毫秒冲突） */
  function newPresetId(): string {
    return `preset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
  }

  return { presets, selectedPresetId, selectedPreset, loading, load, save, remove, newPresetId }
}
