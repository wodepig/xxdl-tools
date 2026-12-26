import { promptAssetOriginalText, type PromptAssetLookup } from '../../../shared/promptAssetRefs'

/**
 * 把富文本 DOM 片段还原为逻辑文本：命中的资料引用取完整当前原文，
 * 失效引用保留特殊格式；其余文字按浏览器选区的原样文本输出。
 */
export function resolvedTextFromFragment(
  fragment: DocumentFragment,
  lookup: PromptAssetLookup
): string {
  const tokens = Array.from(fragment.querySelectorAll<HTMLElement>('[data-prompt-asset-id]'))
  for (const token of tokens) {
    const id = token.dataset.promptAssetId ?? ''
    const asset = lookup.get(id)
    const original = asset ? promptAssetOriginalText(asset) : `{{asset:${id}}}`
    token.replaceWith(document.createTextNode(original))
  }
  return fragment.textContent ?? ''
}

/**
 * DOM Range 落在引用标签文字内部时，cloneContents 不会带上祖先节点。
 * 先把与选区相交的引用边界扩到整个标签，确保只选到标签一部分时仍按完整引用处理。
 */
function cloneRangeExpandedToRefs(range: Range): DocumentFragment {
  const expanded = range.cloneRange()
  const tokens = Array.from(document.querySelectorAll<HTMLElement>('[data-prompt-asset-id]'))
  for (const token of tokens) {
    let intersects = false
    try {
      intersects = expanded.intersectsNode(token)
    } catch {
      intersects = false
    }
    if (!intersects) continue
    const startInside = token.contains(range.startContainer)
    const endInside = token.contains(range.endContainer)
    if (startInside) expanded.setStartBefore(token)
    if (endInside) expanded.setEndAfter(token)
  }
  return expanded.cloneContents()
}

/** 划线引用/收藏使用：从实际 DOM 选区取得展开后的完整资料原文。 */
export function resolvedPromptRangeText(range: Range, lookup: PromptAssetLookup): string {
  return resolvedTextFromFragment(cloneRangeExpandedToRefs(range), lookup)
}

/**
 * 复制事件只改写包含资料引用节点的提示词选区；普通选区不拦截。
 * 返回展开后的纯文本，未命中引用时返回 null。
 */
export function resolvedPromptCopySelection(
  event: ClipboardEvent,
  lookup: PromptAssetLookup
): string | null {
  const origin = event.target as Element | null
  if (origin?.closest?.('.cm-editor, .prompt-asset-popover')) return null
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null
  const fragment = cloneRangeExpandedToRefs(selection.getRangeAt(0))
  if (!fragment.querySelector('[data-prompt-asset-id]')) return null
  return resolvedTextFromFragment(fragment, lookup)
}
