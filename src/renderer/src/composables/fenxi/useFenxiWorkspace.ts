import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import type {
  FenxiCleanResult,
  FenxiCleanTarget,
  FenxiConnectionResult,
  FenxiCreateResult,
  FenxiDbConfig,
  FenxiDriverProgress,
  FenxiDriverStatus,
  FenxiEnvInfo,
  FenxiListEntry,
  FenxiMaterial,
  FenxiParseResult,
  FenxiState,
  FenxiSummaryMatchMode,
  FenxiSummaryOverride,
  FenxiSummaryOverrides,
  FenxiSummaryResult,
  FenxiSummaryRow
} from '../../../../shared/types/fenxi-tools'
import { FENXI_IPC } from '../../../../shared/types/fenxi-tools'
import { ipcClient } from '../../ipc/client'
import { useProgressListener } from '../useProgressListener'
import {
  formatJsonText,
  formatSize,
  formatTime,
  rowResultName,
  statusColor
} from './useFenxiFormat'

/**
 * fenxi-tools 五步向导的单一响应式上下文。
 * 字段里放的是 Ref / ComputedRef 本身（不是 .value），Step 组件在 template 里
 * 用 ctx.xxx.value 访问，保持与原来 setup 顶层 ref 自动解包一致的渲染结果。
 */
export interface FenxiWorkspace {
  // ——— 常量 ———
  ACCENT: string
  STEPS: readonly { readonly title: string; readonly desc: string }[]
  STATUS_TEXT: Record<FenxiListEntry['status'], string>
  SUMMARY_STATUS_TEXT: Record<FenxiSummaryRow['status'], string>

  // ——— 通用状态 ———
  loading: Ref<boolean>
  state: Ref<FenxiState | null>
  step: Ref<number>
  busy: Ref<boolean>
  notice: Ref<{ type: 'success' | 'error' | 'info'; text: string } | null>
  notify: (text: string, type?: 'success' | 'error' | 'info') => void
  loadState: () => Promise<void>
  goStep: (index: number) => Promise<void>
  workDir: ComputedRef<string>
  driver: ComputedRef<FenxiDriverStatus>
  stepDone: ComputedRef<boolean[]>

  // ——— 步骤 1：工作目录 ———
  workDirInput: Ref<string>
  pickWorkDir: () => Promise<void>
  applyWorkDir: () => Promise<void>
  openDir: (subPath?: string) => Promise<void>

  // ——— 步骤 2：.env / 驱动 / 连接 ———
  env: Ref<FenxiEnvInfo | null>
  envForm: Ref<FenxiDbConfig>
  showPassword: Ref<boolean>
  saveEnv: () => Promise<void>
  connResult: Ref<FenxiConnectionResult | null>
  testing: Ref<boolean>
  testConnection: () => Promise<void>
  driverForm: Ref<{ registry: string; version: string; dir: string }>
  downloading: Ref<boolean>
  progress: Ref<FenxiDriverProgress | null>
  downloadDriver: () => Promise<void>
  pickDriverDir: () => Promise<void>
  setDriverDir: () => Promise<void>

  // ——— 步骤 3：导入清单 ———
  listFilePath: Ref<string>
  listText: Ref<string>
  parseResult: Ref<FenxiParseResult | null>
  forceOverwrite: Ref<boolean>
  createResult: Ref<FenxiCreateResult | null>
  selectedIds: Ref<Set<string>>
  pickListFile: () => Promise<void>
  parseFromText: () => Promise<void>
  parseList: (params: { filePath?: string; text?: string }) => Promise<void>
  toggleEntry: (entry: FenxiListEntry) => void
  toggleAll: () => void
  createMaterials: () => Promise<void>

  // ——— 清理目录 ———
  cleanTargets: Ref<FenxiCleanTarget[]>
  cleanSelected: Ref<Set<string>>
  cleanBusy: Ref<boolean>
  cleanLast: Ref<FenxiCleanResult | null>
  cleanQuery: Ref<string>
  materialTargets: ComputedRef<FenxiCleanTarget[]>
  resultTarget: ComputedRef<FenxiCleanTarget | null>
  filteredCleanTargets: ComputedRef<FenxiCleanTarget[]>
  loadCleanTargets: () => Promise<void>
  toggleClean: (name: string) => void
  selectAllClean: () => void
  runClean: () => Promise<void>

