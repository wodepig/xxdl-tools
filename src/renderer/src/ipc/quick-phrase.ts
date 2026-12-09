import { QUICK_PHRASE_IPC } from '../../../shared/types/quick-phrase'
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
  QuickPhrasePreviewImportParams,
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
import type { InvokeIpc } from './workbench'

/** 快捷短语批量管理 IPC 分组（24 个方法，从 client.ts 抽出，签名与 channel 不变） */
export function createQuickPhraseApi(invokeIpc: InvokeIpc) {
  return {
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
      params?: QuickPhrasePreviewImportParams
    ): Promise<
      QuickPhraseResult<{ preview: QuickPhraseImportPreview | null; canceled: boolean }>
    > => invokeIpc(QUICK_PHRASE_IPC.PREVIEW_IMPORT, params),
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
  }
}
