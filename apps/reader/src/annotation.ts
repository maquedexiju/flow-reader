export type AnnotationType = keyof typeof typeMap

export const typeMap = {
  highlight: {
    style: 'backgroundColor',
    class: 'rounded',
  },
  note: {
    style: 'borderLeft',
    class: 'border-l-4',
  },
  'free-note': {
    style: 'backgroundColor',
    class: 'rounded',
  },
  // underline: {
  //   style: 'border-bottom-color',
  //   class: 'border-b-2',
  // },
}

export type AnnotationColor = keyof typeof colorMap

// "dark color + low opacity" is clearer than "light color + high opacity"
// 提高透明度让高亮在明暗模式下都更清晰，同时保持柔和不刺眼
export const colorMap = {
  yellow: 'rgba(234, 179, 8, 0.35)',
  red: 'rgba(239, 68, 68, 0.30)',
  green: 'rgba(34, 197, 94, 0.30)',
  blue: 'rgba(59, 130, 246, 0.30)',
  gray: 'rgba(156, 163, 175, 0.30)',
}

export interface Annotation {
  id: string
  bookId: string
  cfi?: string  // free-note 不需要精确位置
  href?: string  // free-note 关联章节
  spine: {
    index: number
    title: string
    path?: string[]  // 只保存字符串路径，避免复杂对象
  }
  createAt: number
  updatedAt: number
  type: AnnotationType
  color: AnnotationColor
  notes?: string
  text: string
  percent?: number  // 阅读进度百分比（可选，用于笔记定位）
}