  // ——— 步骤 4：req.json 编辑 ———
  materials: Ref<FenxiMaterial[]>
  materialQuery: Ref<string>
  currentDir: Ref<string>
  editorText: Ref<string>
  editorMessage: Ref<string>
  editorDirty: Ref<boolean>
  editorValid: Ref<boolean>
  onlyLastImport: Ref<boolean>
  lastDirs: ComputedRef<string[]>
  materialFilter: ComputedRef<string[] | undefined>
  filteredMaterials: ComputedRef<FenxiMaterial[]>
  summaryScope: ComputedRef<string>
  loadMaterials: () => Promise<void>
  toggleScope: () => void
  removeFromList: (dirName: string) => Promise<void>
  openMaterial: (dirName: string) => Promise<void>
  formatEditor: () => void
  saveReq: () => Promise<void>

  // ——— 步骤 5：汇总 ———
  summaryRows: Ref<FenxiSummaryRow[]>
  summaryResult: Ref<FenxiSummaryResult | null>
  summarizing: Ref<boolean>
  requeryingDir: Ref<string>
  mapFileNameInput: Ref<string>
  defaultMatchMode: Ref<FenxiSummaryMatchMode>
  buildOverrides: (only?: string[]) => FenxiSummaryOverrides
  setQueryParam: (row: FenxiSummaryRow, event: Event) => void
  toggleMatchMode: (row: FenxiSummaryRow) => void
  setAllMatchMode: (mode: FenxiSummaryMatchMode) => void
  chooseMatchMode: (mode: FenxiSummaryMatchMode) => void
  setOutputName: (row: FenxiSummaryRow, event: Event) => void
  resetQueryParam: (row: FenxiSummaryRow) => void
  onQueryBlur: (row: FenxiSummaryRow) => void
  pickCandidate: (row: FenxiSummaryRow, id: string) => void
  rowResultName: (row: FenxiSummaryRow) => string
  statusColor: (status: FenxiSummaryRow['status']) => { bg: string; fg: string }
  requeryRow: (row: FenxiSummaryRow) => Promise<void>
  saveOutputConfig: () => Promise<void>
  cleanResultOnly: () => Promise<void>
  previewSummary: () => Promise<void>
  runSummary: () => Promise<void>

  // ——— 纯格式化工具 ———
  formatTime: (ms: number) => string
  formatSize: (bytes: number) => string
}

/**
 * 分析云工具（fenxi-tools）
 *
 * 五步向导：工作目录 -> 数据库 -> 导入清单 -> 编辑 req.json -> 汇总输出。
 * 步骤只做导航与状态提示，任何一步都能直接点进去（用户明确要求不强制顺序）。
 */
