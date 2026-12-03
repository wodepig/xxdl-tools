/**
 * 快捷短语 —— 模板渲染层统一出口。
 *
 * 纯逻辑位于 shared/quick-phrase-template.ts（主进程渲染全局快捷键时也要用），
 * 渲染层入口 utils/quick-phrase-template.ts 补了依赖 navigator.clipboard 的上下文构建。
 * 这里做一层薄包装：页面与各弹窗统一从这里取，避免多处各自 import。
 */
import {
  buildTemplateContext,
  renderTemplate,
  hasClipboardPlaceholder,
  TEMPLATE_VARS
} from '../../utils/quick-phrase-template'
import type { TemplateContext } from '../../utils/quick-phrase-template'

export { buildTemplateContext, renderTemplate, hasClipboardPlaceholder, TEMPLATE_VARS }
export type { TemplateContext }

/** 构建上下文并渲染：一次拿到渲染文本与上下文（含 clipboardError），不写任何外部状态 */
export async function renderWithContext(
  template: string
): Promise<{ text: string; ctx: TemplateContext }> {
  const ctx = await buildTemplateContext(template)
  return { text: renderTemplate(template, ctx), ctx }
}
