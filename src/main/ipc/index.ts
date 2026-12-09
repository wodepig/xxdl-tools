import { registerSystemHandlers } from './system'
import { registerSettingsHandlers } from './settings'
import { registerDataHandlers } from './data'
import { registerToolHandlers } from '../tools'
import { registerWorkbenchHandlers } from './workbench'
import { registerWorkbenchMenuHandlers } from './workbench-menu'
import { registerProjectHandlers } from './project'
import { registerTodoHandlers } from './todo'
import { registerLeadHandlers } from './lead'
import { registerDashboardHandlers } from './dashboard'
import { registerSearchHandlers } from './search'
import { registerBackupHandlers } from './backup'
import { registerUpdaterHandlers } from './updater'

export function registerAllIpcHandlers(): void {
  registerSystemHandlers()
  registerSettingsHandlers()
  registerDataHandlers()
  registerToolHandlers()
  registerWorkbenchHandlers()
  registerWorkbenchMenuHandlers()
  registerProjectHandlers()
  registerTodoHandlers()
  registerLeadHandlers()
  registerDashboardHandlers()
  registerSearchHandlers()
  registerBackupHandlers()
  registerUpdaterHandlers()
}
