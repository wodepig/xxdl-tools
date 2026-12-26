import { reactive } from 'vue'

export interface PromptAssetPopoverAnchor {
  left: number
  top: number
  right: number
  bottom: number
}

const state = reactive<{
  assetId: string | null
  anchor: PromptAssetPopoverAnchor
}>({
  assetId: null,
  anchor: { left: 0, top: 0, right: 0, bottom: 0 }
})

export function openPromptAssetPopover(id: string, anchor: PromptAssetPopoverAnchor): void {
  state.assetId = id
  // DOMRect 的几何属性在原型上；逐项读取，不能用 Object.assign 复制为空。
  state.anchor.left = anchor.left
  state.anchor.top = anchor.top
  state.anchor.right = anchor.right
  state.anchor.bottom = anchor.bottom
}

export function closePromptAssetPopover(): void {
  state.assetId = null
}

export function usePromptAssetPopover(): {
  state: typeof state
  open: typeof openPromptAssetPopover
  close: typeof closePromptAssetPopover
} {
  return { state, open: openPromptAssetPopover, close: closePromptAssetPopover }
}
