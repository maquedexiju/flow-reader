# 跨页标注功能设计

## 1. 功能概述

跨页标注（Across-Page Annotation）允许用户在 EPUB 阅读器中进行跨页面的文本选择。当用户选区到达当前页面末尾时，系统自动翻页，使用户能够继续选择下一页的内容，最终形成一个跨越多页的完整选区。

**参考实现**: https://github.com/johnfactotum/epubjs-tips#select-across-pages-when-using-paginated-layout

## 2. 核心原理

### 2.1 简化方案设计

参考 epubjs-tips 的实现，采用**基于 CFI 比较的自动翻页**方案：

```
用户选择文本
    ↓
rendition.on('selected') 事件触发
    ↓
获取选区的 CFI 范围
    ↓
比较：选区终点 CFI vs 当前页结束 CFI
    ↓
如果选区终点 >= 当前页结束位置
    ↓
自动调用 rendition.next() 翻页
    ↓
保留原有选区，用户继续选择
    ↓
重复上述过程，直到用户松开
```

### 2.2 关键技术点

1. **CFI (Canonical Fragment Identifier)**: EPUB 的标准位置标识符
2. **CFI.compare()**: 比较两个 CFI 的位置关系
3. **CFI.collapse()**: 将范围 CFI 折叠为单点，用于比较
4. **debounce**: 防止翻页函数被频繁调用

## 3. 实现方案

### 3.1 核心代码

```typescript
import { debounce } from '@github/mini-throttle/decorators'
import { EpubCFI } from '@flow/epubjs'

// 在 BookTab 类中添加跨页选择支持
export class BookTab extends BaseTab {
  // 存储跨页选区的 CFI 范围
  private acrossPageCfiRange: { start: string; end: string } | null = null

  setupAcrossPageSelection() {
    if (!this.rendition) return

    // 监听选区事件
    this.rendition.on('selected', debounce((cfiRange: string) => {
      this.handleSelected(cfiRange)
    }, 300)) // 使用较短的延迟，保证响应性
  }

  private handleSelected(cfiRange: string) {
    // 创建 CFI 对象并折叠为起点
    const selCfi = new EpubCFI(cfiRange)
    selCfi.collapse()

    // 获取当前页面结束位置的 CFI
    const locationEndCfi = this.rendition?.location?.end?.cfi
    if (!locationEndCfi) return

    // 比较选区终点和当前页结束位置
    // compare 返回值：-1 = selCfi 在前，0 = 相等，1 = selCfi 在后
    const compare = EpubCFI.compare(selCfi, new EpubCFI(locationEndCfi))

    // 如果选区已经到达或超过当前页末尾，自动翻页
    if (compare >= 0) {
      // 保存跨页选区的起点（如果是第一次翻页）
      if (!this.acrossPageCfiRange) {
        this.acrossPageCfiRange = {
          start: cfiRange.split(',')[0], // 获取范围的起点部分
          end: cfiRange
        }
      } else {
        // 更新终点
        this.acrossPageCfiRange.end = cfiRange
      }

      // 翻页
      this.next()
    }
  }

  // 获取完整的跨页选区文本
  async getAcrossPageSelectionText(): Promise<string> {
    if (!this.acrossPageCfiRange) return ''

    const contents = this.rendition?.getContents()
    if (!contents) return ''

    // 从每个 view 中获取文本并拼接
    // TODO: 需要根据 cfi 范围从对应的 section 中提取文本
    return ''
  }

  // 清除跨页选区状态
  clearAcrossPageSelection() {
    this.acrossPageCfiRange = null
  }
}
```

### 3.2 debounce 实现

项目中已在使用 `@github/mini-throttle`，可以直接导入函数版本：

