import type { AppSettings } from '../../../shared/types/settings'
import { SEENTAO_IPC } from '../../../shared/types/seentao-record'
import type { SeentaoRecord, DayRecords, SeentaoRecordConfig } from '../../../shared/types/seentao-record'
import type { HttpRequestParams, HttpResponse } from '../../../shared/types/yingdao-study'
import { WATERMARK_IPC } from '../../../shared/types/watermark'
import type {
  WatermarkPreset,
  FileInfo,
  ImageInfo,
  PreviewFileParams,
  WatermarkApplyParams as DocxWatermarkApplyParams
} from '../../../shared/types/watermark'
import { IMAGE_HOSTING_IPC } from '../../../shared/types/image-hosting'
import { FILE_RENAME_IPC } from '../../../shared/types/file-rename'
import type {
  RenameScanParams,
  RenameScanResult,
  RenameApplyParams,
  RenameApplyResult,
  FileRenameConfig
} from '../../../shared/types/file-rename'
import { IMAGE_WATERMARK_IPC } from '../../../shared/types/image-watermark'
import type {
  WatermarkScanParams,
  WatermarkScanResult,
  WatermarkPreviewParams,
  WatermarkApplyParams,
  WatermarkApplyResult,
  ImageWatermarkConfig
} from '../../../shared/types/image-watermark'
import type {
  ImageHostingConfig,
  OssConfig,
  ConnectionTestResult,
  UploadedImage,
  UploadResult,
  UploadParams
} from '../../../shared/types/image-hosting'
import { VIDEO_WATERMARK_IPC } from '../../../shared/types/video-watermark'
import type {
  FfmpegActionResult,
  FfmpegDownloadProgress,
  VideoApplyParams,
  VideoApplyResult,
  VideoPreviewParams,
  VideoPreviewResult,
  VideoScanParams,
  VideoScanResult,
  VideoWatermarkConfig
} from '../../../shared/types/video-watermark'
import type { ApplyProgress } from '../../../shared/types/output'
import { toPlain } from '../utils/plain'
import { QUICK_PHRASE_IPC } from '../../../shared/types/quick-phrase'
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
import type {
  QuickPhraseConfig,
  QuickPhraseConfigPatch,
  QuickPhraseInitState,
  QuickPhraseGroupSummary,
  QuickPhraseLoadedGroup,
  QuickPhraseMutation,
  QuickPhraseStatsDelta,
  QuickPhraseSearchResult,
  QuickPhraseImportPreview,
  QuickPhraseImportResultData,
  QuickPhraseExportResultData,
  QuickPhraseConflictStrategy,
  QuickPhraseExportScope,
  QuickPhraseExportFormat,
  QuickPhraseSelectDataDirParams,
  QuickPhraseGlobalSearchParams,
  QuickPhraseHotkeyListData,
  QuickPhraseSetHotkeyParams,
  QuickPhraseRemoveHotkeyParams,
  QuickPhraseToggleHotkeyParams,
  QuickPhraseResult,
  QuickPhraseOperationResult
} from '../../../shared/types/quick-phrase'

const ipc = window.electron.ipcRenderer

/**
 * IPC 统一出口：所有入参先过 toPlain 解包 Vue 响应式 Proxy。
 * 不解包会抛 "An object could not be cloned"（结构化克隆不支持 Proxy）。
 */
function invokeIpc<T = unknown>(channel: string, ...args: unknown[]): Promise<T> {
  return ipc.invoke(channel, ...args.map((a) => toPlain(a))) as Promise<T>
}

function sendIpc(channel: string, ...args: unknown[]): void {
  ipc.send(channel, ...args.map((a) => toPlain(a)))
}

