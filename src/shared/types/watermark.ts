/** 水印预设 */

/** 预设内的一组水印内容（多组之间只有内容不同，视觉参数统一跟随预设） */
export interface WatermarkPresetItem {
  type: 'text' | 'image'
  /** text: 文字原文；image: 纯 base64（不带 data: 前缀，与 content 约定一致） */
  content: string
}

/** 水印预设 */
export interface WatermarkPreset {
  id: string
  name: string
  /** 首项类型的镜像（老代码只读这里，写入时由 finalizeWatermarkPreset 同步） */
  type: 'text' | 'image'
  /** 首项内容的镜像（同上） */
  content: string
  opacity: number
  position: 'center' | 'tile' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
  rotation: number
  fontSize?: number
  color?: string
  scale?: number
  tileGapX?: number // 平铺水平间距(px)
  tileGapY?: number // 平铺垂直间距(px)
  /**
   * 多组内容。缺省或为空数组时退化为 `[{ type, content }]`，老预设无需迁移。
   * 只有 position === 'tile' 时才会逐行循环绘制，其它位置只用第 1 组。
   */
  items?: WatermarkPresetItem[]
}

/** 文字项预渲染贴图；index 对应 items 下标 */
export interface WatermarkTextImageRef {
  index: number
  path: string
}

/** 图片信息 */
export interface ImageInfo {
  filename: string
  path: string
  size: number
  preview: string
}

/** 文件信息 */
export interface FileInfo {
  path: string
  type: 'docx' | 'pptx'
  name: string
}

/** 水印应用参数（DOCX/PPT） */
export interface WatermarkApplyParams {
  filePath: string
  fileType: 'docx' | 'pptx'
  imageFilenames: string[]
  presetId: string
  outputPath?: string
  /** 旧字段：等价于 items[0] 的预渲染图，保留兼容 */
  textAsImagePath?: string
  /** 文字项预渲染图（按 items 下标），多组时使用 */
  textImages?: WatermarkTextImageRef[]
}

/** 提取结果 */
export interface ExtractResult {
  tempDir: string
  images: ImageInfo[]
  mediaDir: string
}

/** 编辑器预览用的一组内容（已落盘或已内联） */
export interface PreviewWatermarkItem {
  type: 'text' | 'image'
  /** text 项：预渲染 PNG 的临时路径 */
  imagePath?: string
  /** image 项：纯 base64 */
  content?: string
}

/** 水印预览参数（编辑器临时预览用） */
export interface PreviewFileParams {
  imagePath: string
  preset: {
    name: string
    opacity: number
    position: string
    rotation: number
    fontSize?: number
    color?: string
    scale?: number
    tileGapX?: number // 平铺水平间距
    tileGapY?: number // 平铺垂直间距
    /** 多组内容；非空时按序逐行循环绘制 */
    items?: PreviewWatermarkItem[]
    /* —— 以下字段仅无 items 的旧调用回退时使用 —— */
    type?: 'text' | 'image'
    content?: string // 文字水印内容（文字类型）
    watermarkImagePath?: string // 图片水印文件路径（图片类型）
  }
}

/** IPC 通道常量 */
export const WATERMARK_IPC = {
  OPEN_FILE: 'watermark:open-file',
  EXTRACT: 'watermark:extract',
  LIST_IMAGES: 'watermark:list-images',
  PREVIEW: 'watermark:preview',
  PREVIEW_FILE: 'watermark:preview-file',
  APPLY: 'watermark:apply',
  SAVE_TEMP_IMAGE: 'watermark:save-temp-image',
  GET_PRESETS: 'watermark:get-presets',
  SAVE_PRESET: 'watermark:save-preset',
  DELETE_PRESET: 'watermark:delete-preset',
  OPEN_FOLDER: 'watermark:open-folder'
} as const