```typescript
// apps/reader/src/hooks/useAcrossPageSelection.ts
import { debounce } from '@github/mini-throttle'

const debounce = (f: Function, wait: number, immediate?: boolean) => {
  let timeout: number | undefined

  return (...args: any[]) => {
    const later = () => {
      timeout = undefined
      return f(...args)
    }

    const callNow = immediate && timeout === undefined
    clearTimeout(timeout)
    timeout = setTimeout(later, wait)

    if (callNow) f(...args)
  }
}
```

### 3.3 CFI Range 处理

```typescript
// 解析跨页 CFI 范围
interface AcrossPageCfiRange {
  start: string  // 起始 CFI，如：epubcfi(/6/4!/4/2/1:0)
  end: string    // 结束 CFI，如：epubcfi(/6/8!/4/6/3:15)
  sections: number[] // 涉及的章节索引
}

// 从完整 CFI range 字符串中提取起点
function parseCfiRangeStart(cfiRange: string): string {
  // CFI range 格式：epubcfi(base,start,end)
  const match = cfiRange.match(/epubcfi\((.+?),(.+?),(.+?)\)/)
  if (match) {
    const base = match[1]
    const start = match[2]
    return `epubcfi(${base}!,${start})`
  }
  return cfiRange.split(',')[0]
}

// 获取 CFI range 涉及的章节索引
function getSectionIndices(cfiRange: string): number[] {
  const cfi = new EpubCFI(cfiRange)
  const indices = [cfi.spinePos]

  if (cfi.range && cfi.end) {
    // 如果终点在不同章节，也需要加入
    // 需要解析 end CFI 的 spinePos
    // 这可能需要扩展 EpubCFI 类
  }

  return indices
}
```

## 4. 与现有系统集成

### 4.1 在 Reader.tsx 中初始化

```typescript
// apps/reader/src/components/Reader.tsx

function BookPane({ tab, onMouseDown, onFreeNoteClick }: BookPaneProps) {
  const { iframe, rendition, rendered, container } = useSnapshot(tab)

  // 初始化跨页选择功能
  useEffect(() => {
    if (rendered && rendition) {
      tab.setupAcrossPageSelection()
    }
  }, [rendered, rendition, tab])

  // 监听 relocated 事件，清除跨页选区状态
  useEffect(() => {
    if (!rendition) return

    const handleRelocated = () => {
      // 翻页后如果不是跨页选择模式，清除状态
      // TODO: 需要判断是否是跨页选择导致的翻页
    }

    rendition.on('relocated', handleRelocated)
    return () => {
      rendition.off('relocated', handleRelocated)
    }
  }, [rendition])

  // ... 其余现有代码
}
```

### 4.2 在 BookTab 模型中的扩展

```typescript
// apps/reader/src/models/reader.ts

export class BookTab extends BaseTab {
  // ... 现有属性 ...

  // 跨页选择相关属性
  acrossPageCfiRange: { start: string; end: string } | null = null
  isAcrossPageSelecting = false

  // 初始化跨页选择监听
  setupAcrossPageSelection() {
    if (!this.rendition) return

    this.rendition.on('selected', debounce((cfiRange: string) => {
      const selCfi = new EpubCFI(cfiRange)
      selCfi.collapse()

      const locationEndCfi = this.rendition?.location?.end?.cfi
      if (!locationEndCfi) return

      const compare = EpubCFI.compare(selCfi, new EpubCFI(locationEndCfi))

      if (compare >= 0) {
        if (!this.acrossPageCfiRange) {
          this.acrossPageCfiRange = {
            start: this.parseCfiRangeStart(cfiRange),
            end: cfiRange
          }
          this.isAcrossPageSelecting = true
        } else {
          this.acrossPageCfiRange.end = cfiRange
        }

        this.next()
      }
    }, 300))

    // 监听选区消失，清除状态
    this.rendition.on('selected', () => {
      const selection = this.iframe?.getSelection()
      if (!selection || selection.isCollapsed) {
        this.clearAcrossPageSelection()
      }
    })
  }

  private parseCfiRangeStart(cfiRange: string): string {
    // 实现 CFI 起点解析
    return cfiRange
  }

  clearAcrossPageSelection() {
    this.acrossPageCfiRange = null
    this.isAcrossPageSelecting = false
  }

  // 创建跨页标注
  createAcrossPageAnnotation(
    color: AnnotationColor = 'yellow',
    notes?: string
  ) {
    if (!this.acrossPageCfiRange) return

    // 获取完整文本
    const fullText = this.getAcrossPageSelectionText()

    // 创建标注（使用起点 CFI 作为主 CFI）
    this.putAnnotation(
      'highlight',
      this.acrossPageCfiRange.start,
      color,
      fullText,
      notes
    )

    // 保存额外的范围信息（用于后续编辑/删除）
    // 可能需要扩展 Annotation 类型

    this.clearAcrossPageSelection()
  }

  // 获取跨页选区的完整文本
  async getAcrossPageSelectionText(): Promise<string> {
    if (!this.acrossPageCfiRange || !this.rendition) return ''

    const texts: string[] = []
    const contents = this.rendition.getContents()

    // 遍历所有可见的 contents，提取对应 CFI 范围的文本
    // 这需要 epubjs 提供按 CFI 范围提取文本的 API
    // 或者需要自己实现

    return texts.join('')
  }
}
```