export const ipcClient = {
  // 系统级
  minimize: (): void => {
    sendIpc('system:window-minimize')
  },
  maximize: (): void => {
    sendIpc('system:window-maximize')
  },
  close: (): void => {
    sendIpc('system:window-close')
  },

  // 配置管理
  getSettings: (): Promise<AppSettings> => invokeIpc('settings:get'),
  setSettings: (settings: Partial<AppSettings>): Promise<void> =>
    invokeIpc('settings:set', settings),

  // 数据目录
  getDataDir: (): Promise<string> => invokeIpc('storage:get-data-dir'),
  isDataDirConfigured: (): Promise<boolean> => invokeIpc('storage:is-data-configured'),
  chooseDataDir: (): Promise<string | null> => invokeIpc('storage:choose-data-dir'),

  // 工具数据存储
  getToolData: <T = Record<string, unknown>>(toolId: string): Promise<T> =>
    invokeIpc('data:get', toolId),
  setToolData: <T = Record<string, unknown>>(
    toolId: string,
    data: T
  ): Promise<void> => invokeIpc('data:set', toolId, data),
  deleteToolData: (toolId: string): Promise<void> =>
    invokeIpc('data:delete', toolId),

  // 清空所有工具数据
  clearAllToolData: (toolIds: string[]): Promise<void[]> =>
    Promise.all(toolIds.map((id) => invokeIpc<void>('data:delete', id))),

  // 新道云刷课记录
  seentaoRecord: {
    selectDirectory: (): Promise<string | null> =>
      invokeIpc(SEENTAO_IPC.SELECT_DIRECTORY),
    init: (storagePath: string): Promise<void> =>
      invokeIpc(SEENTAO_IPC.INIT, storagePath),
    getConfig: (storagePath: string): Promise<SeentaoRecordConfig | null> =>
      invokeIpc(SEENTAO_IPC.CONFIG, storagePath),
    list: (yearMonth: string): Promise<DayRecords[]> =>
      invokeIpc(SEENTAO_IPC.LIST, yearMonth),
    create: (
      yearMonth: string,
      record: Omit<SeentaoRecord, 'id' | 'createdAt'>
    ): Promise<SeentaoRecord> =>
      invokeIpc(SEENTAO_IPC.CREATE, yearMonth, record),
    get: (yearMonth: string, dateKey: string, recordId: string): Promise<SeentaoRecord | null> =>
      invokeIpc(SEENTAO_IPC.GET, yearMonth, dateKey, recordId),
    delete: (
      yearMonth: string,
      dateKey: string,
      recordId: string,
      imageFilenames: string[]
    ): Promise<void> =>
      invokeIpc(SEENTAO_IPC.DELETE, yearMonth, dateKey, recordId, imageFilenames),
    getImage: (yearMonth: string, filename: string): Promise<string | null> =>
      invokeIpc(SEENTAO_IPC.GET_IMAGE, yearMonth, filename),
    saveImage: (yearMonth: string, base64Data: string): Promise<string> =>
      invokeIpc(SEENTAO_IPC.SAVE_IMAGE, yearMonth, base64Data)
  },

  // 影刀学习时长
  sendHttpRequest: (params: HttpRequestParams): Promise<HttpResponse> =>
    invokeIpc('yingdao-study:send-request', params),

  // DOCX/PPT 水印添加
  watermark: {
    openFile: (): Promise<FileInfo | null> =>
      invokeIpc(WATERMARK_IPC.OPEN_FILE),
    extract: (filePath: string, fileType: 'docx' | 'pptx'): Promise<{ images: ImageInfo[]; tempDir: string } | null> =>
      invokeIpc(WATERMARK_IPC.EXTRACT, filePath, fileType),
    preview: (imageBase64: string, preset: WatermarkPreset): Promise<string> =>
      invokeIpc(WATERMARK_IPC.PREVIEW, imageBase64, preset),
    previewFile: (params: PreviewFileParams): Promise<{ original: string; watermarked: string } | null> =>
      invokeIpc(WATERMARK_IPC.PREVIEW_FILE, params),
    apply: (params: DocxWatermarkApplyParams): Promise<string | null> =>
      invokeIpc(WATERMARK_IPC.APPLY, params),
    saveTempImage: (base64: string): Promise<string> =>
      invokeIpc(WATERMARK_IPC.SAVE_TEMP_IMAGE, base64),
    getPresets: (): Promise<WatermarkPreset[]> =>
      invokeIpc(WATERMARK_IPC.GET_PRESETS),
    savePreset: (preset: WatermarkPreset): Promise<void> =>
      invokeIpc(WATERMARK_IPC.SAVE_PRESET, preset),
    deletePreset: (id: string): Promise<void> =>
      invokeIpc(WATERMARK_IPC.DELETE_PRESET, id),
    openFolder: (filePath: string): Promise<void> =>
      invokeIpc(WATERMARK_IPC.OPEN_FOLDER, filePath)
  },

  // 图床工具
  imageHosting: {
    getConfig: (): Promise<ImageHostingConfig | null> =>
      invokeIpc(IMAGE_HOSTING_IPC.GET_CONFIG),
    saveConfig: (config: ImageHostingConfig): Promise<void> =>
      invokeIpc(IMAGE_HOSTING_IPC.SAVE_CONFIG, config),
    testConnection: (oss: OssConfig): Promise<ConnectionTestResult> =>
      invokeIpc(IMAGE_HOSTING_IPC.TEST_CONNECTION, oss),
    upload: (params: UploadParams): Promise<UploadResult> =>
      invokeIpc(IMAGE_HOSTING_IPC.UPLOAD, params),
    list: (): Promise<UploadedImage[]> =>
      invokeIpc(IMAGE_HOSTING_IPC.LIST),
    delete: (key: string): Promise<void> =>
      invokeIpc(IMAGE_HOSTING_IPC.DELETE, key),
    download: (key: string): Promise<void> =>
      invokeIpc(IMAGE_HOSTING_IPC.DOWNLOAD, key),
    openUrl: (url: string): Promise<void> =>
      invokeIpc(IMAGE_HOSTING_IPC.OPEN_URL, url)
  },

  // JSON 格式化工具
  jsonFormatter: {
    saveFile: (
      params: {
        defaultName: string
        content: string
      }
    ): Promise<{ ok: boolean; canceled?: boolean; path?: string }> =>
      invokeIpc('json-formatter:save-file', params)
  },

  // HAR 查看工具
  harViewer: {
    openFiles: (): Promise<{ canceled: boolean; files?: { name: string; path: string; content: string }[] }> =>
      invokeIpc('har-viewer:open-files'),
    readFile: (filePath: string): Promise<string | null> =>
      invokeIpc('har-viewer:read-file', filePath),
    writeFile: (filePath: string, content: string): Promise<{ ok: boolean; error?: string }> =>
      invokeIpc('har-viewer:write-file', filePath, content)
  },

  // 文件批量重命名
  fileRename: {
    selectDir: (title?: string): Promise<string | null> =>
      invokeIpc(FILE_RENAME_IPC.SELECT_DIR, title),
    scan: (params: RenameScanParams): Promise<RenameScanResult> =>
      invokeIpc(FILE_RENAME_IPC.SCAN, params),
    apply: (params: RenameApplyParams): Promise<RenameApplyResult> =>
      invokeIpc(FILE_RENAME_IPC.APPLY, params),
    cancel: (): Promise<{ ok: boolean }> => invokeIpc(FILE_RENAME_IPC.CANCEL),
    openFolder: (path: string): Promise<void> =>
      invokeIpc(FILE_RENAME_IPC.OPEN_FOLDER, path),
    getConfig: (): Promise<FileRenameConfig> => invokeIpc(FILE_RENAME_IPC.GET_CONFIG),
    setConfig: (config: FileRenameConfig): Promise<{ ok: boolean }> =>
      invokeIpc(FILE_RENAME_IPC.SET_CONFIG, config),
    getLogPath: (): Promise<string> => invokeIpc(FILE_RENAME_IPC.GET_LOG_PATH)
  },

  // 批量图片加水印（预设复用 watermark.getPresets / savePreset / deletePreset）
  imageWatermark: {
    selectDir: (): Promise<string | null> => invokeIpc(IMAGE_WATERMARK_IPC.SELECT_DIR),
    selectOutputDir: (defaultPath?: string): Promise<string | null> =>
      invokeIpc(IMAGE_WATERMARK_IPC.SELECT_OUTPUT_DIR, defaultPath),
    scan: (params: WatermarkScanParams): Promise<WatermarkScanResult> =>
      invokeIpc(IMAGE_WATERMARK_IPC.SCAN, params),
    thumbnail: (params: { path: string; maxSize?: number }): Promise<string | null> =>
      invokeIpc(IMAGE_WATERMARK_IPC.THUMBNAIL, params),
    preview: (
      params: WatermarkPreviewParams
    ): Promise<{ original: string; watermarked: string } | null> =>
      invokeIpc(IMAGE_WATERMARK_IPC.PREVIEW, params),
    apply: (params: WatermarkApplyParams): Promise<WatermarkApplyResult> =>
      invokeIpc(IMAGE_WATERMARK_IPC.APPLY, params),
    cancel: (): Promise<{ ok: boolean }> => invokeIpc(IMAGE_WATERMARK_IPC.CANCEL),
    openFolder: (path: string): Promise<void> =>
      invokeIpc(IMAGE_WATERMARK_IPC.OPEN_FOLDER, path),
    getConfig: (): Promise<ImageWatermarkConfig> =>
      invokeIpc(IMAGE_WATERMARK_IPC.GET_CONFIG),
    setConfig: (config: ImageWatermarkConfig): Promise<{ ok: boolean }> =>
      invokeIpc(IMAGE_WATERMARK_IPC.SET_CONFIG, config)
  },

  // 批量视频加水印（预设复用 watermark.getPresets）
  videoWatermark: {
    selectDir: (): Promise<string | null> => invokeIpc(VIDEO_WATERMARK_IPC.SELECT_DIR),
    selectOutputDir: (defaultPath?: string): Promise<string | null> =>
      invokeIpc(VIDEO_WATERMARK_IPC.SELECT_OUTPUT_DIR, defaultPath),
    scan: (params: VideoScanParams): Promise<VideoScanResult> =>
      invokeIpc(VIDEO_WATERMARK_IPC.SCAN, params),
    preview: (params: VideoPreviewParams): Promise<VideoPreviewResult> =>
      invokeIpc(VIDEO_WATERMARK_IPC.PREVIEW, params),
    apply: (params: VideoApplyParams): Promise<VideoApplyResult> =>
      invokeIpc(VIDEO_WATERMARK_IPC.APPLY, params),
    cancel: (): Promise<{ ok: boolean }> => invokeIpc(VIDEO_WATERMARK_IPC.CANCEL),
    openFolder: (path: string): Promise<void> =>
      invokeIpc(VIDEO_WATERMARK_IPC.OPEN_FOLDER, path),
    getConfig: (): Promise<VideoWatermarkConfig> =>
      invokeIpc(VIDEO_WATERMARK_IPC.GET_CONFIG),
    setConfig: (config: VideoWatermarkConfig): Promise<{ ok: boolean }> =>
      invokeIpc(VIDEO_WATERMARK_IPC.SET_CONFIG, config),

    ffmpegStatus: (): Promise<FfmpegActionResult> =>
      invokeIpc(VIDEO_WATERMARK_IPC.FFMPEG_STATUS),
    ffmpegDownload: (): Promise<FfmpegActionResult> =>
      invokeIpc(VIDEO_WATERMARK_IPC.FFMPEG_DOWNLOAD),
    ffmpegCancelDownload: (): Promise<{ ok: boolean }> =>
      invokeIpc(VIDEO_WATERMARK_IPC.FFMPEG_CANCEL_DOWNLOAD),
    ffmpegSetPath: (path?: string): Promise<FfmpegActionResult> =>
      invokeIpc(VIDEO_WATERMARK_IPC.FFMPEG_SET_PATH, { path }),
    ffmpegDetectSystem: (): Promise<FfmpegActionResult> =>
      invokeIpc(VIDEO_WATERMARK_IPC.FFMPEG_DETECT_SYSTEM),
    ffmpegClear: (): Promise<FfmpegActionResult> =>
      invokeIpc(VIDEO_WATERMARK_IPC.FFMPEG_CLEAR),

    /** 批量进度（含单文件百分比） */
    onProgress: (callback: (p: ApplyProgress) => void): (() => void) =>
      ipc.on(VIDEO_WATERMARK_IPC.PROGRESS, (_event, p) => callback(p as ApplyProgress)),
    /** ffmpeg 下载进度 */
    onFfmpegProgress: (callback: (p: FfmpegDownloadProgress) => void): (() => void) =>
      ipc.on(VIDEO_WATERMARK_IPC.FFMPEG_PROGRESS, (_event, p) =>
        callback(p as FfmpegDownloadProgress)
      )
  },

  // 快捷短语批量管理
  quickPhrase: {
    getInitState: (): Promise<QuickPhraseResult<{ state: QuickPhraseInitState }>> =>
      invokeIpc(QUICK_PHRASE_IPC.GET_INIT_STATE),
    selectDataDir: (params?: QuickPhraseSelectDataDirParams): Promise<string | null> =>
      invokeIpc(QUICK_PHRASE_IPC.SELECT_DATA_DIR, params),
    initialize: (
      dataDir: string
    ): Promise<QuickPhraseResult<{ state: QuickPhraseInitState }>> =>
      invokeIpc(QUICK_PHRASE_IPC.INITIALIZE, { dataDir }),
    listGroups: (): Promise<
      QuickPhraseResult<{ groups: QuickPhraseGroupSummary[]; warnings: string[] }>
    > => invokeIpc(QUICK_PHRASE_IPC.LIST_GROUPS),
    createGroup: (name: string): Promise<QuickPhraseResult<{ group: QuickPhraseLoadedGroup }>> =>
      invokeIpc(QUICK_PHRASE_IPC.CREATE_GROUP, { name }),
    renameGroup: (
      groupId: string,
      name: string
    ): Promise<QuickPhraseResult<{ group: QuickPhraseLoadedGroup }>> =>
      invokeIpc(QUICK_PHRASE_IPC.RENAME_GROUP, { groupId, name }),
    deleteGroup: (groupId: string): Promise<QuickPhraseOperationResult> =>
      invokeIpc(QUICK_PHRASE_IPC.DELETE_GROUP, { groupId }),
    loadGroup: (groupId: string): Promise<QuickPhraseResult<QuickPhraseLoadedGroup>> =>
      invokeIpc(QUICK_PHRASE_IPC.LOAD_GROUP, { groupId }),
    saveGroup: (
      groupId: string,
      mutation: QuickPhraseMutation
    ): Promise<
      QuickPhraseResult<{ group: QuickPhraseLoadedGroup; affectedItemIds: string[] }>
    > => invokeIpc(QUICK_PHRASE_IPC.SAVE_GROUP, { groupId, mutation }),
    moveItems: (
      sourceGroupId: string,
      targetGroupId: string,
      itemIds: string[]
    ): Promise<
      QuickPhraseResult<{ source: QuickPhraseLoadedGroup; target: QuickPhraseLoadedGroup }>
    > => invokeIpc(QUICK_PHRASE_IPC.MOVE_ITEMS, { sourceGroupId, targetGroupId, itemIds }),
    reportStats: (
      deltas: QuickPhraseStatsDelta[]
    ): Promise<QuickPhraseResult<{ accepted: number }>> =>
      invokeIpc(QUICK_PHRASE_IPC.REPORT_STATS, { deltas }),
    globalSearch: (
      params: QuickPhraseGlobalSearchParams
    ): Promise<
      QuickPhraseResult<{
        query: string
        total: number
        truncated: boolean
        results: QuickPhraseSearchResult[]
      }>
    > => invokeIpc(QUICK_PHRASE_IPC.GLOBAL_SEARCH, params),
    previewImport: (
      defaultPath?: string
    ): Promise<
      QuickPhraseResult<{ preview: QuickPhraseImportPreview | null; canceled: boolean }>
    > => invokeIpc(QUICK_PHRASE_IPC.PREVIEW_IMPORT, { defaultPath }),
    importBackup: (
      token: string,
      strategy: QuickPhraseConflictStrategy
    ): Promise<QuickPhraseResult<QuickPhraseImportResultData>> =>
      invokeIpc(QUICK_PHRASE_IPC.IMPORT, { token, strategy }),
    exportBackup: (params: {
      scope: QuickPhraseExportScope
      format: QuickPhraseExportFormat
      groupId?: string
    }): Promise<QuickPhraseResult<QuickPhraseExportResultData>> =>
      invokeIpc(QUICK_PHRASE_IPC.EXPORT, params),
    openFolder: (): Promise<QuickPhraseOperationResult> =>
      invokeIpc(QUICK_PHRASE_IPC.OPEN_FOLDER),
    clearLibrary: (): Promise<QuickPhraseResult<{ deletedGroups: number }>> =>
      invokeIpc(QUICK_PHRASE_IPC.CLEAR_LIBRARY),
    getConfig: (): Promise<QuickPhraseConfig> => invokeIpc(QUICK_PHRASE_IPC.GET_CONFIG),
    setConfig: (patch: QuickPhraseConfigPatch): Promise<QuickPhraseOperationResult> =>
      invokeIpc(QUICK_PHRASE_IPC.SET_CONFIG, patch),

    listHotkeys: (): Promise<QuickPhraseResult<QuickPhraseHotkeyListData>> =>
      invokeIpc(QUICK_PHRASE_IPC.LIST_HOTKEYS),
    setHotkey: (
      params: QuickPhraseSetHotkeyParams
    ): Promise<QuickPhraseResult<{ accelerator: string; failed: string[] }>> =>
      invokeIpc(QUICK_PHRASE_IPC.SET_HOTKEY, params),
    removeHotkey: (
      params: QuickPhraseRemoveHotkeyParams
    ): Promise<QuickPhraseOperationResult> =>
      invokeIpc(QUICK_PHRASE_IPC.REMOVE_HOTKEY, params),
    toggleHotkey: (
      params: QuickPhraseToggleHotkeyParams
    ): Promise<QuickPhraseOperationResult> =>
      invokeIpc(QUICK_PHRASE_IPC.TOGGLE_HOTKEY, params)
  },

  // 分析云工具（素材目录 + req.json 编排）
  fenxiTools: {
    getState: (): Promise<FenxiResult<{ state: FenxiState }>> => invokeIpc(FENXI_IPC.GET_STATE),
    pickDir: (params?: { title?: string; defaultPath?: string }): Promise<string | null> =>
      invokeIpc(FENXI_IPC.PICK_DIR, params),
    setWorkDir: (workDir: string): Promise<FenxiResult<{ state: FenxiState }>> =>
      invokeIpc(FENXI_IPC.SET_WORK_DIR, { workDir }),
    openDir: (subPath?: string): Promise<FenxiResult> =>
      invokeIpc(FENXI_IPC.OPEN_DIR, { subPath }),
    setStep: (step: number): Promise<FenxiResult> => invokeIpc(FENXI_IPC.SET_STEP, { step }),

    getEnv: (): Promise<FenxiResult<{ env: FenxiEnvInfo }>> => invokeIpc(FENXI_IPC.GET_ENV),
    saveEnv: (values: FenxiDbConfig): Promise<FenxiResult<{ env: FenxiEnvInfo; state: FenxiState }>> =>
      invokeIpc(FENXI_IPC.SAVE_ENV, values),

    driverStatus: (): Promise<FenxiResult<{ driver: FenxiDriverStatus; state: FenxiState }>> =>
      invokeIpc(FENXI_IPC.DRIVER_STATUS),
    driverDownload: (
      params: FenxiDriverDownloadParams
    ): Promise<FenxiResult<{ driver: FenxiDriverStatus; packages: number }>> =>
      invokeIpc(FENXI_IPC.DRIVER_DOWNLOAD, params),
    driverSetDir: (dir: string): Promise<FenxiResult<{ driver: FenxiDriverStatus; state: FenxiState }>> =>
      invokeIpc(FENXI_IPC.DRIVER_SET_DIR, { dir }),
    testConnection: (): Promise<FenxiResult<{ result: FenxiConnectionResult }>> =>
      invokeIpc(FENXI_IPC.TEST_CONNECTION),

    pickListFile: (defaultPath?: string): Promise<string | null> =>
      invokeIpc(FENXI_IPC.PICK_LIST_FILE, { defaultPath }),
    parseList: (params: { filePath?: string; text?: string }): Promise<FenxiResult<{ result: FenxiParseResult }>> =>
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
  },

  // 通用 IPC 调用（供高级使用）
  invoke: <T = unknown>(channel: string, ...args: unknown[]): Promise<T> =>
    invokeIpc(channel, ...args),
  send: (channel: string, ...args: unknown[]): void => {
    sendIpc(channel, ...args)
  },
  /** 注册监听，返回取消函数（调用方需在卸载时清理，避免重复注册） */
  on: (channel: string, callback: (...args: unknown[]) => void): (() => void) => {
    return ipc.on(channel, callback)
  },

  // 自动更新
  checkForUpdates: (): Promise<void> => invokeIpc('update:check'),
  downloadUpdate: (): Promise<{ ok: boolean; message?: string } | undefined> =>
    invokeIpc('update:download'),
  quitAndInstall: (): Promise<void> => invokeIpc('update:quit-and-install'),

  // 更新状态事件监听
  onUpdateChecking: (callback: () => void): void => {
    ipc.on('update:checking', callback)
  },
  onUpdateAvailable: (callback: (info: { version: string }) => void): void => {
    ipc.on('update:available', (_event, info) => callback(info))
  },
  onUpdateNotAvailable: (callback: () => void): void => {
    ipc.on('update:not-available', callback)
  },
  onUpdateError: (callback: (info: { message: string }) => void): void => {
    ipc.on('update:error', (_event, info) => callback(info))
  },
  onUpdateDownloadProgress: (callback: (progress: { percent: number }) => void): void => {
    ipc.on('update:download-progress', (_event, progress) => callback(progress))
  },
  onUpdateDownloaded: (callback: (info: { version: string }) => void): void => {
    ipc.on('update:downloaded', (_event, info) => callback(info))
  }
}
