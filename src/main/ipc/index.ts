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
  registerUpdaterHandlers()
}