### 4.3 与 TextSelectionMenu 集成

```typescript
// apps/reader/src/components/TextSelectionMenu.tsx

export function TextSelectionMenu({ tab }: TextSelectionMenuProps) {
  const [selection, setSelection] = useTextSelection(tab.iframe)

  // 如果是跨页选区，显示额外的提示
  const isAcrossPage = tab.isAcrossPageSelecting

  return (
    <div className="TextSelectionMenu">
      {isAcrossPage && (
        <span className="across-page-indicator">
          跨页选择中...
        </span>
      )}
      {/* 现有菜单内容 */}
    </div>
  )
}
```

## 5. 跨页 CFI 范围存储

### 5.1 扩展 Annotation 类型

```typescript
// apps/reader/src/annotation.ts

export interface Annotation {
  id: string
  bookId: string
  cfi?: string  // 主 CFI（起点），用于定位
  href?: string

  // 新增：跨页选区支持
  acrossPage?: {
    endCfi: string      // 终点 CFI
    sections: number[]  // 涉及的章节索引
  }

  spine: {
    index: number
    title: string
    path?: string[]
  }
  // ... 其他字段
}
```

### 5.2 跨页标注的渲染

```typescript
// apps/reader/src/components/Annotation.tsx

export const Annotations: React.FC<AnnotationsProps> = ({ tab }) => {
  const { book, section } = useSnapshot(tab)

  return (
    <>
      {book.annotations?.map((annotation) => {
        // 渲染主 CFI 范围
        <Annotation key={annotation.id} tab={tab} annotation={annotation} />

        // 如果是跨页标注，渲染额外的范围
        annotation.acrossPage && (
          <AcrossPageAnnotation
            key={`${annotation.id}-across`}
            tab={tab}
            annotation={annotation}
          />
        )
      })}
    </>
  )
}

// 渲染跨页部分的高亮
const AcrossPageAnnotation: React.FC<{
  tab: BookTab
  annotation: Annotation
}> = ({ tab, annotation }) => {
  const { rendition } = useSnapshot(tab)

  useEffect(() => {
    const { endCfi, sections } = annotation.acrossPage!

    // 在对应的章节渲染高亮
    sections.forEach(sectionIndex => {
      // 需要实现跨章节的高亮渲染
      // 这可能需要修改 epubjs 的 Annotations 类
    })
  }, [annotation, rendition, tab])

  return null
}
```

## 6. 平台适配

### 6.1 iOS / Android

移动设备天然支持触摸拖动选择，无需特殊处理：
- 用户拖动选择到页面末尾
- 自动翻页
- 继续拖动选择

