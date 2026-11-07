<script setup lang="ts">
/**
 * 分析云工具（fenxi-tools）
 *
 * 五步向导：工作目录 -> 数据库 -> 导入清单 -> 编辑 req.json -> 汇总输出。
 * 步骤只做导航与状态提示，任何一步都能直接点进去（用户明确要求不强制顺序）。
 */

import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type {
  FenxiCleanResult,
  FenxiCleanTarget,
  FenxiConnectionResult,
  FenxiCreateResult,
  FenxiDbConfig,
  FenxiDriverProgress,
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

let stopProgress: (() => void) | null = null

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
    editorText.value = JSON.stringify(JSON.parse(editorText.value), null, 2)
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

/** 行内展示用的结果名：命中多条时跟随已点选的候选 */
function rowResultName(row: FenxiSummaryRow): string {
  if (row.nameEdited) return row.resultName
  const picked = row.candidates.find((c) => String(c.id) === row.pickedId)
  if (picked) return String(picked.task_id ?? '').trim() || NOT_FOUND_TEXT
  return row.resultName
}

const NOT_FOUND_TEXT = '未找到'

/** 状态徽章配色 */
function statusColor(status: FenxiSummaryRow['status']): { bg: string; fg: string } {
  if (status === 'ok') return { bg: '#10b98118', fg: '#10b981' }
  if (status === 'multiple') return { bg: '#f59e0b18', fg: '#f59e0b' }
  if (status === 'skipped') return { bg: '#94a3b818', fg: '#94a3b8' }
  return { bg: '#ef444418', fg: '#ef4444' }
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

// 切回工作目录步骤时刷新可清理列表（汇总输出、清理后都会变）
watch(step, (value) => {
  if (value === 0) void loadCleanTargets()
})

// ——— 初始化 ———
onMounted(async () => {
  stopProgress = ipcClient.on(FENXI_IPC.DRIVER_PROGRESS, (...args: unknown[]) => {
    progress.value = args[0] as FenxiDriverProgress
  })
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
  stopProgress?.()
  if (noticeTimer) clearTimeout(noticeTimer)
})

function formatTime(ms: number): string {
  if (!ms) return '—'
  const d = new Date(ms)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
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
</script>

<template>
  <div class="flex h-full flex-col">
    <!-- 顶部提示条 -->
    <div
      v-if="notice"
      class="mb-3 flex items-center gap-2 rounded-xl border px-4 py-2.5 text-[13px]"
      :style="{
        borderColor: notice.type === 'error' ? '#ef4444' : notice.type === 'success' ? '#10b981' : ACCENT,
        backgroundColor: notice.type === 'error' ? '#ef444412' : notice.type === 'success' ? '#10b98112' : '#8b5cf612',
        color: notice.type === 'error' ? '#ef4444' : notice.type === 'success' ? '#10b981' : ACCENT
      }"
    >
      <UIcon
        :name="notice.type === 'error' ? 'i-heroicons-exclamation-circle' : 'i-heroicons-check-circle'"
        size="16"
      />
      <span>{{ notice.text }}</span>
    </div>

    <!-- 步骤条 -->
    <div class="mb-4 grid grid-cols-5 gap-2">
      <button
        v-for="(s, i) in STEPS"
        :key="s.title"
        class="fx-step"
        :class="{ 'is-active': step === i }"
        @click="goStep(i)"
      >
        <div class="flex items-center gap-2">
          <span class="fx-step-index" :class="{ 'is-done': stepDone[i], 'is-active': step === i }">
            <UIcon v-if="stepDone[i]" name="i-heroicons-check" size="12" />
            <template v-else>{{ i + 1 }}</template>
          </span>
          <span class="truncate text-[13px] font-medium">{{ s.title }}</span>
        </div>
        <div class="mt-1 truncate text-[11px]" :style="{ color: 'var(--text-muted)' }">{{ s.desc }}</div>
      </button>
    </div>

    <div v-if="loading" class="flex flex-1 items-center justify-center">
      <span class="text-[13px]" :style="{ color: 'var(--text-muted)' }">加载中…</span>
    </div>

    <div v-else class="min-h-0 flex-1 overflow-y-auto">
      <!-- ───────── 步骤 1 ───────── -->
      <section v-if="step === 0" class="space-y-4">
        <div class="fx-card">
          <h3 class="fx-title">工作目录</h3>
          <p class="fx-desc">
            素材目录、req.json、.env 以及汇总输出的 result/ 都放在这个目录下，默认在数据根目录下的
            <code class="fx-code">fenxi_tools</code>。
          </p>

          <div class="mt-4 flex items-end gap-2">
            <div class="min-w-0 flex-1">
              <label class="fx-label">目录路径</label>
              <input v-model="workDirInput" class="fx-input" placeholder="选择或输入工作目录" />
            </div>
            <button class="fx-btn" @click="pickWorkDir">选择目录</button>
            <button class="fx-btn fx-btn-primary" :disabled="busy" @click="applyWorkDir">保存</button>
          </div>

          <div class="mt-4 grid grid-cols-3 gap-3">
            <div class="fx-stat">
              <div class="fx-stat-label">素材目录</div>
              <div class="fx-stat-value">{{ state?.materialCount ?? 0 }}</div>
            </div>
            <div class="fx-stat">
              <div class="fx-stat-label">result 输出</div>
              <div class="fx-stat-value">{{ state?.resultCount ?? 0 }}</div>
            </div>
            <div class="fx-stat">
              <div class="fx-stat-label">.env</div>
              <div class="fx-stat-value">{{ env?.exists ? '已存在' : '未创建' }}</div>
            </div>
          </div>

          <div class="mt-4 flex items-center gap-2">
            <button class="fx-btn" @click="openDir()">打开工作目录</button>
            <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
              默认位置：{{ state?.defaultWorkDir }}
            </span>
          </div>
        </div>

        <!-- 清理目录 -->
        <div class="fx-card">
          <h3 class="fx-title">清理目录</h3>
          <p class="fx-desc">
            删除汇总输出目录 <code class="fx-code">result/</code> 与第三步创建的素材目录（整个目录一起删）。
            删除前会二次确认并列出清单；隐藏目录、<code class="fx-code">_driver</code>、
            <code class="fx-code">node_modules</code> 等保留目录不会出现在列表里。
          </p>

          <div class="mt-3 flex flex-wrap items-center gap-2">
            <button class="fx-btn" @click="loadCleanTargets">刷新列表</button>
            <button class="fx-btn" :disabled="materialTargets.length === 0" @click="selectAllClean">
              全选 / 取消素材目录
            </button>
            <button class="fx-btn fx-btn-danger" :disabled="cleanBusy" @click="runClean">
              {{ cleanBusy ? '清理中…' : '删除选中项' }}
            </button>
            <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
              已选 {{ cleanSelected.size }} 项
            </span>
          </div>

          <input v-model="cleanQuery" class="fx-input mt-3" placeholder="搜索素材目录名" />

          <div v-if="cleanTargets.length === 0" class="fx-empty">没有可清理的目录</div>
          <div v-else class="fx-table-wrap mt-3">
            <table class="fx-table">
              <thead>
                <tr>
                  <th style="width: 40px"></th>
                  <th>目录</th>
                  <th style="width: 100px">类型</th>
                  <th style="width: 90px">文件数</th>
                  <th style="width: 100px">大小</th>
                  <th style="width: 130px">修改时间</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="t in filteredCleanTargets" :key="t.name">
                  <td>
                    <input
                      type="checkbox"
                      class="fx-check"
                      :checked="cleanSelected.has(t.name)"
                      @change="toggleClean(t.name)"
                    />
                  </td>
                  <td :style="{ color: 'var(--text-primary)' }">{{ t.name }}</td>
                  <td>
                    <span
                      class="fx-badge"
                      :style="{
                        backgroundColor: t.kind === 'result' ? '#8b5cf618' : '#6366f118',
                        color: t.kind === 'result' ? ACCENT : '#6366f1'
                      }"
                    >
                      {{ t.kind === 'result' ? '汇总输出' : '素材目录' }}
                    </span>
                  </td>
                  <td>{{ t.fileCount }}</td>
                  <td>{{ formatSize(t.bytes) }}</td>
                  <td :style="{ color: 'var(--text-muted)' }">{{ formatTime(t.updatedAt) }}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div
            v-if="cleanLast"
            class="mt-3 text-[12px]"
            :style="{ color: cleanLast.failed.length ? '#ef4444' : 'var(--text-secondary)' }"
          >
            已删除 {{ cleanLast.removed.length }} 项（约 {{ formatSize(cleanLast.freedBytes) }}）
            <span v-if="cleanLast.failed.length">
              ；失败 {{ cleanLast.failed.length }} 项：{{ cleanLast.failed.map((f) => f.name).join('、') }}
            </span>
          </div>
        </div>
      </section>

      <!-- ───────── 步骤 2 ───────── -->
      <section v-else-if="step === 1" class="space-y-4">
        <div class="fx-card">
          <h3 class="fx-title">mysql2 驱动</h3>
          <p class="fx-desc">
            驱动没有打进安装包，首次使用需要获取一次：可以联网自动下载（支持换成内网镜像），也可以指向一个已经放好
            mysql2 的目录。
          </p>

          <div class="mt-3 flex items-center gap-2 text-[13px]">
            <span
              class="fx-badge"
              :style="{
                backgroundColor: driver.ready ? '#10b98118' : '#f59e0b18',
                color: driver.ready ? '#10b981' : '#f59e0b'
              }"
            >
              {{ driver.ready ? '已就绪' : '未就绪' }}
            </span>
            <span :style="{ color: 'var(--text-secondary)' }">
              {{ driver.ready ? `mysql2 ${driver.version}` : driver.message }}
            </span>
          </div>
          <div v-if="driver.path" class="mt-1 break-all text-[11px]" :style="{ color: 'var(--text-muted)' }">
            {{ driver.path }}
          </div>

          <div class="mt-4 grid grid-cols-3 gap-2">
            <div>
              <label class="fx-label">registry</label>
              <input v-model="driverForm.registry" class="fx-input" placeholder="默认国内镜像" />
            </div>
            <div>
              <label class="fx-label">版本</label>
              <input v-model="driverForm.version" class="fx-input" placeholder="latest" />
            </div>
            <div>
              <label class="fx-label">存放目录</label>
              <div class="flex gap-1">
                <input v-model="driverForm.dir" class="fx-input" placeholder="默认工作目录下" />
                <button class="fx-btn" title="选择目录" @click="pickDriverDir">
                  <UIcon name="i-heroicons-folder-open" size="15" />
                </button>
              </div>
            </div>
          </div>

          <div class="mt-3 flex flex-wrap items-center gap-2">
            <button class="fx-btn fx-btn-primary" :disabled="downloading" @click="downloadDriver">
              {{ downloading ? '下载中…' : '下载驱动' }}
            </button>
            <button class="fx-btn" :disabled="downloading" @click="setDriverDir">指定为驱动目录</button>
          </div>

          <div v-if="progress" class="mt-3">
            <div class="flex items-center justify-between text-[12px]">
              <span :style="{ color: 'var(--text-secondary)' }">{{ progress.message }}</span>
              <span :style="{ color: 'var(--text-muted)' }">{{ progress.done }}/{{ progress.total }}</span>
            </div>
            <div class="fx-progress">
              <div
                class="fx-progress-bar"
                :class="{ 'is-error': progress.phase === 'error' }"
                :style="{ width: `${progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%` }"
              ></div>
            </div>
          </div>
        </div>

        <div class="fx-card">
          <h3 class="fx-title">数据库连接（.env）</h3>
          <p class="fx-desc">
            保存在 <code class="fx-code">{{ env?.path }}</code
            >，只覆盖 DB_* 五项，其它内容原样保留。
          </p>

          <div class="mt-3 grid grid-cols-2 gap-2">
            <div>
              <label class="fx-label">DB_HOST</label>
              <input v-model="envForm.host" class="fx-input" placeholder="127.0.0.1" />
            </div>
            <div>
              <label class="fx-label">DB_PORT</label>
              <input v-model="envForm.port" class="fx-input" placeholder="3306" />
            </div>
            <div>
              <label class="fx-label">DB_USER</label>
              <input v-model="envForm.user" class="fx-input" placeholder="root" />
            </div>
            <div>
              <label class="fx-label">DB_NAME</label>
              <input v-model="envForm.database" class="fx-input" placeholder="xxdl_finance" />
            </div>
            <div class="col-span-2">
              <label class="fx-label">DB_PASSWORD</label>
              <div class="flex gap-1">
                <input
                  v-model="envForm.password"
                  :type="showPassword ? 'text' : 'password'"
                  class="fx-input"
                  placeholder="数据库密码"
                />
                <button class="fx-btn" :title="showPassword ? '隐藏' : '显示'" @click="showPassword = !showPassword">
                  <UIcon :name="showPassword ? 'i-heroicons-eye-slash' : 'i-heroicons-eye'" size="15" />
                </button>
              </div>
            </div>
          </div>

          <div class="mt-3 flex flex-wrap items-center gap-2">
            <button class="fx-btn fx-btn-primary" :disabled="busy" @click="saveEnv">保存 .env</button>
            <button class="fx-btn" :disabled="testing || !driver.ready" @click="testConnection">
              {{ testing ? '测试中…' : '测试连接' }}
            </button>
            <span v-if="!driver.ready" class="text-[11px]" :style="{ color: '#f59e0b' }">
              驱动未就绪时无法测试连接
            </span>
          </div>

          <div
            v-if="connResult"
            class="mt-3 rounded-lg border p-3 text-[12px]"
            :style="{
              borderColor: connResult.ok ? '#10b981' : '#ef4444',
              backgroundColor: connResult.ok ? '#10b98110' : '#ef444410'
            }"
          >
            <div :style="{ color: 'var(--text-primary)' }">目标：{{ connResult.target }}</div>
            <div v-if="connResult.serverVersion" :style="{ color: 'var(--text-secondary)' }">
              版本：{{ connResult.serverVersion }}
            </div>
            <div :style="{ color: 'var(--text-secondary)' }">
              业务表：{{ connResult.tableOk ? '可访问' : '不可访问' }}
            </div>
            <div :style="{ color: connResult.ok ? '#10b981' : '#ef4444' }">{{ connResult.message }}</div>
          </div>
        </div>
      </section>

      <!-- ───────── 步骤 3 ───────── -->
      <section v-else-if="step === 2" class="fx-card">
        <h3 class="fx-title">导入清单</h3>
        <p class="fx-desc">
          清单格式：<code class="fx-code">[{"&lt;指标id&gt;":"&lt;中文名&gt;"}, ...]</code
          >。解析后按中文名在工作目录下建素材目录，并写一份 req.json。
        </p>

        <div class="mt-3 flex flex-wrap items-center gap-2">
          <button class="fx-btn" @click="pickListFile">选择清单文件</button>
          <button class="fx-btn" @click="parseFromText">解析粘贴内容</button>
          <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
            {{ listFilePath || '未选择文件' }}
          </span>
        </div>

        <textarea
          v-model="listText"
          class="fx-textarea mt-3"
          style="height: 120px"
          placeholder='也可以直接粘贴，例如：[{"95721095973957632":"往年销售量情况统计"}]'
        ></textarea>

        <div v-if="parseResult" class="mt-4">
          <div class="mb-2 flex items-center justify-between">
            <span class="text-[13px] font-medium" :style="{ color: 'var(--text-primary)' }">
              解析结果 {{ parseResult.entries.length }} 条（来源：{{ parseResult.source }}）
            </span>
            <button class="fx-btn" @click="toggleAll">全选 / 取消</button>
          </div>

          <div class="fx-table-wrap">
            <table class="fx-table">
              <thead>
                <tr>
                  <th style="width: 40px"></th>
                  <th style="width: 200px">指标 id</th>
                  <th>目录名</th>
                  <th style="width: 100px">状态</th>
                  <th>说明</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="entry in parseResult.entries"
                  :key="`${entry.id}|${entry.name}`"
                  :class="{ 'is-disabled': entry.status === 'invalid' || entry.status === 'reserved' }"
                >
                  <td>
                    <input
                      v-if="entry.status === 'new' || entry.status === 'exists'"
                      type="checkbox"
                      class="fx-check"
                      :checked="selectedIds.has(`${entry.id}|${entry.name}`)"
                      @change="toggleEntry(entry)"
                    />
                  </td>
                  <td class="fx-mono">{{ entry.id || '—' }}</td>
                  <td>{{ entry.name || '—' }}</td>
                  <td>
                    <span
                      class="fx-badge"
                      :style="{
                        backgroundColor:
                          entry.status === 'new'
                            ? '#8b5cf618'
                            : entry.status === 'exists'
                              ? '#6366f118'
                              : '#ef444418',
                        color:
                          entry.status === 'new'
                            ? ACCENT
                            : entry.status === 'exists'
                              ? '#6366f1'
                              : '#ef4444'
                      }"
                    >
                      {{ STATUS_TEXT[entry.status] }}
                    </span>
                  </td>
                  <td :style="{ color: 'var(--text-muted)' }">{{ entry.message }}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="mt-3 flex flex-wrap items-center gap-3">
            <label class="flex items-center gap-2 text-[12px]" :style="{ color: 'var(--text-secondary)' }">
              <input v-model="forceOverwrite" type="checkbox" class="fx-check" />
              已存在 req.json 时覆盖
            </label>
            <button class="fx-btn fx-btn-primary" :disabled="busy" @click="createMaterials">创建目录</button>
            <button class="fx-btn" @click="openDir()">打开工作目录</button>
          </div>

          <div v-if="createResult" class="mt-3 text-[12px]" :style="{ color: 'var(--text-secondary)' }">
            新建 {{ createResult.created }} / 跳过 {{ createResult.skipped }} / 失败
            {{ createResult.failed.length }}
            <span v-if="createResult.failed.length" :style="{ color: '#ef4444' }">
              （{{ createResult.failed.map((f) => f.name).join('、') }}）
            </span>
          </div>
        </div>
      </section>

      <!-- ───────── 步骤 4 ───────── -->
      <section v-else-if="step === 3" class="fx-card">
        <h3 class="fx-title">编辑 req.json</h3>
        <p class="fx-desc">
          左侧选素材目录，右侧直接改 JSON 后保存。保存前会做 JSON 校验，不合法不会落盘。
          列表右侧的 <UIcon name="i-heroicons-x-mark" size="12" /> 只把目录从清单里移除，**不会删除磁盘上的目录和
          req.json**；要真删目录请用「工作目录」步骤里的清理功能。
        </p>

        <div class="mt-3 flex flex-wrap items-center gap-2">
          <button class="fx-btn" :disabled="busy" @click="loadMaterials">刷新</button>
          <label
            class="flex cursor-pointer items-center gap-2 text-[12px]"
            :class="{ 'fx-scope-off': lastDirs.length === 0 }"
            :style="{ color: 'var(--text-secondary)' }"
          >
            <input
              type="checkbox"
              class="fx-check"
              :disabled="lastDirs.length === 0"
              :checked="onlyLastImport && lastDirs.length > 0"
              @change="toggleScope"
            />
            只看本次导入（第三步的 {{ lastDirs.length }} 个目录）
          </label>
          <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
            当前列出 {{ materials.length }} 个
            <template v-if="lastDirs.length === 0">· 还没有导入记录，刷新会拿全部</template>
          </span>
        </div>

        <div class="mt-3 flex gap-3" style="height: 520px">
          <div class="flex w-64 shrink-0 flex-col">
            <input v-model="materialQuery" class="fx-input" placeholder="搜索目录名 / 标题" />
            <div class="fx-table-wrap mt-2 min-h-0 flex-1">
              <div v-if="filteredMaterials.length === 0" class="fx-empty">没有素材目录</div>
              <div
                v-for="m in filteredMaterials"
                :key="m.dirName"
                class="fx-list-row"
                :class="{ 'is-active': currentDir === m.dirName }"
              >
                <button class="fx-list-item" @click="openMaterial(m.dirName)">
                  <div class="flex items-center gap-2">
                    <span class="truncate text-[13px]" :style="{ color: 'var(--text-primary)' }">
                      {{ m.dirName }}
                    </span>
                    <UIcon
                      v-if="!m.valid"
                      name="i-heroicons-exclamation-triangle"
                      size="13"
                      style="color: #ef4444"
                    />
                  </div>
                  <div class="truncate text-[11px]" :style="{ color: 'var(--text-muted)' }">
                    {{ formatSize(m.size) }} · {{ formatTime(m.updatedAt) }}
                  </div>
                </button>
                <button
                  class="fx-list-del"
                  title="从列表移除（不删除磁盘文件）"
                  @click.stop="removeFromList(m.dirName)"
                >
                  <UIcon name="i-heroicons-x-mark" size="14" />
                </button>
              </div>
            </div>
          </div>

          <div class="flex min-w-0 flex-1 flex-col">
            <div class="flex items-center gap-2">
              <span class="truncate text-[13px] font-medium" :style="{ color: 'var(--text-primary)' }">
                {{ currentDir ? `${currentDir}/req.json` : '未选择' }}
              </span>
              <span v-if="editorDirty" class="fx-badge" style="background-color: #f59e0b18; color: #f59e0b">
                未保存
              </span>
              <span class="ml-auto flex gap-2">
                <button class="fx-btn" :disabled="!currentDir" @click="formatEditor">格式化</button>
                <button class="fx-btn fx-btn-primary" :disabled="!currentDir || busy" @click="saveReq">保存</button>
              </span>
            </div>
            <textarea
              v-model="editorText"
              class="fx-textarea mt-2 min-h-0 flex-1"
              :placeholder="currentDir ? '' : '从左侧选择一个素材目录'"
              @input="editorDirty = true"
            ></textarea>
            <div
              v-if="editorMessage"
              class="mt-2 text-[12px]"
              :style="{ color: editorValid ? 'var(--text-muted)' : '#ef4444' }"
            >
              {{ editorMessage }}
            </div>
          </div>
        </div>
      </section>

      <!-- ───────── 步骤 5 ───────── -->
      <section v-else class="flex h-full min-h-0 flex-col gap-4">
        <div class="fx-card shrink-0">
          <h3 class="fx-title">输出配置</h3>
          <p class="fx-desc">
            汇总完成后，<code class="fx-code">result/</code> 里除了每个素材各自的
            <code class="fx-code">&lt;结果名&gt;.json</code>，还会写一份汇总对照表，文件名在这里配置。
          </p>

          <div class="mt-3 flex items-end gap-2">
            <div class="min-w-0 flex-1">
              <label class="fx-label">汇总文件名（result/ 下）</label>
              <input v-model="mapFileNameInput" class="fx-input" placeholder="fenxi_tools.json" />
            </div>
            <button class="fx-btn fx-btn-primary" :disabled="busy" @click="saveOutputConfig">保存</button>
          </div>
          <div class="mt-2 break-all text-[11px]" :style="{ color: 'var(--text-muted)' }">
            当前：{{ workDir }}/result/{{ state?.config.mapFileName || 'fenxi_tools.json' }}
          </div>
        </div>

        <div class="fx-card" :class="{ 'fx-summary-card': summaryRows.length > 0 }">
          <h3 class="fx-title">汇总输出</h3>
        <p class="fx-desc">
          按目录名查 <code class="fx-code">seentao_course_task</code> 拿 task_id，复制 req.json 到
          <code class="fx-code">result/</code>，做占位符替换（数据集ID / 数据集PUID / 故事板id / storyUid
          等），并写出对照表。汇总范围跟随第四步的清单（在第四步被移除的目录不会参与），可随时切换。
        </p>

        <div class="mt-3 flex flex-wrap items-center gap-2">
          <label
            class="flex cursor-pointer items-center gap-2 text-[12px]"
            :class="{ 'fx-scope-off': lastDirs.length === 0 }"
            :style="{ color: 'var(--text-secondary)' }"
          >
            <input
              type="checkbox"
              class="fx-check"
              :disabled="lastDirs.length === 0"
              :checked="onlyLastImport && lastDirs.length > 0"
              @change="toggleScope"
            />
            只汇总本次清单的目录
          </label>
          <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
            汇总范围：{{ summaryScope }}
          </span>
        </div>

        <div class="mt-3 flex flex-wrap items-center gap-2">
          <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">匹配方式</span>
          <button
            class="fx-mode"
            :class="{ 'is-on': defaultMatchMode === 'exact' }"
            :disabled="summarizing"
            @click="chooseMatchMode('exact')"
          >
            全部精准
          </button>
          <button
            class="fx-mode"
            :class="{ 'is-on': defaultMatchMode === 'fuzzy' }"
            :disabled="summarizing"
            @click="chooseMatchMode('fuzzy')"
          >
            全部模糊
          </button>
          <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
            模糊为 task_name LIKE %值%；单行可在表格里单独切换
          </span>
        </div>

        <div class="mt-3 flex flex-wrap items-center gap-2">
          <button class="fx-btn" :disabled="summarizing" @click="previewSummary">
            {{ summarizing ? '处理中…' : '扫描并查库' }}
          </button>
          <button
            class="fx-btn fx-btn-primary"
            :disabled="summarizing || summaryRows.length === 0"
            @click="runSummary"
          >
            执行汇总输出
          </button>
          <button class="fx-btn" @click="openDir('result')">打开 result 目录</button>
          <button
            class="fx-btn fx-btn-danger"
            :disabled="busy || (state?.resultCount ?? 0) === 0"
            @click="cleanResultOnly"
          >
            清空 result 目录
          </button>
        </div>

        <div v-if="summaryRows.length > 0" class="fx-table-wrap fx-table-fill mt-3">
          <table class="fx-table fx-table-edit">
            <thead>
              <tr>
                <th style="width: 34px">#</th>
                <th style="width: 340px">查询参数（可改 / 精准·模糊）</th>
                <th style="width: 80px">状态</th>
                <th style="width: 300px">命中多条时点选</th>
                <th style="width: 220px">输出文件名（可改）</th>
                <th style="min-width: 170px">说明</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in summaryRows" :key="row.dirName" :title="row.dirName">
                <td :style="{ color: 'var(--text-muted)' }">{{ row.index }}</td>
                <td>
                  <div class="fx-edit-cell">
                    <input
                      class="fx-input fx-input-sm"
                      :value="row.queryParam ?? ''"
                      placeholder="填 task_name"
                      :title="`素材目录：${row.dirName}`"
                      :disabled="summarizing"
                      @input="setQueryParam(row, $event)"
                      @blur="onQueryBlur(row)"
                      @keyup.enter="requeryRow(row)"
                    />
                    <button
                      class="fx-mini"
                      :disabled="summarizing"
                      :title="`重新查询「${row.dirName}」`"
                      @click="requeryRow(row)"
                    >
                      <UIcon
                        :name="requeryingDir === row.dirName ? 'i-heroicons-arrow-path' : 'i-heroicons-magnifying-glass'"
                        size="14"
                        :class="{ 'fx-spin': requeryingDir === row.dirName }"
                      />
                    </button>
                    <button
                      v-if="row.queryEdited"
                      class="fx-mini"
                      :disabled="summarizing"
                      title="还原成目录名推断的值"
                      @click="resetQueryParam(row)"
                    >
                      <UIcon name="i-heroicons-arrow-uturn-left" size="14" />
                    </button>
                    <button
                      class="fx-mode"
                      :class="{ 'is-on': row.matchMode === 'fuzzy' }"
                      :disabled="summarizing"
                      :title="
                        row.matchMode === 'fuzzy'
                          ? '当前模糊查询：task_name LIKE %值%，点击切回精准'
                          : '当前精准查询：task_name = 值，点击切成模糊'
                      "
                      @click="toggleMatchMode(row)"
                    >
                      {{ row.matchMode === 'fuzzy' ? '模糊' : '精准' }}
                    </button>
                  </div>
                </td>
                <td>
                  <span
                    class="fx-badge"
                    :style="{
                      backgroundColor:
                        row.status === 'multiple' && row.pickedId
                          ? '#8b5cf618'
                          : statusColor(row.status).bg,
                      color:
                        row.status === 'multiple' && row.pickedId
                          ? ACCENT
                          : statusColor(row.status).fg
                    }"
                  >
                    {{
                      row.status === 'multiple' && row.pickedId
                        ? '已选择'
                        : SUMMARY_STATUS_TEXT[row.status]
                    }}
                  </span>
                </td>
                <td>
                  <div v-if="row.candidates.length > 0" class="fx-cands">
                    <button
                      v-for="c in row.candidates"
                      :key="String(c.id)"
                      class="fx-cand"
                      :class="{ 'is-picked': row.pickedId === String(c.id) }"
                      :disabled="summarizing"
                      :title="`选择这条：${c.task_id}`"
                      @click="pickCandidate(row, String(c.id))"
                    >
                      <UIcon
                        :name="
                          row.pickedId === String(c.id)
                            ? 'i-heroicons-check-circle-solid'
                            : 'i-heroicons-circle'
                        "
                        size="13"
                      />
                      <span class="fx-cand-id">{{ c.task_id }}</span>
                      <span class="fx-cand-name">{{ c.task_name }}</span>
                    </button>
                  </div>
                  <span v-else :style="{ color: 'var(--text-muted)' }">—</span>
                </td>
                <td>
                  <div class="fx-edit-cell">
                    <input
                      class="fx-input fx-input-sm"
                      :value="row.outputName"
                      :placeholder="rowResultName(row)"
                      :disabled="summarizing"
                      @input="setOutputName(row, $event)"
                    />
                    <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">.json</span>
                  </div>
                  <div v-if="row.outputFile" class="fx-mono mt-1 truncate" :style="{ color: '#10b981' }">
                    → {{ row.outputFile }}
                  </div>
                </td>
                <td :style="{ color: 'var(--text-muted)' }" class="fx-msg">{{ row.message }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-if="summaryResult" class="mt-3 rounded-lg border p-3 text-[12px]" :style="{ borderColor: 'var(--border)' }">
          <div :style="{ color: 'var(--text-primary)' }">
            输出 {{ summaryResult.stats.ok }} / 未找到 {{ summaryResult.stats.notFound }} / 待选择
            {{ summaryResult.stats.multiple }} / 跳过 {{ summaryResult.stats.skipped }} / 异常
            {{ summaryResult.stats.error }}
          </div>
          <div class="break-all" :style="{ color: 'var(--text-muted)' }">
            对照表：{{ summaryResult.mapFile }}
          </div>
        </div>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.fx-card {
  border-radius: 14px;
  border: 1px solid var(--border);
  background-color: var(--bg-card);
  padding: 20px;
}

.fx-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--text-primary);
}

