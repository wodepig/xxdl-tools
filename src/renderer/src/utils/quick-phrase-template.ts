/**
 * 快捷短语变量占位符 —— 渲染层入口。
 *
 * 纯逻辑（变量表 / 模板渲染）已下沉到 shared/quick-phrase-template.ts，
 * 因为全局快捷键触发时是主进程在渲染，两层必须完全一致的替换结果。
 * 这里只补一个依赖 navigator.clipboard 的上下文构建。
 */

import { hasClipboardPlaceholder } from '../../../shared/quick-phrase-template'

export {
  TEMPLATE_VARS,
  hasClipboardPlaceholder,
  renderTemplate
} from '../../../shared/quick-phrase-template'
export type {
  TemplateVarDef,
  TemplateRenderContext
} from '../../../shared/quick-phrase-template'

import type { TemplateRenderContext } from '../../../shared/quick-phrase-template'

export interface TemplateContext extends TemplateRenderContext {
  /** 读剪贴板失败时置位，由调用方提示用户 */
  clipboardError?: string
}

/** 构建渲染上下文；只有模板含 {clipboard} 时才去读剪贴板 */
export async function buildTemplateContext(template: string): Promise<TemplateContext> {
  const ctx: TemplateContext = { now: new Date(), clipboard: '' }
  if (!hasClipboardPlaceholder(template)) return ctx
  try {
    ctx.clipboard = await navigator.clipboard.readText()
  } catch {
    // 读失败不能静默置空，保留占位符并提示
    ctx.clipboard = '{clipboard}'
    ctx.clipboardError = '无法读取剪贴板，{clipboard} 未替换'
  }
  return ctx
}