### 6.2 桌面端

桌面端可能需要额外的交互支持：

```typescript
// 支持 Shift+Click 扩展选区
useEventListener(iframe, 'click', (e) => {
  if (e.shiftKey && tab.acrossPageCfiRange) {
    // Shift+Click 时，扩展到点击位置
    expandSelectionTo(e.target)
  }
})
```

## 7. 边界情况处理

### 7.1 防止误翻页

```typescript
// 添加最 debounce 延迟，防止过快翻页
const DEBOUNCE_DELAY = 300 // 毫秒

// 添加翻页冷却时间
private isTurningPage = false

private handleSelected(cfiRange: string) {
  if (this.isTurningPage) return

  // ... 比较逻辑

  if (compare >= 0) {
    this.isTurningPage = true
    this.next().then(() => {
      setTimeout(() => {
        this.isTurningPage = false
      }, 500) // 500ms 冷却时间
    })
  }
}
```

### 7.2 选区取消处理

```typescript
// 监听选区消失
useEventListener(iframe, 'selectionchange', () => {
  const selection = iframe?.getSelection()
  if (!selection || selection.isCollapsed) {
    // 用户取消了选区
    tab.clearAcrossPageSelection()
  }
})
```

### 7.3 单页内选区

```typescript
// 如果选区没有到达页面边缘，不触发跨页逻辑
if (compare < 0) {
  // 普通选区，不做特殊处理
  return
}
```

## 8. 完整实现示例

### 8.1 Custom Hook

```typescript
// apps/reader/src/hooks/useAcrossPageSelection.ts
import { useEffect } from 'react'
import { debounce } from '@github/mini-throttle'
import { EpubCFI } from '@flow/epubjs'
import { BookTab } from '../models'

export function useAcrossPageSelection(tab?: BookTab) {
  useEffect(() => {
    if (!tab?.rendition) return

    const handleSelected = debounce((cfiRange: string) => {
      const selCfi = new EpubCFI(cfiRange)
      selCfi.collapse()

      const locationEndCfi = tab.rendition?.location?.end?.cfi
      if (!locationEndCfi) return

      const compare = EpubCFI.compare(selCfi, new EpubCFI(locationEndCfi))

      if (compare >= 0 && !tab.isTurningPage) {
        if (!tab.acrossPageCfiRange) {
          tab.acrossPageCfiRange = {
            start: cfiRange,
            end: cfiRange
          }
          tab.isAcrossPageSelecting = true
        } else {
          tab.acrossPageCfiRange.end = cfiRange
        }

        tab.isTurningPage = true
        tab.next().then(() => {
          setTimeout(() => {
            tab.isTurningPage = false
          }, 500)
        })
      }
    }, 300)

    const unsubscribe = tab.rendition.on('selected', handleSelected)

    return () => {
      unsubscribe()
    }
  }, [tab])
}
```

### 8.2 在 BookTab 中使用

```typescript
// apps/reader/src/components/BookPane.tsx
import { useAcrossPageSelection } from '../hooks/useAcrossPageSelection'

function BookPane({ tab }: BookPaneProps) {
  const { rendered } = useSnapshot(tab)

  // 启用跨页选择
  useAcrossPageSelection(tab)

  useEffect(() => {
    if (rendered) {
      // 其他初始化逻辑
    }
  }, [rendered, tab])

  // ...
}
```

## 9. 测试要点

### 9.1 功能测试

- [ ] 单页内正常选择文本
- [ ] 选择到页尾自动翻页
- [ ] 连续跨多页选择
- [ ] 选区取消后状态清除
- [ ] 跨页标注正确保存

### 9.2 兼容性测试

| 平台 | 触摸选择 | 鼠标选择 |
|------|----------|----------|
| iOS Safari | ☐ | - |
| Android Chrome | ☐ | - |
| Desktop Chrome | - | ☐ |
| Desktop Safari | - | ☐ |

