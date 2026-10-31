/**
 * 分析云工具 - 主进程 IPC handlers
 *
 * 约定（与其它工具一致）：
 * - 业务入参声明为 unknown，逐字段收窄后再用
 * - 返回 { ok: true, ... } | { ok: false, error }
 * - 日志走 mlog / mwarn / merror（打包版看不到 console）
 *
 * 五步流程：工作目录 -> 数据库（env + 驱动 + 连接） -> 导入清单建目录 -> 编辑 req.json -> 汇总输出
 */

import { ipcMain, dialog, shell } from 'electron'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve, basename } from 'node:path'
import { FENXI_IPC } from '../../shared/types/fenxi-tools'
import type {
  FenxiCleanResult,
  FenxiCleanTarget,
  FenxiConfig,
  FenxiConnectionResult,
  FenxiCreateResult,
  FenxiDbConfig,
  FenxiDriverDownloadParams,
  FenxiDriverStatus,
  FenxiEnvInfo,
  FenxiListEntry,
  FenxiMaterial,
  FenxiParseResult,
  FenxiReqContent,
  FenxiResult,
  FenxiState,
  FenxiSummaryPicks,
  FenxiSummaryResult,
  FenxiSummaryRow,
  FenxiTaskRow
} from '../../shared/types/fenxi-tools'
import { getToolData, setToolData } from '../storage'
import { getDataRootDir } from '../utils/paths'
import { mlog, mwarn, merror } from '../utils/logger'
import { sendToRenderer } from '../utils/progress'
import { parseEnv, stringifyEnv, envString } from '../utils/fenxi-env'
import {
  DEFAULT_REGISTRY,
  downloadDriver,
  loadMysqlPromise,
  normalizeDriverDir,
  resolveDriverStatus
} from '../utils/fenxi-driver'
import {
  DEFAULT_DB_NAME,
  NOT_FOUND,
  REQ_FILE,
  RESULT_DIR,
  RESULT_NAME_COLUMN,
  TASK_TABLE,
  TASK_TYPES,
  actionableEntries,
  cleanDirectories,
  createMaterialDirs,
  listCleanTargets,
  normalizeMapFileName,
  outputSummary,
  parseList,
  scanMaterials
} from '../utils/fenxi-materials'

const TAG = '[fenxi-tools]'
const TOOL_ID = 'fenxi-tools'

/** 工作目录默认子目录名 */
const WORK_DIR_NAME = 'fenxi_tools'
/** 驱动默认存放位置（工作目录下的 _driver/node_modules） */
const DRIVER_SUB_PATH = ['_driver', 'node_modules']

// ─────────────────────────── 参数收窄 ───────────────────────────

