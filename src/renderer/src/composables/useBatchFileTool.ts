import { ref, computed, watch } from 'vue'
import type { ScannedFile } from '../../../shared/types/scan'
import { createNameMatcher } from '../../../shared/name-filter'

/**
 * 三个批量工具页（file-rename / image-watermark / video-watermark）共用的视图层状态：
 * 目录、扫描结果、勾选、文件名筛选、分页，以及扫描生命周期的状态重置方法。
 *
 * 各页特有的部分（规则 / 预设 / 缩略图 / ffmpeg / 预览 / apply IPC / 持久化）仍留在页面里。
 * 扫描本身不走 composable —— 三页的 scan 入参与前置校验不同，页面调用 beginScan / failScan /
 * finishScan 即可复用全部状态编排。
 */
export interface BatchScanResult {
  files: ScannedFile[]
  truncated: boolean
  elapsedMs: number
}

export interface UseBatchFileToolOptions {
  /** 每页展示数量，默认 100 */
  pageSize?: number
  /** 单个文件勾选变化后的回调，checked 是变化后该路径是否处于勾选状态 */
  onToggle?: (path: string, checked: boolean) => void
}

export function useBatchFileTool(options: UseBatchFileToolOptions = {}) {
  const PAGE = options.pageSize ?? 100

  // ——— 目录与扫描结果 ———
  const rootDir = ref('')
  const files = ref<ScannedFile[]>([])
  const selected = ref<Set<string>>(new Set())
  const scanning = ref(false)
  const scanError = ref('')
  const truncated = ref(false)
  const scanElapsed = ref(0)
  const nameFilter = ref('')

  // ——— 分页 ———
  const visibleCount = ref(PAGE)

  // ——— 文件名筛选（纯视图层过滤，不触发重扫）———
  const nameMatcher = computed(() => createNameMatcher(nameFilter.value))
  const filteredFiles = computed(() => {
    const test = nameMatcher.value
    return test ? files.value.filter((f) => test(f.name, f.baseName)) : files.value
  })
  const visibleFiles = computed(() => filteredFiles.value.slice(0, visibleCount.value))

  watch(nameFilter, () => {
    visibleCount.value = PAGE
  })

  // ——— 勾选 ———
  const selectedFiles = computed(() => files.value.filter((f) => selected.value.has(f.path)))
  const selectedCount = computed(() => selected.value.size)
  const allChecked = computed(() => {
    const list = filteredFiles.value
    return list.length > 0 && list.every((f) => selected.value.has(f.path))
  })

  /** 已勾选但被文件名筛掉的数量（筛选是视图过滤，不会自动改勾选状态） */
  const outOfFilterSelectedCount = computed(() => {
    if (!nameMatcher.value) return 0
    const inFilter = new Set(filteredFiles.value.map((f) => f.path))
    let n = 0
    for (const p of selected.value) {
      if (!inFilter.has(p)) n++
    }
    return n
  })

  function toggle(path: string): void {
    const next = new Set(selected.value)
    const checked = !next.has(path)
    if (checked) next.add(path)
    else next.delete(path)
    selected.value = next
    options.onToggle?.(path, checked)
  }

  /** 全选 / 取消全选只作用于筛选命中的文件，避免误操作筛掉的那些 */
  function toggleAll(): void {
    const next = new Set(selected.value)
    if (allChecked.value) {
      for (const f of filteredFiles.value) next.delete(f.path)
    } else {
      for (const f of filteredFiles.value) next.add(f.path)
    }
    selected.value = next
  }

  /** 把勾选范围收窄到筛选结果 */
  function selectOnlyFiltered(): void {
    selected.value = new Set(filteredFiles.value.map((f) => f.path))
  }

  // ——— 扫描生命周期（页面在 IPC 前后调用）———
  function beginScan(): void {
    scanning.value = true
    scanError.value = ''
    files.value = []
    selected.value = new Set()
    visibleCount.value = PAGE
  }

  function failScan(error: string): void {
    scanning.value = false
    scanError.value = error
  }

  /** 扫描成功：落结果并默认全选，返回落库后的文件列表供页面做缩略图 / 预览联动 */
  function finishScan(res: BatchScanResult): ScannedFile[] {
    scanning.value = false
    files.value = res.files
    truncated.value = res.truncated
    scanElapsed.value = res.elapsedMs
    selected.value = new Set(res.files.map((f) => f.path))
    return res.files
  }

  function formatSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`
    if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`
    return `${(bytes / 1073741824).toFixed(2)} GB`
  }

  return {
    PAGE,
    rootDir,
    files,
    selected,
    scanning,
    scanError,
    truncated,
    scanElapsed,
    nameFilter,
    visibleCount,
    nameMatcher,
    filteredFiles,
    visibleFiles,
    selectedFiles,
    selectedCount,
    allChecked,
    outOfFilterSelectedCount,
    toggle,
    toggleAll,
    selectOnlyFiltered,
    beginScan,
    failScan,
    finishScan,
    formatSize
  }
}