.fx-desc {
  margin-top: 6px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-secondary);
}

.fx-code {
  border-radius: 4px;
  background-color: var(--bg-base);
  padding: 1px 5px;
  font-size: 11px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}

.fx-label {
  display: block;
  margin-bottom: 4px;
  font-size: 11px;
  color: var(--text-muted);
}

.fx-input {
  width: 100%;
  height: 32px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background-color: var(--bg-base);
  padding: 0 10px;
  font-size: 12px;
  color: var(--text-primary);
  outline: none;
}
.fx-input:focus {
  border-color: #8b5cf6;
}

.fx-textarea {
  width: 100%;
  border-radius: 8px;
  border: 1px solid var(--border);
  background-color: var(--bg-base);
  padding: 10px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-primary);
  outline: none;
  resize: none;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
.fx-textarea:focus {
  border-color: #8b5cf6;
}

.fx-btn {
  display: inline-flex;
  height: 32px;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background-color: var(--bg-base);
  padding: 0 12px;
  font-size: 12px;
  color: var(--text-secondary);
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.15s;
}
.fx-btn:hover {
  border-color: #8b5cf6;
  color: #8b5cf6;
}
.fx-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.fx-btn-primary {
  border-color: #8b5cf6;
  background-color: #8b5cf6;
  color: #fff;
}
.fx-btn-primary:hover {
  background-color: #7c4df0;
  border-color: #7c4df0;
  color: #fff;
}
.fx-btn-danger {
  border-color: #ef444466;
  color: #ef4444;
}
.fx-btn-danger:hover {
  border-color: #ef4444;
  background-color: #ef444414;
  color: #ef4444;
}

