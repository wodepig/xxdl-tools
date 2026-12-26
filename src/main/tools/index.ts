import { registerYingdaoStudyHandlers } from './yingdao-study'
import { registerWatermarkHandlers } from './watermark'
import { registerImageHostingHandlers } from './image-hosting'
import { registerJsonFormatterHandlers } from './json-formatter'
import { registerHarViewerHandlers } from './har-viewer'
import { registerFileRenameHandlers } from './file-rename'
import { registerImageWatermarkHandlers } from './image-watermark'
import { registerVideoWatermarkHandlers } from './video-watermark'
import { registerQuickPhraseHandlers } from './quick-phrase'
import { registerFenxiToolsHandlers } from './fenxi-tools'
import { registerJwtKeyHandlers } from './jwt-key'
import { mlog, logFilePath } from '../utils/logger'

/**
 * 注册所有工具的 IPC handler
 * 每个工具新增时，在这里添加对应的 register 调用
 */
export function registerToolHandlers(): void {
  mlog('startup', `工具 handler 注册开始，主进程日志输出到: ${logFilePath()}`)
  registerYingdaoStudyHandlers()
  registerWatermarkHandlers()
  registerImageHostingHandlers()
  registerJsonFormatterHandlers()
  registerHarViewerHandlers()
  registerFileRenameHandlers()
  registerImageWatermarkHandlers()
  registerVideoWatermarkHandlers()
  registerQuickPhraseHandlers()
  registerFenxiToolsHandlers()
  registerJwtKeyHandlers()
}
