/**
 * 项目详情「动态」事件派生：从任务 / 提示词 / 资料 / 线索的时间戳生成只读时间线。
 * 动态 Tab 与右侧栏「最近动态」共用，避免两处各写一套。
 */
import type { ProjectTask, ProjectPrompt, ProjectAsset } from '../../../../../shared/types/project'
import type { ProjectLead } from '../../../../../shared/types/lead'

export type ActType = 'task' | 'prompt' | 'doc' | 'status' | 'lead'

export interface Act {
  id: string
  type: ActType
  text: string
  time: number
}

export const ACT_LABELS: Record<ActType, string> = {
  task: '任务',
  prompt: '提示词',
  doc: '资料',
  status: '状态',
  lead: '线索'
}

export const ACT_COLORS: Record<ActType, string> = {
  task: 'var(--ds-accent)',
  prompt: 'var(--pd-purple)',
  doc: 'var(--pd-sky)',
  status: 'var(--pd-amber)',
  lead: 'var(--pd-green)'
}

export function buildActivities(input: {
  tasks: ProjectTask[]
  prompts: ProjectPrompt[]
  assets: ProjectAsset[]
  leads: ProjectLead[]
  /** 最多返回多少条（默认不限） */
  limit?: number
}): Act[] {
  const out: Act[] = []
  for (const t of input.tasks) {
    out.push({ id: `t-${t.id}`, type: 'task', text: `新建任务「${t.title}」`, time: t.createdAt })
    if (t.status === 'completed') {
      out.push({ id: `ts-${t.id}`, type: 'status', text: `任务「${t.title}」已完成`, time: t.updatedAt })
    }
  }
  for (const p of input.prompts) {
    out.push({
      id: `p-${p.id}`,
      type: 'prompt',
      text: p.title ? `记录提示词「${p.title}」` : '记录一条提示词',
      time: p.createdAt
    })
    if (p.updatedAt > p.createdAt + 1000) {
      out.push({
        id: `pu-${p.id}`,
        type: 'prompt',
        text: p.title ? `更新提示词「${p.title}」` : '更新一条提示词',
        time: p.updatedAt
      })
    }
  }
  for (const a of input.assets) {
    out.push({ id: `a-${a.id}`, type: 'doc', text: `登记资料「${a.label}」`, time: a.createdAt })
  }
  for (const l of input.leads) {
    out.push({ id: `l-${l.id}`, type: 'lead', text: `记录线索「${l.title}」`, time: l.createdAt })
    if (l.status === 'converted' && l.convertedAt) {
      out.push({ id: `lc-${l.id}`, type: 'lead', text: `线索「${l.title}」已转为任务`, time: l.convertedAt })
    }
  }
  const sorted = out.sort((a, b) => b.time - a.time)
  return typeof input.limit === 'number' ? sorted.slice(0, input.limit) : sorted
}