.fx-step {
  border-radius: 12px;
  border: 1px solid var(--border);
  background-color: var(--bg-card);
  padding: 10px 12px;
  text-align: left;
  cursor: pointer;
  transition: all 0.15s;
}
.fx-step:hover {
  background-color: var(--bg-card-hover);
}
.fx-step.is-active {
  border-color: #8b5cf6;
  background-color: #8b5cf612;
}

.fx-step-index {
  display: inline-flex;
  height: 18px;
  min-width: 18px;
  align-items: center;
  justify-content: center;
  border-radius: 9999px;
  border: 1px solid var(--border);
  padding: 0 5px;
  font-size: 11px;
  color: var(--text-muted);
}
.fx-step-index.is-active {
  border-color: #8b5cf6;
  background-color: #8b5cf6;
  color: #fff;
}
.fx-step-index.is-done {
  border-color: #10b981;
  background-color: #10b981;
  color: #fff;
}

.fx-stat {
  border-radius: 10px;
  border: 1px solid var(--border);
  background-color: var(--bg-base);
  padding: 10px 12px;
}
.fx-stat-label {
  font-size: 11px;
  color: var(--text-muted);
}
.fx-stat-value {
  margin-top: 2px;
  font-size: 18px;
  font-weight: 600;
  color: var(--text-primary);
}