function isObj(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function bool(value: unknown): boolean {
  return value === true
}

// ─────────────────────────── 配置 ───────────────────────────

function defaultWorkDir(): string {
  return join(getDataRootDir(), WORK_DIR_NAME)
}

function defaultDriverDir(workDir: string): string {
  return join(workDir, ...DRIVER_SUB_PATH)
}

function readConfig(): FenxiConfig {
  const raw = getToolData<Partial<FenxiConfig>>(TOOL_ID)
  const workDir = typeof raw?.workDir === 'string' && raw.workDir ? raw.workDir : defaultWorkDir()
  const fallbackDriver = defaultDriverDir(workDir)
  return {
    workDir,
    driverDir: typeof raw?.driverDir === 'string' && raw.driverDir ? raw.driverDir : fallbackDriver,
    registry: typeof raw?.registry === 'string' && raw.registry ? raw.registry : DEFAULT_REGISTRY,
    mysqlVersion: typeof raw?.mysqlVersion === 'string' && raw.mysqlVersion ? raw.mysqlVersion : 'latest',
    mapFileName: normalizeMapFileName(typeof raw?.mapFileName === 'string' ? raw.mapFileName : ''),
    lastDirs: Array.isArray(raw?.lastDirs) ? raw.lastDirs.filter((item) => typeof item === 'string') : [],
    lastStep: typeof raw?.lastStep === 'number' ? Math.min(Math.max(raw.lastStep, 0), 4) : 0
  }
}

function writeConfig(patch: Partial<FenxiConfig>): FenxiConfig {
  const next = { ...readConfig(), ...patch }
  setToolData(TOOL_ID, next)
  return next
}

// ─────────────────────────── .env ───────────────────────────

const ENV_KEYS = ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DB_NAME'] as const

function envPath(workDir: string): string {
  return join(workDir, '.env')
}

function readEnvInfo(workDir: string): FenxiEnvInfo {
  const path = envPath(workDir)
  const exists = existsSync(path)
  const parsed = exists ? parseEnv(readFileSync(path, 'utf-8')) : { values: {}, order: [], comments: [] }
  return {
    path,
    exists,
    values: {
      host: envString(parsed.values, 'DB_HOST', '127.0.0.1'),
      port: envString(parsed.values, 'DB_PORT', '3306'),
      user: envString(parsed.values, 'DB_USER', 'root'),
      password: envString(parsed.values, 'DB_PASSWORD'),
      database: envString(parsed.values, 'DB_NAME', DEFAULT_DB_NAME)
    },
    extraKeys: Object.keys(parsed.values).filter((key) => !ENV_KEYS.includes(key as (typeof ENV_KEYS)[number]))
  }
}

/** 保存 .env：只覆盖五项 DB_*，其它键与注释原样保留 */
function saveEnvFile(workDir: string, values: FenxiDbConfig): FenxiEnvInfo {
  mkdirSync(workDir, { recursive: true })
  const path = envPath(workDir)
  const parsed = existsSync(path)
    ? parseEnv(readFileSync(path, 'utf-8'))
    : { values: {}, order: [], comments: [] }

  const next: Record<string, string> = { ...parsed.values }
  next.DB_HOST = values.host
  next.DB_PORT = values.port
  next.DB_USER = values.user
  next.DB_PASSWORD = values.password
  next.DB_NAME = values.database

  const order = [...parsed.order]
  for (const key of ENV_KEYS) {
    if (!order.includes(key)) order.push(key)
  }
  writeFileSync(path, stringifyEnv({ values: next, order, comments: parsed.comments }), 'utf-8')
  return readEnvInfo(workDir)
}

// ─────────────────────────── 状态 ───────────────────────────

function buildState(config: FenxiConfig): FenxiState {
  const materials = scanMaterials(config.workDir)
  let resultCount = 0
  const resultDir = join(config.workDir, RESULT_DIR)
  if (existsSync(resultDir)) {
    try {
      resultCount = readdirSync(resultDir).length
    } catch {
      resultCount = 0
    }
  }
  return {
    defaultWorkDir: defaultWorkDir(),
    config,
    workDirExists: existsSync(config.workDir),
    materialCount: materials.length,
    resultCount,
    driver: resolveDriverStatus(config.driverDir, defaultDriverDir(config.workDir))
  }
}

// ─────────────────────────── 数据库 ───────────────────────────

function requireDriver(config: FenxiConfig): FenxiDriverStatus {
  const status = resolveDriverStatus(config.driverDir, defaultDriverDir(config.workDir))
  if (!status.ready) {
    throw new Error(status.message || 'mysql2 驱动未就绪，请先在「数据库」步骤下载或指定驱动')
  }
  return status
}

interface DbTarget {
  host: string
  port: number
  user: string
  password: string
  database: string
}

function dbTargetOf(config: FenxiConfig): DbTarget {
  const env = readEnvInfo(config.workDir)
  const port = Number(env.values.port) || 3306
  return {
    host: env.values.host || '127.0.0.1',
    port,
    user: env.values.user || 'root',
    password: env.values.password,
    database: env.values.database || DEFAULT_DB_NAME
  }
}

/** 建连接；调用方必须负责 end() */
async function connectDatabase(config: FenxiConfig): Promise<any> {
  const driver = requireDriver(config)
  const mysql = loadMysqlPromise(driver.dir)
  const target = dbTargetOf(config)
  const conn = await mysql.createConnection({
    host: target.host,
    port: target.port,
    user: target.user,
    password: target.password,
    database: target.database,
    charset: 'utf8mb4',
    connectTimeout: 10_000
  })
  return conn
}

/** 表名（带库名，反引号转义） */
function tableRef(dbName: string): string {
  const safeDb = dbName.replace(/`/g, '``')
  return `\`${safeDb}\`.\`${TASK_TABLE}\``
}

async function queryTasks(conn: any, dbName: string, queryParam: string): Promise<FenxiTaskRow[]> {
  const sql =
    `SELECT id, task_id, task_name FROM ${tableRef(dbName)} ` +
    `WHERE task_type IN (?, ?) AND task_name = ?`
  const [rows] = await conn.query(sql, [...TASK_TYPES, queryParam])
  return (rows ?? []) as FenxiTaskRow[]
}

// ─────────────────────────── handler 注册 ───────────────────────────

export function registerFenxiToolsHandlers(): void {
  // ——— 步骤 1：工作目录 ———

  ipcMain.handle(FENXI_IPC.GET_STATE, (): FenxiResult<{ state: FenxiState }> => {
    try {
      return { ok: true, state: buildState(readConfig()) }
    } catch (e) {
      merror(TAG, '读取状态失败:', e)
      return { ok: false, error: '读取状态失败' }
    }
  })

  ipcMain.handle(FENXI_IPC.PICK_DIR, async (_event, params: unknown): Promise<string | null> => {
    const defaultPath = isObj(params) ? str(params.defaultPath) || undefined : undefined
    const result = await dialog.showOpenDialog({
      title: isObj(params) ? str(params.title) || '选择目录' : '选择目录',
      defaultPath,
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  ipcMain.handle(
    FENXI_IPC.SET_WORK_DIR,
    (_event, params: unknown): FenxiResult<{ state: FenxiState }> => {
      try {
        const dir = isObj(params) ? str(params.workDir) : ''
        if (!dir) return { ok: false, error: '目录路径为空' }
        const resolved = resolve(dir)
        mkdirSync(resolved, { recursive: true })

        // 驱动目录若还指向旧工作目录下的默认位置，跟着一起迁移
        const current = readConfig()
        const oldDefault = defaultDriverDir(current.workDir)
        const patch: Partial<FenxiConfig> = { workDir: resolved }
        if (!current.driverDir || resolve(current.driverDir) === resolve(oldDefault)) {
          patch.driverDir = defaultDriverDir(resolved)
        }
        const config = writeConfig(patch)
        mlog(TAG, `工作目录已设置为 ${resolved}`)
        return { ok: true, state: buildState(config) }
      } catch (e) {
        merror(TAG, '设置工作目录失败:', e)
        return { ok: false, error: `设置工作目录失败：${(e as Error).message}` }
      }
    }
  )

  ipcMain.handle(FENXI_IPC.OPEN_DIR, async (_event, params: unknown): Promise<FenxiResult> => {
    try {
      const config = readConfig()
      const sub = isObj(params) ? str(params.subPath) : ''
      const target = sub ? join(config.workDir, sub) : config.workDir
      if (!existsSync(target)) mkdirSync(target, { recursive: true })
      const err = await shell.openPath(target)
      if (err) return { ok: false, error: err }
      return { ok: true }
    } catch (e) {
      merror(TAG, '打开目录失败:', e)
      return { ok: false, error: `打开目录失败：${(e as Error).message}` }
    }
  })

  ipcMain.handle(FENXI_IPC.SET_STEP, (_event, params: unknown): FenxiResult => {
    try {
      const step = isObj(params) ? Number(params.step) : 0
      writeConfig({ lastStep: Number.isFinite(step) ? Math.min(Math.max(Math.trunc(step), 0), 4) : 0 })
      return { ok: true }
    } catch (e) {
      merror(TAG, '记录步骤失败:', e)
      return { ok: false, error: '记录步骤失败' }
    }
  })

  // ——— 步骤 2：.env / 驱动 / 连接 ———

  ipcMain.handle(FENXI_IPC.GET_ENV, (): FenxiResult<{ env: FenxiEnvInfo }> => {
    try {
      return { ok: true, env: readEnvInfo(readConfig().workDir) }
    } catch (e) {
      merror(TAG, '读取 .env 失败:', e)
      return { ok: false, error: '读取 .env 失败' }
    }
  })

  ipcMain.handle(
    FENXI_IPC.SAVE_ENV,
    (_event, params: unknown): FenxiResult<{ env: FenxiEnvInfo; state: FenxiState }> => {
      try {
        if (!isObj(params)) return { ok: false, error: '参数无效' }
        const values: FenxiDbConfig = {
          host: str(params.host) || '127.0.0.1',
          port: str(params.port) || '3306',
          user: str(params.user) || 'root',
          password: str(params.password),
          database: str(params.database) || DEFAULT_DB_NAME
        }
        const config = readConfig()
        mkdirSync(config.workDir, { recursive: true })
        const env = saveEnvFile(config.workDir, values)
        mlog(TAG, `.env 已保存 ${env.path}`)
        return { ok: true, env, state: buildState(config) }
      } catch (e) {
        merror(TAG, '保存 .env 失败:', e)
        return { ok: false, error: `保存 .env 失败：${(e as Error).message}` }
      }
    }
  )

  ipcMain.handle(
    FENXI_IPC.DRIVER_STATUS,
    (): FenxiResult<{ driver: FenxiDriverStatus; state: FenxiState }> => {
      try {
        const config = readConfig()
        return {
          ok: true,
          driver: resolveDriverStatus(config.driverDir, defaultDriverDir(config.workDir)),
          state: buildState(config)
        }
      } catch (e) {
        merror(TAG, '查询驱动状态失败:', e)
        return { ok: false, error: '查询驱动状态失败' }
      }
    }
  )

  ipcMain.handle(
    FENXI_IPC.DRIVER_DOWNLOAD,
    async (_event, params: unknown): Promise<FenxiResult<{ driver: FenxiDriverStatus; packages: number }>> => {
      try {
        const config = readConfig()
        const input: FenxiDriverDownloadParams = isObj(params) ? (params as FenxiDriverDownloadParams) : {}
        const registry = str(input.registry) || config.registry
        const version = str(input.version) || config.mysqlVersion
        const dir = resolve(str(input.dir) || config.driverDir || defaultDriverDir(config.workDir))

        const installed = await downloadDriver({
          registry,
          version,
          dir,
          onProgress: (progress) => sendToRenderer(FENXI_IPC.DRIVER_PROGRESS, progress)
        })
        const next = writeConfig({ driverDir: dir, registry, mysqlVersion: version })
        mlog(TAG, `驱动下载完成：${dir}（${installed.length} 个包）`)
        return {
          ok: true,
          driver: resolveDriverStatus(next.driverDir, defaultDriverDir(next.workDir)),
          packages: installed.length
        }
      } catch (e) {
        merror(TAG, '下载驱动失败:', e)
        sendToRenderer(FENXI_IPC.DRIVER_PROGRESS, {
          phase: 'error',
          done: 0,
          total: 0,
          current: '',
          message: (e as Error).message
        })
        return { ok: false, error: `下载驱动失败：${(e as Error).message}` }
      }
    }
  )

  ipcMain.handle(
    FENXI_IPC.DRIVER_SET_DIR,
    (_event, params: unknown): FenxiResult<{ driver: FenxiDriverStatus; state: FenxiState }> => {
      try {
        const dir = isObj(params) ? str(params.dir) : ''
        const normalized = normalizeDriverDir(dir)
        if (!normalized) {
          return { ok: false, error: '该目录下没有找到 mysql2（需要是包含 mysql2 的 node_modules 目录）' }
        }
        const config = writeConfig({ driverDir: normalized })
        mlog(TAG, `驱动目录已指定为 ${normalized}`)
        return {
          ok: true,
          driver: resolveDriverStatus(config.driverDir, defaultDriverDir(config.workDir)),
          state: buildState(config)
        }
      } catch (e) {
        merror(TAG, '指定驱动目录失败:', e)
        return { ok: false, error: `指定驱动目录失败：${(e as Error).message}` }
      }
    }
  )

  ipcMain.handle(
    FENXI_IPC.TEST_CONNECTION,
    async (_event): Promise<FenxiResult<{ result: FenxiConnectionResult }>> => {
      const config = readConfig()
      const target = dbTargetOf(config)
      const describe = `${target.user}@${target.host}:${target.port}/${target.database}`
      let conn: any = null
      try {
        conn = await connectDatabase(config)
        const [versionRows] = await conn.query('SELECT VERSION() AS v')
        const serverVersion = String((versionRows?.[0]?.v as string) ?? '')
        let tableOk = false
        let tableMessage = ''
        try {
          await conn.query(`SELECT 1 FROM ${tableRef(target.database)} LIMIT 1`)
          tableOk = true
        } catch (e) {
          tableMessage = `业务表不可访问：${(e as Error).message}`
          mwarn(TAG, tableMessage)
        }
        return {
          ok: true,
          result: {
            ok: true,
            target: describe,
            serverVersion,
            tableOk,
            message: tableOk ? '连接成功，业务表可访问' : `连接成功，但${tableMessage}`
          }
        }
      } catch (e) {
        merror(TAG, '数据库连接失败:', e)
        return {
          ok: true,
          result: { ok: false, target: describe, serverVersion: '', tableOk: false, message: (e as Error).message }
        }
      } finally {
        if (conn) await conn.end().catch(() => undefined)
      }
    }
  )

  // ——— 步骤 3：导入清单 ———

  ipcMain.handle(FENXI_IPC.PICK_LIST_FILE, async (_event, params: unknown): Promise<string | null> => {
    const defaultPath = isObj(params) ? str(params.defaultPath) || undefined : undefined
    const result = await dialog.showOpenDialog({
      title: '选择清单文件',
      defaultPath,
      properties: ['openFile'],
      filters: [{ name: 'JSON 清单', extensions: ['json'] }, { name: '所有文件', extensions: ['*'] }]
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  ipcMain.handle(
    FENXI_IPC.PARSE_LIST,
    (_event, params: unknown): FenxiResult<{ result: FenxiParseResult }> => {
      try {
        const config = readConfig()
        const filePath = isObj(params) ? str(params.filePath) : ''
        const text = isObj(params) ? str(params.text) : ''
        let rawText = text
        let source = '粘贴的文本'
        if (filePath) {
          if (!existsSync(filePath)) return { ok: false, error: `文件不存在：${filePath}` }
          rawText = readFileSync(filePath, 'utf-8')
          source = basename(filePath)
        }
        if (!rawText.trim()) return { ok: false, error: '清单内容为空' }

        let raw: unknown
        try {
          raw = JSON.parse(rawText) as unknown
        } catch (e) {
          return { ok: false, error: `JSON 解析失败：${(e as Error).message}` }
        }
        const entries = parseList(raw, config.workDir)
        const invalid = entries.filter((e) => e.status === 'invalid' || e.status === 'reserved').length
        return {
          ok: true,
          result: {
            entries,
            total: entries.length,
            valid: entries.length - invalid,
            invalid,
            source
          }
        }
      } catch (e) {
        merror(TAG, '解析清单失败:', e)
        return { ok: false, error: `解析清单失败：${(e as Error).message}` }
      }
    }
  )

  ipcMain.handle(
    FENXI_IPC.CREATE_MATERIALS,
    (_event, params: unknown): FenxiResult<{
      result: FenxiCreateResult
      materials: FenxiMaterial[]
      lastDirs: string[]
    }> => {
      try {
        const config = readConfig()
        const rawEntries = isObj(params) && Array.isArray(params.entries) ? params.entries : []
        const force = isObj(params) ? bool(params.force) : false
        const entries: FenxiListEntry[] = rawEntries
          .filter(isObj)
          .map((item) => ({
            id: str(item.id),
            name: str(item.name),
            status: (['new', 'exists'].includes(str(item.status))
              ? str(item.status)
              : 'new') as FenxiListEntry['status'],
            message: str(item.message)
          }))
          .filter((entry) => entry.id && entry.name)

        const actionable = actionableEntries(entries)
        if (actionable.length === 0) return { ok: false, error: '没有可创建的条目' }

        const result = createMaterialDirs(config.workDir, actionable, force)
        // 记住这批目录（新建 + 已存在被跳过的，失败的不算），步骤 4 可以只加载它们
        const failedNames = new Set(result.failed.map((f) => f.name))
        const lastDirs = Array.from(new Set(actionable.map((e) => e.name))).filter(
          (name) => !failedNames.has(name)
        )
        writeConfig({ lastDirs })
        mlog(TAG, `创建素材目录：新建 ${result.created} / 跳过 ${result.skipped} / 失败 ${result.failed.length}`)
        return { ok: true, result, materials: scanMaterials(config.workDir), lastDirs }
      } catch (e) {
        merror(TAG, '创建素材目录失败:', e)
        return { ok: false, error: `创建素材目录失败：${(e as Error).message}` }
      }
    }
  )

  // ——— 步骤 4：req.json 编辑 ———

  /**
   * 只保留指定目录名的素材。
   * @param dirs 传了就按名字过滤（步骤 4 的「只看本次导入」），不传返回全部
   */
  function filterMaterials(materials: FenxiMaterial[], dirs: string[] | null): FenxiMaterial[] {
    if (!dirs || dirs.length === 0) return materials
    const wanted = new Set(dirs)
    return materials.filter((m) => wanted.has(m.dirName))
  }

  function dirsParamOf(params: unknown): string[] | null {
    if (!isObj(params) || !Array.isArray(params.dirs)) return null
    const dirs = params.dirs.filter((item): item is string => typeof item === 'string' && item !== '')
    return dirs.length > 0 ? dirs : null
  }

  ipcMain.handle(
    FENXI_IPC.LIST_MATERIALS,
    (_event, params: unknown): FenxiResult<{ materials: FenxiMaterial[]; lastDirs: string[] }> => {
      try {
        const config = readConfig()
        const materials = filterMaterials(scanMaterials(config.workDir), dirsParamOf(params))
        return { ok: true, materials, lastDirs: config.lastDirs }
      } catch (e) {
        merror(TAG, '列出素材目录失败:', e)
        return { ok: false, error: '列出素材目录失败' }
      }
    }
  )

  ipcMain.handle(
    FENXI_IPC.READ_REQ,
    (_event, params: unknown): FenxiResult<{ req: FenxiReqContent }> => {
      try {
        const config = readConfig()
        const dirName = isObj(params) ? str(params.dirName) : ''
        if (!dirName) return { ok: false, error: '缺少目录名' }
        const path = join(config.workDir, dirName, REQ_FILE)
        if (!existsSync(path)) return { ok: false, error: 'req.json 不存在' }
        const text = readFileSync(path, 'utf-8')
        let valid = true
        let message = ''
        try {
          JSON.parse(text)
        } catch (e) {
          valid = false
          message = `JSON 解析失败：${(e as Error).message}`
        }
        const stat = statSync(path)
        return {
          ok: true,
          req: { dirName, path, text, valid, message, updatedAt: stat.mtimeMs }
        }
      } catch (e) {
        merror(TAG, '读取 req.json 失败:', e)
        return { ok: false, error: `读取失败：${(e as Error).message}` }
      }
    }
  )

  ipcMain.handle(
    FENXI_IPC.SAVE_REQ,
    (_event, params: unknown): FenxiResult<{ materials: FenxiMaterial[]; lastDirs: string[] }> => {
      try {
        const config = readConfig()
        const dirName = isObj(params) ? str(params.dirName) : ''
        const text = isObj(params) ? str(params.text) : ''
        if (!dirName) return { ok: false, error: '缺少目录名' }
        try {
          JSON.parse(text)
        } catch (e) {
          return { ok: false, error: `JSON 不合法，未保存：${(e as Error).message}` }
        }
        const path = join(config.workDir, dirName, REQ_FILE)
        writeFileSync(path, text, 'utf-8')
        mlog(TAG, `已保存 ${path}`)
        const materials = filterMaterials(scanMaterials(config.workDir), dirsParamOf(params))
        return { ok: true, materials, lastDirs: config.lastDirs }
      } catch (e) {
        merror(TAG, '保存 req.json 失败:', e)
        return { ok: false, error: `保存失败：${(e as Error).message}` }
      }
    }
  )

  // ——— 步骤 5：汇总 ———

  ipcMain.handle(
    FENXI_IPC.SAVE_OUTPUT_CONFIG,
    (_event, params: unknown): FenxiResult<{ state: FenxiState; mapFileName: string }> => {
      try {
        const raw = isObj(params) ? str(params.mapFileName) : ''
        const mapFileName = normalizeMapFileName(raw)
        const config = writeConfig({ mapFileName })
        mlog(TAG, `汇总文件名已设置为 ${mapFileName}`)
        return { ok: true, state: buildState(config), mapFileName }
      } catch (e) {
        merror(TAG, '保存输出配置失败:', e)
        return { ok: false, error: `保存输出配置失败：${(e as Error).message}` }
      }
    }
  )

  ipcMain.handle(
    FENXI_IPC.SUMMARY_PREVIEW,
    async (_event): Promise<FenxiResult<{ rows: FenxiSummaryRow[] }>> => {
      const config = readConfig()
      const materials = scanMaterials(config.workDir)
      if (materials.length === 0) return { ok: false, error: '工作目录下还没有任何带 req.json 的素材目录' }

      const rows: FenxiSummaryRow[] = materials.map((material, index) => ({
        index: index + 1,
        dirName: material.dirName,
        queryParam: material.queryParam,
        resultName: NOT_FOUND,
        status: material.queryParam ? 'not_found' : 'bad_dir_name',
        candidates: [],
        outputFile: null,
        storyUid: 0,
        message: material.queryParam ? '' : '目录名取不到查询参数'
      }))

      const target = dbTargetOf(config)
      let conn: any = null
      try {
        conn = await connectDatabase(config)
        const cache = new Map<string, FenxiTaskRow[]>()
        for (const row of rows) {
          if (!row.queryParam) continue
          let found = cache.get(row.queryParam)
          if (!found) {
            found = await queryTasks(conn, target.database, row.queryParam)
            cache.set(row.queryParam, found)
          }
          if (found.length === 0) {
            row.status = 'not_found'
            row.message = '库里命中 0 条'
            continue
          }
          if (found.length === 1) {
            const chosen = found[0]
            const rawName = chosen[RESULT_NAME_COLUMN]
            if (rawName === undefined || rawName === null || String(rawName).trim() === '') {
              row.status = 'not_found'
              row.message = '命中行的 task_id 为空'
              continue
            }
            row.resultName = String(rawName).trim()
            row.status = 'ok'
            continue
          }
          row.status = 'multiple'
          row.candidates = found
          row.message = `命中 ${found.length} 条，请在下方选择`
        }
        return { ok: true, rows }
      } catch (e) {
        merror(TAG, '汇总预览失败:', e)
        return { ok: false, error: `汇总预览失败：${(e as Error).message}` }
      } finally {
        if (conn) await conn.end().catch(() => undefined)
      }
    }
  )

  ipcMain.handle(
    FENXI_IPC.SUMMARY_RUN,
    async (_event, params: unknown): Promise<FenxiResult<{ result: FenxiSummaryResult }>> => {
      const config = readConfig()
      const picks: FenxiSummaryPicks = isObj(params) && isObj(params.picks) ? (params.picks as FenxiSummaryPicks) : {}
      const materials = scanMaterials(config.workDir)
      if (materials.length === 0) return { ok: false, error: '工作目录下还没有任何带 req.json 的素材目录' }

      const rows: FenxiSummaryRow[] = materials.map((material, index) => ({
        index: index + 1,
        dirName: material.dirName,
        queryParam: material.queryParam,
        resultName: NOT_FOUND,
        status: material.queryParam ? 'not_found' : 'bad_dir_name',
        candidates: [],
        outputFile: null,
        storyUid: 0,
        message: material.queryParam ? '' : '目录名取不到查询参数'
      }))

      const target = dbTargetOf(config)
      let conn: any = null
      try {
        conn = await connectDatabase(config)
        const cache = new Map<string, FenxiTaskRow[]>()
        for (const row of rows) {
          if (!row.queryParam) continue
          let found = cache.get(row.queryParam)
          if (!found) {
            found = await queryTasks(conn, target.database, row.queryParam)
            cache.set(row.queryParam, found)
          }
          if (found.length === 0) {
            row.status = 'not_found'
            row.message = '库里命中 0 条'
            continue
          }
          let chosen: FenxiTaskRow | null = null
          if (found.length === 1) {
            chosen = found[0]
          } else {
            const pickedId = picks[row.queryParam] ?? ''
            if (pickedId === '') {
              row.status = 'skipped'
              row.message = `命中 ${found.length} 条，未选择（结果名 = ${NOT_FOUND}）`
              continue
            }
            chosen = found.find((item) => String(item.id) === String(pickedId)) ?? null
            if (!chosen) {
              row.status = 'multiple'
              row.message = `命中 ${found.length} 条，选择已失效，请重新选择`
              continue
            }
          }
          const rawName = chosen?.[RESULT_NAME_COLUMN]
          if (rawName === undefined || rawName === null || String(rawName).trim() === '') {
            row.status = 'not_found'
            row.message = '命中行的 task_id 为空'
            continue
          }
          row.resultName = String(rawName).trim()
          row.status = 'ok'
        }
      } catch (e) {
        merror(TAG, '汇总查询失败:', e)
        return { ok: false, error: `汇总查询失败：${(e as Error).message}` }
      } finally {
        if (conn) await conn.end().catch(() => undefined)
      }

      try {
        const result = outputSummary({
          workDir: config.workDir,
          rows,
          mapFileName: config.mapFileName
        })
        mlog(
          TAG,
          `汇总完成：输出 ${result.stats.ok} / 未找到 ${result.stats.notFound} / 待选 ${result.stats.multiple}，对照表 ${result.mapFile}`
        )
        return { ok: true, result }
      } catch (e) {
        merror(TAG, '汇总输出失败:', e)
        return { ok: false, error: `汇总输出失败：${(e as Error).message}` }
      }
    }
  )

  // ——— 清理目录 ———

  ipcMain.handle(
    FENXI_IPC.LIST_CLEAN_TARGETS,
    (): FenxiResult<{ targets: FenxiCleanTarget[]; workDir: string }> => {
      try {
        const config = readConfig()
        return { ok: true, targets: listCleanTargets(config.workDir), workDir: config.workDir }
      } catch (e) {
        merror(TAG, '列出可清理目录失败:', e)
        return { ok: false, error: `列出可清理目录失败：${(e as Error).message}` }
      }
    }
  )

  ipcMain.handle(
    FENXI_IPC.CLEAN_DIRS,
    (_event, params: unknown): FenxiResult<{ result: FenxiCleanResult; state: FenxiState }> => {
      try {
        const config = readConfig()
        const result = isObj(params) ? bool(params.result) : false
        const rawDirs = isObj(params) && Array.isArray(params.dirs) ? params.dirs : []
        const dirs = rawDirs.filter((item): item is string => typeof item === 'string' && item !== '')
        if (!result && dirs.length === 0) return { ok: false, error: '没有选中任何要清理的目录' }

        const cleaned = cleanDirectories(config.workDir, { result, dirs })
        // 清掉的目录从「本次导入」清单里剔除，否则步骤 4 的过滤会留下空壳
        const removed = new Set(cleaned.removed)
        const lastDirs = config.lastDirs.filter((name) => !removed.has(name))
        const nextConfig =
          lastDirs.length === config.lastDirs.length ? config : writeConfig({ lastDirs })
        mlog(
          TAG,
          `清理完成：删除 ${cleaned.removed.length} 个目录（${cleaned.removed.join('、') || '无'}），失败 ${cleaned.failed.length}`
        )
        return { ok: true, result: cleaned, state: buildState(nextConfig) }
      } catch (e) {
        merror(TAG, '清理目录失败:', e)
        return { ok: false, error: `清理目录失败：${(e as Error).message}` }
      }
    }
  )
}
