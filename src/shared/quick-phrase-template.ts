/**
 * 快捷短语变量占位符 —— 主进程与渲染层共用的纯函数部分。
 *
 * 之所以要能跑在主进程：全局快捷键触发时渲染层没有焦点，
 * navigator.clipboard 不可用，必须由主进程渲染并写入系统剪贴板。
 * 所以这里只放不依赖 DOM / Electron 的纯逻辑，剪贴板读取由各层自己实现。
 */

export interface TemplateVarDef {
  token: string
  label: string
}

/** 可插入的变量清单（顺序即 UI 展示顺序） */
export const TEMPLATE_VARS: TemplateVarDef[] = [
  { token: '{date}', label: '日期' },
  { token: '{time}', label: '时间' },
  { token: '{datetime}', label: '日期时间' },
  { token: '{year}', label: '年' },
  { token: '{month}', label: '月' },
  { token: '{day}', label: '日' },
  { token: '{weekday}', label: '星期' },
  { token: '{clipboard}', label: '剪贴板' },
  { token: '{nl}', label: '换行' }
]

/** 模板渲染所需的上下文（不含读取方式，各层自行构建） */
export interface TemplateRenderContext {
  now: Date
  clipboard: string
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

/** 模板里是否用到剪贴板（决定是否要申请读剪贴板） */
export function hasClipboardPlaceholder(template: string): boolean {
  return template.includes('{clipboard}')
}

/**
 * 渲染模板。未知占位符原样保留。
 * 注意替换顺序：长 token 必须在短 token 之前命中，否则 {date} 会被 {day} 之类的规则抢先。
 */
export function renderTemplate(template: string, ctx: TemplateRenderContext): string {
  const d = ctx.now
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  const values: Record<string, string> = {
    date,
    time,
    datetime: `${date} ${time}`,
    year: String(d.getFullYear()),
    month: pad(d.getMonth() + 1),
    day: pad(d.getDate()),
    weekday: `星期${WEEKDAYS[d.getDay()]}`,
    clipboard: ctx.clipboard,
    nl: '\n'
  }
  return template.replace(
    /\{(datetime|clipboard|weekday|date|time|year|month|day|nl)\}/g,
    (_match, key: string) => values[key] ?? _match
  )
}