## 10. 相关文件

- `apps/reader/src/components/Reader.tsx` - 主阅读器组件
- `apps/reader/src/models/reader.ts` - BookTab 模型（核心修改位置）
- `apps/reader/src/hooks/useTextSelection.ts` - 文本选区 Hook
- `packages/epubjs/src/rendition.js` - `selected` 事件触发位置
- `packages/epubjs/src/epubcfi.js` - CFI 解析和比较
- `packages/epubjs/src/annotations.js` - 标注管理

## 11. 实现注意事项

1. **CFI 比较的准确性**: `EpubCFI.compare()` 需要正确解析跨章节的 CFI
2. **选区保持**: 翻页后浏览器可能会清除选区，需要实验验证
3. **debounce 延迟**: 需要在响应性和防抖之间找到平衡
4. **状态同步**: 跨页选择状态需要与 UI 同步显示

## 12. Issue #85 问题修复

### 12.1 问题描述

**Issue**: [Inconsistant layout on mobile when doing highlights](https://github.com/pacexy/flow/issues/85)

**现象**: 在移动端高亮文本并拖动到页面末尾时，页面布局会破坏。

**原因分析**:
1. 移动端拖动选区手柄时，`touchmove` 事件被 `useDisablePinchZooming` hook 阻止
2. 选区手柄的拖动需要默认的浏览器行为支持
3. 当前实现虽然有检查 `hasSelection`，但在某些情况下判断不够准确

### 12.2 修复方案

#### 方案 A: 改进 `useDisablePinchZooming`

```typescript
// apps/reader/src/hooks/useDisablePinchZooming.ts

export function useDisablePinchZooming(win?: Window) {
  useEffect(() => {
    const _win = win ?? window

    const handleTouchMove = (event: TouchEvent) => {
      const selection = _win.getSelection()
      const hasSel = hasSelection(selection)

      // 更精确的判断：检查是否在拖动选区手柄
      // 选区手柄拖动时，target 通常是特定的元素
      const target = event.target as HTMLElement
      const isSelectionHandle = target?.tagName === 'IFRAME' && hasSel

      // 只有在明确不是选区操作时才阻止
      if (!hasSel && !isSelectionHandle) {
        event.preventDefault()
      }
    }

    _win.document.addEventListener('touchmove', handleTouchMove, {
      passive: false,
      capture: true, // 使用 capture 阶段，更早拦截
    })

    return () => {
      _win.document.removeEventListener('touchmove', handleTouchMove, {
        capture: true,
      })
    }
  }, [win])
}
```

#### 方案 B: 添加 CSS 样式保护布局

```css
/* 添加到 styles.ts 的 defaultStyle */

/* 保护选区时的布局稳定性 */
.epub-view {
  /* 防止内容溢出导致的布局问题 */
  contain: layout style;
}

/* 移动端优化 */
@media (pointer: coarse) {
  /* 在触摸设备上，确保选区手柄有足够的操作空间 */
  ::selection {
    background-color: rgba(3, 102, 214, 0.3);
  }

  /* 防止触摸拖动时触发布局重排 */
  .epub-view iframe {
    touch-action: pan-y;
  }
}
```

#### 方案 C: 在跨页选择时临时调整行为

```typescript
// apps/reader/src/models/reader.ts

export class BookTab extends BaseTab {
  // 跨页选择激活时，临时禁用某些布局限制
  private acrossPageSelecting = false

  setupAcrossPageSelection() {
    // 开始跨页选择时
    this.on('acrossPageSelectStart', () => {
      this.acrossPageSelecting = true
      // 临时禁用 pinch zoom 限制，允许自由拖动
      this.iframe?.document.body.style.touchAction = 'auto'
    })

    // 跨页选择结束时
    this.on('acrossPageSelectEnd', () => {
      this.acrossPageSelecting = false
      // 恢复限制
      this.iframe?.document.body.style.touchAction = 'pan-y'
    })
  }
}
```

### 12.3 综合修复方案

结合以上方案，推荐的修复步骤：

1. **更新 `useDisablePinchZooming.ts`**:
   - 更精确地检测选区手柄拖动
   - 使用 capture 阶段确保优先级

2. **更新 `styles.ts`**:
   - 添加 `contain` 属性防止布局破坏
   - 添加移动端特定的触摸样式

3. **更新 `TextSelectionMenu.tsx`**:
   - 在选区菜单显示时，临时禁用自动翻页
   - 防止菜单交互触发布局变化

```typescript
// TextSelectionMenu.tsx 中添加
useEffect(() => {
  if (selection) {
    // 选区存在时，临时禁用跨页功能
    const body = win?.document.body
    if (body) {
      body.dataset.selecting = 'true'
    }
    return () => {
      if (body) {
        delete body.dataset.selecting
      }
    }
  }
}, [selection, win])
```

### 12.4 测试验证

修复后需要验证的场景：

| 场景 | 设备 | 预期结果 |
|------|------|----------|
| 单页内拖动选区手柄 | iOS Safari | 手柄正常拖动，布局稳定 |
| 单页内拖动选区手柄 | Android Chrome | 手柄正常拖动，布局稳定 |
| 拖动到页尾触发跨页 | iOS Safari | 自动翻页，选区延续 |
| 拖动到页尾触发跨页 | Android Chrome | 自动翻页，选区延续 |
| 菜单弹出时触摸 | iOS Safari | 菜单不闪烁，布局稳定 |
| 菜单弹出时触摸 | Android Chrome | 菜单不闪烁，布局稳定 |

## 14. 实现状态

### 已完成的修复 (2026-03-07)

针对 Issue #85 的修复已经实施：

**1. 更新 `useDisablePinchZooming.ts`**
- 使用 `capture: true` 确保事件优先级
- 添加对 iframe target 的检查
- 改进 selection 检测逻辑

**2. 更新 `styles.ts`**
- 添加 `.epub-view { contain: layout style; }` 防止布局破坏
- 添加移动端特定的 `touch-action` 样式
- 通过 `additionalCss` 常量注入修复样式

**待实现的功能**
- 跨页选择的 CFI 比较逻辑
- 自动翻页功能
- 跨页选区的存储和渲染

### 修复总结

#### 修改的文件

| 文件 | 修改内容 |
|------|----------|
| `apps/reader/src/hooks/useDisablePinchZooming.ts` | 改进 touchmove 事件处理，使用 capture 阶段 |
| `apps/reader/src/styles.ts` | 添加 `additionalCss` 和布局保护样式 |
| `docs/across_page.md` | 更新设计文档，添加 Issue #85 修复方案 |

#### 测试建议

1. 在 iOS Safari 上测试选区手柄拖动
2. 在 Android Chrome 上测试选区手柄拖动
3. 验证页面布局不会在拖动时破坏
4. 验证 pinch zoom 仍然被正确阻止

## 15. 相关文件

| 文件 | 状态 | 说明 |
|------|------|------|
| `apps/reader/src/hooks/useDisablePinchZooming.ts` | 已修复 | 改进 touchmove 事件处理 |
| `apps/reader/src/styles.ts` | 已修复 | 添加布局保护样式 |
| `apps/reader/src/components/TextSelectionMenu.tsx` | 无需修改 | 选区菜单组件 |
| `apps/reader/src/models/reader.ts` | 待实现 | BookTab 跨页选择逻辑 |
| `apps/reader/src/components/Reader.tsx` | 待实现 | 添加事件监听 |
| `packages/epubjs/src/rendition.js` | 无需修改 | `selected` 事件源 |
| `packages/epubjs/src/epubcfi.js` | 无需修改 | CFI 比较 API |
| `packages/epubjs/src/annotations.js` | 无需修改 | 标注管理 |