export function useFenxiWorkspace(): FenxiWorkspace {
  const ACCENT = '#8b5cf6'

  const STEPS = [
    { title: '工作目录', desc: '素材存放位置' },
    { title: '数据库', desc: '.env + 驱动 + 连接' },
    { title: '导入清单', desc: '建目录写 req.json' },
    { title: '编辑 req', desc: '逐个调整请求体' },
    { title: '汇总输出', desc: '查库替换导出' }
  ] as const

  // ——— 通用状态 ———
  const loading = ref(true)
  const state = ref<FenxiState | null>(null)
  const step = ref(0)
  const busy = ref(false)
  const notice = ref<{ type: 'success' | 'error' | 'info'; text: string } | null>(null)
  let noticeTimer: ReturnType<typeof setTimeout> | null = null

  function notify(text: string, type: 'success' | 'error' | 'info' = 'info'): void {
    notice.value = { text, type }
    if (noticeTimer) clearTimeout(noticeTimer)
    noticeTimer = setTimeout(() => {
      notice.value = null
    }, 4000)
  }

  async function loadState(): Promise<void> {
    const res = await ipcClient.fenxiTools.getState()
    if (!res.ok) {
      notify(res.error, 'error')
      return
    }
    state.value = res.state
    if (env.value === null) {
      // 首次加载把 .env 拉出来
      const envRes = await ipcClient.fenxiTools.getEnv()
      if (envRes.ok) {
        env.value = envRes.env
        envForm.value = { ...envRes.env.values }
      }
    }
  }

  async function goStep(index: number): Promise<void> {
    step.value = index
    await ipcClient.fenxiTools.setStep(index)
  }

  const workDir = computed(() => state.value?.config.workDir ?? '')
  const driver = computed(
    () =>
      state.value?.driver ?? {
        ready: false,
        source: 'none' as const,
        dir: '',
        version: '',
        path: '',
        message: ''
      }
  )

  const stepDone = computed<boolean[]>(() => [
    !!state.value?.workDirExists,
    driver.value.ready && !!env.value?.exists && connResult.value?.ok === true,
    (state.value?.materialCount ?? 0) > 0,
    materials.value.some((m) => m.valid),
    (state.value?.resultCount ?? 0) > 0
  ])

  // ——— 步骤 1：工作目录 ———
  const workDirInput = ref('')

  async function pickWorkDir(): Promise<void> {
    const picked = await ipcClient.fenxiTools.pickDir({
      title: '选择工具工作目录',
      defaultPath: workDir.value || undefined
    })
    if (picked) workDirInput.value = picked
  }

  async function applyWorkDir(): Promise<void> {
    const target = workDirInput.value.trim()
    if (!target) {
      notify('请先选择目录', 'error')
      return
    }
    busy.value = true
    try {
      const res = await ipcClient.fenxiTools.setWorkDir(target)
      if (!res.ok) {
        notify(res.error, 'error')
        return
      }
      state.value = res.state
      notify('工作目录已更新')
    } finally {
      busy.value = false
    }
  }

  async function openDir(subPath?: string): Promise<void> {
    const res = await ipcClient.fenxiTools.openDir(subPath)
    if (!res.ok) notify(res.error, 'error')
  }

  // ——— 步骤 2：.env / 驱动 / 连接 ———
  const env = ref<FenxiEnvInfo | null>(null)
  const envForm = ref<FenxiDbConfig>({
    host: '127.0.0.1',
    port: '3306',
    user: 'root',
    password: '',
    database: 'xxdl_finance'
  })
  const showPassword = ref(false)

  async function saveEnv(): Promise<void> {
    busy.value = true
    try {
      const res = await ipcClient.fenxiTools.saveEnv({ ...envForm.value })
      if (!res.ok) {
        notify(res.error, 'error')
        return
      }
      env.value = res.env
      state.value = res.state
      notify('.env 已保存')
    } finally {
      busy.value = false
    }
  }

  const connResult = ref<FenxiConnectionResult | null>(null)
  const testing = ref(false)

  async function testConnection(): Promise<void> {
    testing.value = true
    try {
      const res = await ipcClient.fenxiTools.testConnection()
      if (!res.ok) {
        notify(res.error, 'error')
        return
      }
      connResult.value = res.result
      notify(res.result.ok ? '数据库连接成功' : '连接失败，请看下方详情', res.result.ok ? 'success' : 'error')
    } finally {
      testing.value = false
    }
  }

  // 驱动
  const driverForm = ref({ registry: '', version: 'latest', dir: '' })
  const downloading = ref(false)
  const progress = ref<FenxiDriverProgress | null>(null)

  async function downloadDriver(): Promise<void> {
    downloading.value = true
    progress.value = null
    try {
      const res = await ipcClient.fenxiTools.driverDownload({
        registry: driverForm.value.registry.trim() || undefined,
        version: driverForm.value.version.trim() || undefined,
        dir: driverForm.value.dir.trim() || undefined
      })
      if (!res.ok) {
        notify(res.error, 'error')
        return
      }
      if (state.value) state.value.driver = res.driver
      notify(`驱动已就绪（${res.packages} 个包）`, 'success')
      await loadState()
    } finally {
      downloading.value = false
    }
  }

  async function pickDriverDir(): Promise<void> {
    const picked = await ipcClient.fenxiTools.pickDir({
      title: '选择包含 mysql2 的目录',
      defaultPath: driver.value.dir || workDir.value || undefined
    })
    if (picked) driverForm.value.dir = picked
  }

  async function setDriverDir(): Promise<void> {
    const dir = driverForm.value.dir.trim()
    if (!dir) {
      notify('请先选择驱动目录', 'error')
      return
    }
    const res = await ipcClient.fenxiTools.driverSetDir(dir)
    if (!res.ok) {
      notify(res.error, 'error')
      return
    }
    state.value = res.state
    notify('驱动目录已指定', 'success')
  }

  // ——— 步骤 3：导入清单 ———
  const listFilePath = ref('')
  const listText = ref('')
  const parseResult = ref<FenxiParseResult | null>(null)
  const forceOverwrite = ref(false)
  const createResult = ref<FenxiCreateResult | null>(null)
  const selectedIds = ref<Set<string>>(new Set())

  async function pickListFile(): Promise<void> {
    const picked = await ipcClient.fenxiTools.pickListFile(workDir.value || undefined)
    if (!picked) return
    listFilePath.value = picked
    await parseList({ filePath: picked })
  }

  async function parseFromText(): Promise<void> {
    if (!listText.value.trim()) {
      notify('请先粘贴清单内容', 'error')
      return
    }
    await parseList({ text: listText.value })
  }

  async function parseList(params: { filePath?: string; text?: string }): Promise<void> {
    const res = await ipcClient.fenxiTools.parseList(params)
    if (!res.ok) {
      notify(res.error, 'error')
      parseResult.value = null
      return
    }
    parseResult.value = res.result
    selectedIds.value = new Set(
      res.result.entries.filter((e) => e.status === 'new' || e.status === 'exists').map((e) => `${e.id}|${e.name}`)
    )
    createResult.value = null
    notify(`解析成功：${res.result.entries.length} 条（来源 ${res.result.source}）`, 'success')
  }

  function toggleEntry(entry: FenxiListEntry): void {
    const key = `${entry.id}|${entry.name}`
    const next = new Set(selectedIds.value)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    selectedIds.value = next
  }

  function toggleAll(): void {
    if (!parseResult.value) return
    const actionable = parseResult.value.entries.filter((e) => e.status === 'new' || e.status === 'exists')
    if (selectedIds.value.size === actionable.length) selectedIds.value = new Set()
    else selectedIds.value = new Set(actionable.map((e) => `${e.id}|${e.name}`))
  }

  async function createMaterials(): Promise<void> {
    if (!parseResult.value) return
    const entries = parseResult.value.entries.filter((e) => selectedIds.value.has(`${e.id}|${e.name}`))
    if (entries.length === 0) {
      notify('至少勾选一条', 'error')
      return
    }
    busy.value = true
    try {
      const res = await ipcClient.fenxiTools.createMaterials(entries, forceOverwrite.value)
      if (!res.ok) {
        notify(res.error, 'error')
        return
      }
      createResult.value = res.result
      await loadState()
      // 建完目录后步骤 4 默认只看这批
      onlyLastImport.value = true
      await loadMaterials()
      notify(`新建 ${res.result.created} / 跳过 ${res.result.skipped} / 失败 ${res.result.failed.length}`, 'success')
    } finally {
      busy.value = false
    }
  }

  // ——— 清理目录（工作目录步骤） ———
  const cleanTargets = ref<FenxiCleanTarget[]>([])
  const cleanSelected = ref<Set<string>>(new Set())
  const cleanBusy = ref(false)
  const cleanLast = ref<FenxiCleanResult | null>(null)
  const cleanQuery = ref('')

  const materialTargets = computed(() => cleanTargets.value.filter((t) => t.kind === 'material'))
  const resultTarget = computed(() => cleanTargets.value.find((t) => t.kind === 'result') ?? null)
  const filteredCleanTargets = computed(() => {
    const q = cleanQuery.value.trim().toLowerCase()
    const mats = q ? materialTargets.value.filter((t) => t.name.toLowerCase().includes(q)) : materialTargets.value
    return resultTarget.value ? [resultTarget.value, ...mats] : mats
  })

  async function loadCleanTargets(): Promise<void> {
    const res = await ipcClient.fenxiTools.listCleanTargets()
    if (!res.ok) {
      notify(res.error, 'error')
      return
    }
    cleanTargets.value = res.targets
    cleanSelected.value = new Set()
    cleanLast.value = null
  }

  function toggleClean(name: string): void {
    const next = new Set(cleanSelected.value)
    if (next.has(name)) next.delete(name)
    else next.add(name)
    cleanSelected.value = next
  }

  function selectAllClean(): void {
    if (cleanSelected.value.size === materialTargets.value.length) cleanSelected.value = new Set()
    else cleanSelected.value = new Set(materialTargets.value.map((t) => t.name))
  }

  async function runClean(): Promise<void> {
    const dirs = materialTargets.value.filter((t) => cleanSelected.value.has(t.name)).map((t) => t.name)
    const withResult = cleanSelected.value.has('result')
    if (dirs.length === 0 && !withResult) {
      notify('请先勾选要清理的目录', 'error')
      return
    }
    const names = [...(withResult ? ['result/'] : []), ...dirs]
    const bytes = cleanTargets.value
      .filter((t) => (withResult && t.kind === 'result') || cleanSelected.value.has(t.name))
      .reduce((sum, t) => sum + t.bytes, 0)
    if (
      !confirm(
        `将永久删除工作目录下的 ${names.length} 项（约 ${formatSize(bytes)}）：\n\n${names.join('\n')}\n\n此操作不可恢复，确定继续？`
      )
    ) {
      return
    }
    cleanBusy.value = true
    try {
      const res = await ipcClient.fenxiTools.cleanDirs({ result: withResult, dirs })
      if (!res.ok) {
        notify(res.error, 'error')
        return
      }
      cleanLast.value = res.result
      cleanSelected.value = new Set()
      cleanTargets.value = []
      await loadCleanTargets()
      await loadMaterials()
      await loadState()
      notify(`已删除 ${res.result.removed.length} 项（约 ${formatSize(res.result.freedBytes)}）`, 'success')
    } finally {
      cleanBusy.value = false
    }
  }

  // ——— 步骤 4：req.json 编辑 ———
  const materials = ref<FenxiMaterial[]>([])
  const materialQuery = ref('')
  const currentDir = ref('')
  const editorText = ref('')
  const editorMessage = ref('')
  const editorDirty = ref(false)
  const editorValid = ref(true)
  /** 只看第三步最近一次导入的那批目录（默认开，可切回全部） */
  const onlyLastImport = ref(true)
  const lastDirs = computed(() => state.value?.config.lastDirs ?? [])
  /** 传给主进程的过滤参数；undefined 表示不过滤、拿全部 */
  const materialFilter = computed<string[] | undefined>(() =>
    onlyLastImport.value && lastDirs.value.length > 0 ? lastDirs.value : undefined
  )

  const filteredMaterials = computed(() => {
    const q = materialQuery.value.trim().toLowerCase()
    if (!q) return materials.value
    return materials.value.filter(
      (m) => m.dirName.toLowerCase().includes(q) || m.title.toLowerCase().includes(q)
    )
  })

  async function loadMaterials(): Promise<void> {
    const res = await ipcClient.fenxiTools.listMaterials(materialFilter.value)
    if (!res.ok) {
      notify(res.error, 'error')
      return
    }
    materials.value = res.materials
    if (state.value) state.value.config.lastDirs = res.lastDirs
  }

  function toggleScope(): void {
    onlyLastImport.value = !onlyLastImport.value
    // 范围变了，之前的扫描结果与选择都作废
    summaryRows.value = []
    summaryResult.value = null
    void loadMaterials()
  }

  /** 汇总范围说明：跟随步骤 4 的清单（删过的不再参与） */
  const summaryScope = computed(() => {
    const total = state.value?.materialCount ?? 0
    return materialFilter.value
      ? `本次清单 ${materialFilter.value.length} 个（工作目录下共 ${total} 个）`
      : `工作目录下全部 ${total} 个`
  })

  /** 只从列表移除：改「本次导入」清单，磁盘上的目录和 req.json 都不动 */
  async function removeFromList(dirName: string): Promise<void> {
    const res = await ipcClient.fenxiTools.removeFromList([dirName], materialFilter.value)
    if (!res.ok) {
      notify(res.error, 'error')
      return
    }
    materials.value = res.materials
    if (state.value) state.value.config.lastDirs = res.lastDirs
    notify(`已从列表移除「${dirName}」（磁盘文件未动）`)
  }

  async function openMaterial(dirName: string): Promise<void> {
    if (editorDirty.value && !confirm(`「${currentDir.value}」有未保存的修改，确定切换？`)) return
    const res = await ipcClient.fenxiTools.readReq(dirName)
    if (!res.ok) {
      notify(res.error, 'error')
      return
    }
    currentDir.value = dirName
    editorText.value = res.req.text
    editorMessage.value = res.req.message
    editorValid.value = res.req.valid
    editorDirty.value = false
  }

  function formatEditor(): void {
    try {
      editorText.value = formatJsonText(editorText.value)
      editorValid.value = true
      editorMessage.value = ''
      editorDirty.value = true
    } catch (e) {
      editorValid.value = false
      editorMessage.value = `JSON 解析失败：${(e as Error).message}`
      notify('JSON 不合法，无法格式化', 'error')
    }
  }

  async function saveReq(): Promise<void> {
    if (!currentDir.value) return
    busy.value = true
    try {
      const res = await ipcClient.fenxiTools.saveReq(currentDir.value, editorText.value, materialFilter.value)
      if (!res.ok) {
        notify(res.error, 'error')
        return
      }
      materials.value = res.materials
      editorDirty.value = false
      editorValid.value = true
      editorMessage.value = ''
      notify('已保存', 'success')
    } finally {
      busy.value = false
    }
  }

  // ——— 步骤 5：汇总 ———
  const summaryRows = ref<FenxiSummaryRow[]>([])
  const summaryResult = ref<FenxiSummaryResult | null>(null)
  const summarizing = ref(false)
  /** 正在重查的行（目录名），用于按钮 loading 态 */
  const requeryingDir = ref('')
  const mapFileNameInput = ref('fenxi_tools.json')
  /** 新扫描出来的行用哪种匹配方式（已有行各自保留） */
  const defaultMatchMode = ref<FenxiSummaryMatchMode>('exact')

  /** 把界面上的可编辑字段收成覆盖项，键是素材目录名 */
  function buildOverrides(only?: string[]): FenxiSummaryOverrides {
    const out: FenxiSummaryOverrides = {}
    for (const row of summaryRows.value) {
      if (only && !only.includes(row.dirName)) continue
      const item: FenxiSummaryOverride = { matchMode: row.matchMode }
      if (row.queryEdited) item.queryParam = row.queryParam ?? ''
      if (row.nameEdited) item.resultName = row.resultName
      if (row.outputName.trim() !== '') item.outputName = row.outputName
      if (row.pickedId) item.pickedId = row.pickedId
      out[row.dirName] = item
    }
    return out
  }

  function setQueryParam(row: FenxiSummaryRow, event: Event): void {
    const value = (event.target as HTMLInputElement).value
    row.queryParam = value
    row.queryEdited = value.trim() !== ''
  }

  /** 精准 / 模糊 互切 */
  function toggleMatchMode(row: FenxiSummaryRow): void {
    row.matchMode = row.matchMode === 'fuzzy' ? 'exact' : 'fuzzy'
  }

  /** 全部行统一切换匹配方式 */
  function setAllMatchMode(mode: FenxiSummaryMatchMode): void {
    for (const row of summaryRows.value) row.matchMode = mode
  }

  /** 顶部「全部精准 / 全部模糊」：同时作为下次扫描的默认值 */
  function chooseMatchMode(mode: FenxiSummaryMatchMode): void {
    defaultMatchMode.value = mode
    setAllMatchMode(mode)
  }

  function setOutputName(row: FenxiSummaryRow, event: Event): void {
    row.outputName = (event.target as HTMLInputElement).value
  }

  /** 查询参数改回跟目录名一致：清掉覆盖，下次查询按目录名推断 */
  function resetQueryParam(row: FenxiSummaryRow): void {
    row.queryParam = row.dirQueryParam
    row.queryEdited = false
  }

  /** 清空查询参数时还原成目录名推断值，避免界面显示空但实际仍按目录名查 */
  function onQueryBlur(row: FenxiSummaryRow): void {
    if ((row.queryParam ?? '').trim() === '') {
      row.queryParam = row.dirQueryParam
      row.queryEdited = false
    }
  }

  /** 点选候选：再点一次取消选择 */
  function pickCandidate(row: FenxiSummaryRow, id: string): void {
    row.pickedId = row.pickedId === id ? '' : id
  }

  async function requeryRow(row: FenxiSummaryRow): Promise<void> {
    requeryingDir.value = row.dirName
    try {
      const res = await ipcClient.fenxiTools.summaryPreview({
        dirs: materialFilter.value,
        overrides: buildOverrides([row.dirName]),
        only: [row.dirName]
      })
      if (!res.ok) {
        notify(res.error, 'error')
        return
      }
      const updated = res.rows[0]
      if (!updated) {
        notify('该目录已不在当前范围内，请整体重新扫描', 'error')
        return
      }
      const at = summaryRows.value.findIndex((item) => item.dirName === row.dirName)
      if (at >= 0) summaryRows.value.splice(at, 1, updated)
      notify(
        updated.status === 'ok'
          ? `重新查询完成：${updated.resultName}`
          : `重新查询完成：${SUMMARY_STATUS_TEXT[updated.status]}`,
        updated.status === 'ok' ? 'success' : 'info'
      )
    } finally {
      requeryingDir.value = ''
    }
  }

  async function saveOutputConfig(): Promise<void> {
    busy.value = true
    try {
      const res = await ipcClient.fenxiTools.saveOutputConfig(mapFileNameInput.value)
      if (!res.ok) {
        notify(res.error, 'error')
        return
      }
      state.value = res.state
      mapFileNameInput.value = res.mapFileName
      notify(`汇总文件名已保存：result/${res.mapFileName}`, 'success')
    } finally {
      busy.value = false
    }
  }

  async function cleanResultOnly(): Promise<void> {
    if (!confirm('将永久删除 result/ 目录（汇总输出与对照表），确定继续？')) return
    busy.value = true
    try {
      const res = await ipcClient.fenxiTools.cleanDirs({ result: true, dirs: [] })
      if (!res.ok) {
        notify(res.error, 'error')
        return
      }
      summaryResult.value = null
      await loadState()
      notify('result 目录已删除', 'success')
    } finally {
      busy.value = false
    }
  }

  async function previewSummary(): Promise<void> {
    summarizing.value = true
    try {
      // 整体重扫：保留已填的查询参数 / 结果名 / 输出名，但丢弃旧的选中状态
      const overrides = buildOverrides()
      for (const item of Object.values(overrides)) item.pickedId = undefined
      const res = await ipcClient.fenxiTools.summaryPreview({
        dirs: materialFilter.value,
        overrides
      })
      if (!res.ok) {
        notify(res.error, 'error')
        return
      }
      const known = new Set(summaryRows.value.map((r) => r.dirName))
      summaryRows.value = res.rows.map((row) =>
        known.has(row.dirName) ? row : { ...row, matchMode: defaultMatchMode.value }
      )
      summaryResult.value = null
      const multiple = res.rows.filter((r) => r.status === 'multiple').length
      notify(
        multiple > 0 ? `扫描完成，${multiple} 个目录命中多条，请点选后执行` : '扫描完成，可以直接执行汇总',
        multiple > 0 ? 'info' : 'success'
      )
    } finally {
      summarizing.value = false
    }
  }

  async function runSummary(): Promise<void> {
    summarizing.value = true
    try {
      const res = await ipcClient.fenxiTools.summaryRun({
        dirs: materialFilter.value,
        overrides: buildOverrides()
      })
      if (!res.ok) {
        notify(res.error, 'error')
        return
      }
      summaryResult.value = res.result
      summaryRows.value = res.result.rows
      await loadState()
      notify(`汇总完成，成功输出 ${res.result.stats.ok} 个`, 'success')
    } finally {
      summarizing.value = false
    }
  }

  const STATUS_TEXT: Record<FenxiListEntry['status'], string> = {
    new: '待新建',
    exists: '已存在',
    invalid: '不合法',
    duplicate: '重复',
    reserved: '保留名'
  }

  const SUMMARY_STATUS_TEXT: Record<FenxiSummaryRow['status'], string> = {
    ok: '已输出',
    not_found: '未找到',
    multiple: '待选择',
    skipped: '已跳过',
    bad_dir_name: '目录名异常',
    error: '出错'
  }

  // 切回工作目录步骤时刷新可清理列表（汇总输出、清理后都会变）
  watch(step, (value) => {
    if (value === 0) void loadCleanTargets()
  })

  // ——— 初始化 ———
  // 驱动下载进度：统一走 useProgressListener（内部在卸载时自动退订）
  useProgressListener(FENXI_IPC.DRIVER_PROGRESS, (payload) => {
    progress.value = payload as unknown as FenxiDriverProgress
  })

  onMounted(async () => {
    loading.value = true
    await loadState()
    const config = state.value?.config
    workDirInput.value = config?.workDir ?? ''
    driverForm.value = {
      registry: config?.registry ?? '',
      version: config?.mysqlVersion ?? 'latest',
      dir: config?.driverDir ?? ''
    }
    mapFileNameInput.value = config?.mapFileName ?? 'fenxi_tools.json'
    step.value = config?.lastStep ?? 0
    await loadMaterials()
    await loadCleanTargets()
    loading.value = false
  })

  onBeforeUnmount(() => {
    if (noticeTimer) clearTimeout(noticeTimer)
  })

  const ctx: FenxiWorkspace = {
    ACCENT,
    STEPS,
    STATUS_TEXT,
    SUMMARY_STATUS_TEXT,

    loading,
    state,
    step,
    busy,
    notice,
    notify,
    loadState,
    goStep,
    workDir,
    driver,
    stepDone,

    workDirInput,
    pickWorkDir,
    applyWorkDir,
    openDir,

    env,
    envForm,
    showPassword,
    saveEnv,
    connResult,
    testing,
    testConnection,
    driverForm,
    downloading,
    progress,
    downloadDriver,
    pickDriverDir,
    setDriverDir,

    listFilePath,
    listText,
    parseResult,
    forceOverwrite,
    createResult,
    selectedIds,
    pickListFile,
    parseFromText,
    parseList,
    toggleEntry,
    toggleAll,
    createMaterials,

    cleanTargets,
    cleanSelected,
    cleanBusy,
    cleanLast,
    cleanQuery,
    materialTargets,
    resultTarget,
    filteredCleanTargets,
    loadCleanTargets,
    toggleClean,
    selectAllClean,
    runClean,

    materials,
    materialQuery,
    currentDir,
    editorText,
    editorMessage,
    editorDirty,
    editorValid,
    onlyLastImport,
    lastDirs,
    materialFilter,
    filteredMaterials,
    summaryScope,
    loadMaterials,
    toggleScope,
    removeFromList,
    openMaterial,
    formatEditor,
    saveReq,

    summaryRows,
    summaryResult,
    summarizing,
    requeryingDir,
    mapFileNameInput,
    defaultMatchMode,
    buildOverrides,
    setQueryParam,
    toggleMatchMode,
    setAllMatchMode,
    chooseMatchMode,
    setOutputName,
    resetQueryParam,
    onQueryBlur,
    pickCandidate,
    rowResultName,
    statusColor,
    requeryRow,
    saveOutputConfig,
    cleanResultOnly,
    previewSummary,
    runSummary,

    formatTime,
    formatSize
  }

  return ctx
}
