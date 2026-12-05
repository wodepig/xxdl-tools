import { FENXI_IPC } from '../../../shared/types/fenxi-tools'
import type {
  FenxiCleanParams,
  FenxiCleanResult,
  FenxiCleanTarget,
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
  FenxiSummaryOverrides,
  FenxiSummaryResult,
  FenxiSummaryRow
} from '../../../shared/types/fenxi-tools'
import type { InvokeIpc } from './workbench'

/** 分析云工具 IPC 分组（素材目录 + req.json 编排，从 client.ts 抽出，签名与 channel 不变） */
export function createFenxiApi(invokeIpc: InvokeIpc) {
  return {
    getState: (): Promise<FenxiResult<{ state: FenxiState }>> => invokeIpc(FENXI_IPC.GET_STATE),
    pickDir: (params?: { title?: string; defaultPath?: string }): Promise<string | null> =>
      invokeIpc(FENXI_IPC.PICK_DIR, params),
    setWorkDir: (workDir: string): Promise<FenxiResult<{ state: FenxiState }>> =>
      invokeIpc(FENXI_IPC.SET_WORK_DIR, { workDir }),
    openDir: (subPath?: string): Promise<FenxiResult> =>
      invokeIpc(FENXI_IPC.OPEN_DIR, { subPath }),
    setStep: (step: number): Promise<FenxiResult> => invokeIpc(FENXI_IPC.SET_STEP, { step }),

    getEnv: (): Promise<FenxiResult<{ env: FenxiEnvInfo }>> => invokeIpc(FENXI_IPC.GET_ENV),
    saveEnv: (
      values: FenxiDbConfig
    ): Promise<FenxiResult<{ env: FenxiEnvInfo; state: FenxiState }>> =>
      invokeIpc(FENXI_IPC.SAVE_ENV, values),

    driverStatus: (): Promise<FenxiResult<{ driver: FenxiDriverStatus; state: FenxiState }>> =>
      invokeIpc(FENXI_IPC.DRIVER_STATUS),
    driverDownload: (
      params: FenxiDriverDownloadParams
    ): Promise<FenxiResult<{ driver: FenxiDriverStatus; packages: number }>> =>
      invokeIpc(FENXI_IPC.DRIVER_DOWNLOAD, params),
    driverSetDir: (
      dir: string
    ): Promise<FenxiResult<{ driver: FenxiDriverStatus; state: FenxiState }>> =>
      invokeIpc(FENXI_IPC.DRIVER_SET_DIR, { dir }),
    testConnection: (): Promise<FenxiResult<{ result: FenxiConnectionResult }>> =>
      invokeIpc(FENXI_IPC.TEST_CONNECTION),

    pickListFile: (defaultPath?: string): Promise<string | null> =>
      invokeIpc(FENXI_IPC.PICK_LIST_FILE, { defaultPath }),
    parseList: (params: {
      filePath?: string
      text?: string
    }): Promise<FenxiResult<{ result: FenxiParseResult }>> =>
      invokeIpc(FENXI_IPC.PARSE_LIST, params),
    createMaterials: (
      entries: FenxiListEntry[],
      force: boolean
    ): Promise<
      FenxiResult<{ result: FenxiCreateResult; materials: FenxiMaterial[]; lastDirs: string[] }>
    > => invokeIpc(FENXI_IPC.CREATE_MATERIALS, { entries, force }),

    listMaterials: (
      dirs?: string[]
    ): Promise<FenxiResult<{ materials: FenxiMaterial[]; lastDirs: string[] }>> =>
      invokeIpc(FENXI_IPC.LIST_MATERIALS, { dirs }),
    readReq: (dirName: string): Promise<FenxiResult<{ req: FenxiReqContent }>> =>
      invokeIpc(FENXI_IPC.READ_REQ, { dirName }),
    saveReq: (
      dirName: string,
      text: string,
      dirs?: string[]
    ): Promise<FenxiResult<{ materials: FenxiMaterial[]; lastDirs: string[] }>> =>
      invokeIpc(FENXI_IPC.SAVE_REQ, { dirName, text, dirs }),

    removeFromList: (
      names: string[],
      dirs?: string[]
    ): Promise<FenxiResult<{ materials: FenxiMaterial[]; lastDirs: string[] }>> =>
      invokeIpc(FENXI_IPC.REMOVE_FROM_LIST, { names, dirs }),

    saveOutputConfig: (
      mapFileName: string
    ): Promise<FenxiResult<{ state: FenxiState; mapFileName: string }>> =>
      invokeIpc(FENXI_IPC.SAVE_OUTPUT_CONFIG, { mapFileName }),

    summaryPreview: (params: {
      dirs?: string[]
      overrides?: FenxiSummaryOverrides
      only?: string[]
    }): Promise<FenxiResult<{ rows: FenxiSummaryRow[] }>> =>
      invokeIpc(FENXI_IPC.SUMMARY_PREVIEW, params),
    summaryRun: (params: {
      dirs?: string[]
      overrides?: FenxiSummaryOverrides
    }): Promise<FenxiResult<{ result: FenxiSummaryResult }>> =>
      invokeIpc(FENXI_IPC.SUMMARY_RUN, params),

    listCleanTargets: (): Promise<FenxiResult<{ targets: FenxiCleanTarget[]; workDir: string }>> =>
      invokeIpc(FENXI_IPC.LIST_CLEAN_TARGETS),
    cleanDirs: (
      params: FenxiCleanParams
    ): Promise<FenxiResult<{ result: FenxiCleanResult; state: FenxiState }>> =>
      invokeIpc(FENXI_IPC.CLEAN_DIRS, params)
  }
}