.fx-badge {
  display: inline-flex;
  align-items: center;
  border-radius: 9999px;
  padding: 0 8px;
  font-size: 11px;
  line-height: 18px;
}

.fx-progress {
  margin-top: 6px;
  height: 6px;
  border-radius: 9999px;
  background-color: var(--bg-base);
  overflow: hidden;
}
.fx-progress-bar {
  height: 100%;
  border-radius: 9999px;
  background-color: #8b5cf6;
  transition: width 0.2s;
}
.fx-progress-bar.is-error {
  background-color: #ef4444;
}

.fx-table-wrap {
  max-height: 340px;
  overflow: auto;
  border-radius: 10px;
  border: 1px solid var(--border);
}

/* 汇总表格跟随窗口高度：卡片撑满步骤区，表格吃掉剩余空间 */
.fx-summary-card {
  display: flex;
  flex-direction: column;
  min-height: 0;
  flex: 1 1 auto;
}
/* 除表格外都不参与压缩，窗口变矮时优先压表格 */
.fx-summary-card > :not(.fx-table-fill) {
  flex-shrink: 0;
}
.fx-table-fill {
  flex: 1 1 auto;
  min-height: 180px;
  max-height: none;
}

.fx-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}
.fx-table th {
  position: sticky;
  top: 0;
  z-index: 1;
  background-color: var(--bg-base);
  padding: 8px 10px;
  text-align: left;
  font-weight: 600;
  color: var(--text-secondary);
  border-bottom: 1px solid var(--border);
  white-space: nowrap;
}
.fx-table td {
  padding: 8px 10px;
  border-bottom: 1px solid var(--border);
  color: var(--text-secondary);
  vertical-align: middle;
}
.fx-table tbody tr:hover {
  background-color: var(--bg-card-hover);
}
.fx-table tbody tr.is-disabled {
  opacity: 0.55;
}

