import { onMounted, ref } from 'vue'
import { ipcClient } from '../../ipc/client'

/** 首次数据目录引导的显示状态，从 AppLayout.vue 抽出 */
export function useDataDirSetup() {
  const visible = ref(false)
  const defaultDir = ref('')

  onMounted(async () => {
    try {
      const configured = await ipcClient.isDataDirConfigured()
      if (!configured) {
        defaultDir.value = await ipcClient.getDataDir()
        visible.value = true
      }
    } catch (e) {
      console.error('[AppLayout] Failed to check data dir configured:', e)
    }
  })

  function close(): void {
    visible.value = false
  }

  return { visible, defaultDir, close }
}