/* 汇总表格：每行都可直接编辑 */
.fx-table-edit td {
  padding: 8px;
  vertical-align: top;
}
.fx-input-sm {
  height: 28px;
  padding: 0 8px;
  font-size: 11px;
}
.fx-edit-cell {
  display: flex;
  align-items: center;
  gap: 3px;
}
.fx-edit-cell .fx-input {
  min-width: 0;
  flex: 1;
}
.fx-mini {
  display: inline-flex;
  flex-shrink: 0;
  width: 26px;
  height: 28px;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  border: 1px solid var(--border);
  background-color: var(--bg-base);
  color: var(--text-secondary);
  cursor: pointer;
  transition: all 0.15s;
}
.fx-mini:hover {
  border-color: #8b5cf6;
  color: #8b5cf6;
}
.fx-mini:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.fx-mode {
  display: inline-flex;
  flex-shrink: 0;
  height: 28px;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  border: 1px solid var(--border);
  background-color: var(--bg-base);
  padding: 0 8px;
  font-size: 11px;
  color: var(--text-secondary);
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.15s;
}
.fx-mode:hover {
  border-color: #8b5cf6;
  color: #8b5cf6;
}
.fx-mode.is-on {
  border-color: #8b5cf6;
  background-color: #8b5cf618;
  color: #8b5cf6;
  font-weight: 600;
}
.fx-mode:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.fx-cands {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.fx-cand {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 6px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background-color: var(--bg-base);
  padding: 4px 7px;
  font-size: 11px;
  text-align: left;
  color: var(--text-secondary);
  cursor: pointer;
  transition: all 0.15s;
}
.fx-cand:hover {
  border-color: #8b5cf6;
}
.fx-cand.is-picked {
  border-color: #8b5cf6;
  background-color: #8b5cf614;
  color: #8b5cf6;
}
.fx-cand:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.fx-cand-id {
  flex-shrink: 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-weight: 600;
}
.fx-cand-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-muted);
}
.fx-cand.is-picked .fx-cand-name {
  color: inherit;
}
.fx-msg {
  font-size: 11px;
  line-height: 1.5;
  word-break: break-word;
}
.fx-spin {
  animation: fx-spin 0.9s linear infinite;
}
@keyframes fx-spin {
  to {
    transform: rotate(360deg);
  }
}

.fx-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
}

.fx-check {
  width: 15px;
  height: 15px;
  accent-color: #8b5cf6;
  cursor: pointer;
}
.fx-check:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
.fx-scope-off {
  opacity: 0.6;
}

.fx-empty {
  padding: 24px;
  text-align: center;
  font-size: 12px;
  color: var(--text-muted);
}

.fx-list-row {
  display: flex;
  align-items: stretch;
  border-bottom: 1px solid var(--border);
}
.fx-list-row:hover {
  background-color: var(--bg-card-hover);
}
.fx-list-row.is-active {
  background-color: #8b5cf612;
  box-shadow: inset 3px 0 0 #8b5cf6;
}

.fx-list-item {
  display: block;
  min-width: 0;
  flex: 1;
  border: none;
  background-color: transparent;
  padding: 8px 10px;
  text-align: left;
  cursor: pointer;
}

.fx-list-del {
  display: flex;
  width: 30px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border: none;
  background-color: transparent;
  color: var(--text-muted);
  cursor: pointer;
  opacity: 0;
  transition: all 0.15s;
}
.fx-list-row:hover .fx-list-del {
  opacity: 1;
}
.fx-list-del:hover {
  color: #ef4444;
  background-color: #ef444414;
}
</style>
