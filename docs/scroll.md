# 统一滚动模式设计文档

## 1. 功能概述

为 Flow 阅读器实现统一滚动阅读模式，所有设备均使用滚动模式，但对于大屏设备设置一个最大阅读宽度，以获得更好的阅读体验。

**核心理念**:
- 统一使用 `scrolled-doc` 滚动模式
- 大屏设备设置最大阅读宽度（800px）
- 内容居中显示，两侧留白

**参考实现**:
- EPUB.js 官方示例：https://futurepress.github.io/epub.js/examples/scrolled.html
- 连续滚动示例：https://futurepress.github.io/epub.js/examples/continuous-scrolled.html
- EPUB.js GitHub: https://github.com/futurepress/epub.js

## 2. 技术背景

### 2.1 EPUB.js 的 Flow 配置

根据 EPUB.js 官方文档，支持以下几种 flow 配置：

| Flow 值 | 说明 | 适用场景 |
|---------|------|----------|
| `paginated` | 分页模式 | 传统阅读器体验 |
| `scrolled` | 滚动模式 | 长内容、漫画 |
| `scrolled-doc` | 文档式滚动（推荐） | 每章独立显示，性能更好 |
| `scrolled-continuous` | 连续滚动 | 无缝滚动体验 |

### 2.2 滚动模式的实现方式

**flow: "scrolled-doc"（推荐）**
```javascript
book.renderTo("viewer", {
  flow: "scrolled-doc"
});
```
- 每章作为独立文档显示
- 性能较好
- 适合所有场景

### 2.3 统一滚动模式的优势

**滚动模式 (Scrolled)**:
- 内容连续显示，无需翻页
- 进度条直观显示阅读位置
- 适合快速浏览和定位
- 在所有设备上体验一致

### 2.4 最大阅读宽度的必要性

当屏幕宽度过大时，过长的文本行会影响阅读体验。根据排版学研究，理想的阅读行宽为 **45-75 个字符**（或 600-800px）。

**设置最大宽度的原因**:
- 避免行宽过长导致眼睛移动疲劳
- 保持舒适的阅读节奏
- 利用屏幕两侧空间显示边注或其他辅助信息

## 3. 实现方案

### 3.1 统一滚动模式

所有设备默认使用 `scrolled-doc` 滚动模式，不再提供分页模式选项。

### 3.2 最大阅读宽度

对于大屏设备，设置一个最大阅读宽度（建议 800px），内容居中显示。

**核心实现**:

```typescript
// apps/reader/src/components/Reader.tsx

// 最大阅读宽度（像素）
const MAX_READING_WIDTH = 800

function BookPane({ tab, onMouseDown, onFreeNoteClick }: BookPaneProps) {
  const { rendition, rendered, container } = useSnapshot(tab)
  const typography = useTypography(tab)
  const mobile = useMobile()

  // 应用滚动模式，统一使用 scrolled-doc
  useEffect(() => {
    if (!rendition) return

    // 统一使用 scrolled-doc 模式
    rendition.flow(Flow.ScrolledDoc)
  }, [rendition])

  // ... 其余代码
}
```

### 3.3 CSS 最大宽度限制

通过 CSS 实现最大宽度限制，使内容在大屏上居中显示：

```css
/* apps/reader/src/styles/scroll.css */

/* 滚动模式下的容器样式 */
.epub-view.scrolled-doc {
  overflow-y: auto;
  display: flex;
  justify-content: center;
}

/* 限制最大阅读宽度 */
.epub-view.scrolled-doc .epub-view-iframe {
  max-width: 800px;
  width: 100%;
  margin: 0 auto;
}

/* 或者通过父容器限制 */
.ReaderContainer {
  display: flex;
  justify-content: center;
}

.ReaderContainer > .epub-view {
  max-width: 800px;
  width: 100%;
}
```

## 4. 实现细节

### 4.1 简化状态定义

由于统一使用滚动模式，可以简化 Flow 枚举：

```typescript
// apps/reader/src/state.ts

// 简化 Flow 枚举，只保留 scrolled-doc
export enum Flow {
  ScrolledDoc = 'scrolled-doc',
}

export interface TypographyConfiguration {
  // ... 现有配置 ...
  flow?: Flow
}

// 默认设置
export const defaultSettings: Settings = {
  flow: Flow.ScrolledDoc,
  export: {
    maxHeadingLevel: 6,
  },
}
```

### 4.2 在 Reader.tsx 中应用 Flow 配置

```typescript
// apps/reader/src/components/Reader.tsx

function BookPane({ tab, onMouseDown, onFreeNoteClick }: BookPaneProps) {
  const { rendition, rendered, container } = useSnapshot(tab)
  const typography = useTypography(tab)
  const mobile = useMobile()

  // 应用滚动模式 - 固定使用 scrolled-doc
  useEffect(() => {
    if (!rendition) return
    rendition.flow(Flow.ScrolledDoc)
  }, [rendition])

  // ... 其余代码
}
```

### 4.3 在 TypographyView 中移除 Flow 设置

由于统一使用滚动模式，可以在 UI 中移除 flow 设置选项，或者保留但仅提供一个选项：

```typescript
// apps/reader/src/components/viewlets/TypographyView.tsx

export const TypographyView: React.FC<PaneViewProps> = (props) => {
  // ... 现有代码

  return (
    <PaneView {...props}>
      <Pane headline={t('title')} className="space-y-3 px-5 pt-2 pb-4">
        {/* Flow 设置已移除，因为固定使用滚动模式 */}

        {/* 现有的 spread 设置 */}
        <Select
          name={t('page_view')}
          value={spread ?? RenditionSpread.Auto}
          onChange={(e) => {
            setTypography('spread', e.target.value as RenditionSpread)
          }}
        >
          <option value={RenditionSpread.None}>
            {t('page_view.single_page')}
          </option>
          <option value={RenditionSpread.Auto}>
            {t('page_view.double_page')}
          </option>
        </Select>

        {/* ... 其他设置 ... */}
      </Pane>
    </PaneView>
  )
}
```

### 4.4 国际化配置

```typescript
// apps/reader/locales/zh-CN.json

{
  "typography": {
    // flow 设置已移除，因为固定使用滚动模式
  }
}
```

## 5. 响应式处理

### 5.1 最大宽度的响应式实现

```typescript
// apps/reader/src/components/Reader.tsx

// 最大阅读宽度
const MAX_READING_WIDTH = 800

function BookPane({ tab, onMouseDown, onFreeNoteClick }: BookPaneProps) {
  const ref = useRef<HTMLDivElement>(null)

  // 应用最大宽度样式
  useEffect(() => {
    const el = ref.current
    if (!el) return

    // 检查容器宽度，应用适当的样式
    const updateLayout = () => {
      const width = el.clientWidth

      // 当容器宽度大于最大阅读宽度时，内容居中显示
      if (width > MAX_READING_WIDTH) {
        el.classList.add('centered-reading')
      } else {
        el.classList.remove('centered-reading')
      }
    }

    updateLayout()

    const observer = new ResizeObserver(updateLayout)
    observer.observe(el)

    return () => observer.disconnect()
  }, [ref])

  return (
    <div ref={ref} className="ReaderContainer">
      {/* 内容 */}
    </div>
  )
}
```

### 5.2 CSS 实现

```css
/* apps/reader/src/styles/scroll.css */

/* 基础滚动样式 */
.epub-view.scrolled-doc {
  overflow-y: auto;
  overflow-x: hidden;
}

/* 居中阅读模式 - 当容器宽度大于最大阅读宽度时启用 */
.ReaderContainer.centered-reading {
  display: flex;
  justify-content: center;
}

.ReaderContainer.centered-reading .epub-view {
  max-width: 800px;
}

/* 移动端优化 */
@media (max-width: 600px) {
  .ReaderContainer.centered-reading .epub-view {
    max-width: 100%;
  }
}
```

### 5.3 横竖屏切换

横竖屏切换时无需特殊处理，因为统一使用滚动模式：

```typescript
// apps/reader/src/hooks/useOrientation.ts

export function useOrientation() {
  const [orientation, setOrientation] = useState<Orientation>(
    getOrientation()
  )

  useEffect(() => {
    const handleChange = () => {
      setOrientation(getOrientation())
      // 横竖屏切换时，重新调整容器
      reader.resize()
    }

    window.addEventListener('orientationchange', handleChange)
    return () => window.removeEventListener('orientationchange', handleChange)
  }, [])

  return orientation
}
```

## 6. 滚动模式下的导航

### 6.1 滚动位置保存

```typescript
// apps/reader/src/models/reader.ts

export class BookTab extends BaseTab {
  // ... 现有属性 ...

  // 滚动位置保存
  scrollPosition?: {
    top: number
    timestamp: number
  }

  // 保存滚动位置
  saveScrollPosition() {
    const container = this.rendition?.manager?.container
    if (container) {
      this.scrollPosition = {
        top: container.scrollTop,
        timestamp: Date.now(),
      }
    }
  }

  // 恢复滚动位置
  restoreScrollPosition() {
    const container = this.rendition?.manager?.container
    if (container && this.scrollPosition) {
      container.scrollTop = this.scrollPosition.top
    }
  }
}
```

### 6.2 滚动行为

由于统一使用滚动模式，键盘和触摸事件直接让浏览器默认处理：

```typescript
// apps/reader/src/components/Reader.tsx

// 滚轮事件 - 直接让浏览器默认处理滚动
useEventListener(iframe, 'wheel', (e) => {
  // 不做任何处理，让浏览器默认滚动
})

// 触摸滑动 - 直接让浏览器默认处理滚动
useEventListener(iframe, 'touchstart', (e) => {
  // 不做任何处理，让浏览器默认滚动
})

// 键盘事件 - 保留用于快速滚动
useEventListener(iframe, 'keydown', (e: KeyboardEvent) => {
  switch (e.code) {
    case 'Space':
      // 空格键滚动一屏
      e.shiftKey
        ? container?.scrollBy({ top: -container.clientHeight })
        : container?.scrollBy({ top: container.clientHeight })
      break
    case 'Home':
      container?.scrollTo({ top: 0 })
      break
    case 'End':
      container?.scrollTo({ top: container.scrollHeight })
      break
  }
})
```

## 7. 与跨页标注的集成

滚动模式下的选区处理更加简单，因为所有内容都在一个连续的滚动容器中：

```typescript
// apps/reader/src/models/reader.ts

setupAcrossPageSelection() {
  if (!this.rendition) return

  // 滚动模式下不需要跨页选择逻辑
  // 原生 Selection API 可以正常工作
  // 因为所有内容都在一个连续的滚动容器中
}
```

## 8. CSS 样式调整

### 8.1 滚动模式特定样式

```css
/* apps/reader/src/styles/scroll.css */

/* 滚动模式下的容器样式 */
.epub-view.scrolled-doc {
  overflow-y: auto;
  overflow-x: hidden;
}

/* 限制最大阅读宽度并居中 */
.ReaderContainer {
  display: flex;
  justify-content: center;
}

.ReaderContainer .epub-view {
  width: 100%;
  max-width: 800px;
}

/* 移动端全宽显示 */
@media (max-width: 600px) {
  .ReaderContainer .epub-view {
    max-width: 100%;
  }
}

/* 平滑滚动 */
.epub-view.scrolled-doc {
  scroll-behavior: smooth;
}

/* 移动端优化 */
@media (max-width: 600px) {
  .epub-view.scrolled-doc {
    -webkit-overflow-scrolling: touch;
  }
}
```

### 8.2 在 styles.ts 中集成

```typescript
// apps/reader/src/styles.ts

export function updateCustomStyle(
  contents: Contents | undefined,
  settings: Settings | undefined,
) {
  if (!contents || !settings) return

  const { zoom, ...other } = settings

  let css = `
    a, article, cite, div, li, p, pre, span, table, body {
      ${mapToCss(other)}
    }

    /* 滚动模式下的样式优化 */
    body {
      overflow-y: auto !important;
      overflow-x: hidden !important;
    }
  `

  // ... 其余代码
}
```

## 9. 性能优化

### 9.1 防抖滚动位置保存

```typescript
import { debounce } from '@github/mini-throttle'

// apps/reader/src/models/reader.ts

// 使用 debounce 避免频繁保存
const saveScrollPosition = debounce((tab: BookTab) => {
  tab.saveScrollPosition()
}, 500)

// 在滚动事件中调用
useEventListener(container, 'scroll', () => {
  saveScrollPosition(tab)
})
```

### 9.2 懒加载章节

对于大型书籍，可以懒加载章节以提高性能：

```typescript
// apps/reader/src/components/Reader.tsx

// EPUB.js 的 scrolled-doc 模式默认会懒加载章节
// 无需额外配置
```

## 10. 测试要点

### 10.1 功能测试

| 测试项 | 滚动模式 |
|--------|----------|
| 键盘滚动 | ✓ |
| 触摸滚动 | ✓ |
| 滚轮滚动 | ✓ |
| 进度保存 | ✓ |
| 横竖屏切换 | ✓ |
| 跨页标注 | 原生支持 |

### 10.2 设备测试矩阵

| 设备 | 小屏 | 大屏 | 最大宽度限制 |
|------|------|------|-------------|
| iPhone | ☐ | - | - |
| iPad | ☐ | ☐ | ☐ |
| Android Phone | ☐ | - | - |
| Android Tablet | ☐ | ☐ | ☐ |
| Desktop | - | ☐ | ☐ |

## 11. 实现步骤

### Phase 1: 基础支持
- [ ] 更新 `state.ts` 简化 Flow 枚举
- [ ] 在 `Reader.tsx` 中固定使用 scrolled-doc 模式
- [ ] 在 `TypographyView` 中移除 flow 设置 UI

### Phase 2: CSS 样式
- [ ] 添加最大宽度限制样式
- [ ] 实现居中布局
- [ ] 移动端优化

### Phase 3: 行为调整
- [ ] 调整滚动模式下的导航行为
- [ ] 调整滚动模式下的键盘/触摸事件
- [ ] 与跨页标注功能集成

### Phase 4: 优化和清理
- [ ] 实现性能优化（防抖、懒加载）
- [ ] 清理不再需要的分页模式代码
- [ ] 完善国际化配置

## 12. 相关文件

| 文件 | 修改类型 | 说明 |
|------|----------|------|
| `apps/reader/src/state.ts` | 修改 | 简化 Flow 枚举 |
| `apps/reader/src/components/Reader.tsx` | 修改 | 固定使用 scrolled-doc 模式，实现最大宽度限制 |
| `apps/reader/src/components/viewlets/TypographyView.tsx` | 修改 | 移除 flow 设置 UI |
| `apps/reader/src/models/reader.ts` | 修改 | 滚动位置管理 |
| `apps/reader/src/styles.ts` | 修改 | 滚动模式样式 |
| `apps/reader/locales/*.json` | 修改 | 移除 flow 相关国际化文本 |

## 13. 注意事项

1. **统一体验**: 所有设备使用相同的滚动模式，体验一致
2. **最大宽度**: 建议设置为 800px，根据排版学研究这是理想的阅读宽度
3. **性能考虑**: 滚动模式下 EPUB.js 会自动懒加载章节
4. **标注兼容**: 滚动模式下的标注位置计算使用原生 Selection API
5. **进度同步**: 滚动位置需要正确转换为 CFI 用于进度同步
6. **配置持久化**: 可以移除 flow 配置相关代码，因为固定使用滚动模式

## 14. 需要修改的滚动限制

当前代码中存在一些会阻止正常滚动的限制因素，需要修改：

### 14.1 滚轮事件拦截

**位置**: `apps/reader/src/components/Reader.tsx:456-462`

**问题代码**:
```typescript
useEventListener(iframe, 'wheel', (e) => {
  if (e.deltaY < 0) {
    tab.prev()
  } else {
    tab.next()
  }
})
```

**修改方案**: 移除或注释掉此事件监听器，让浏览器默认处理滚轮滚动

### 14.2 触摸滑动事件拦截

**位置**: `apps/reader/src/components/Reader.tsx:466-508`

**问题代码**:
```typescript
useEventListener(iframe, 'touchstart', (e) => {
  // ... 触摸滑动翻页逻辑
  if (deltaX > 0) {
    tab.prev()
  }
  if (deltaX < 0) {
    tab.next()
  }
})
```

**修改方案**: 移除触摸滑动翻页逻辑，让浏览器默认处理触摸滚动

### 14.3 键盘事件拦截

**位置**: `apps/reader/src/components/Reader.tsx:50-69` 和 `Reader.tsx:464`

**问题代码**:
```typescript
function handleKeyDown(tab?: BookTab) {
  return (e: KeyboardEvent) => {
    switch (e.code) {
      case 'ArrowLeft':
      case 'ArrowUp':
        tab?.prev()
        break
      case 'ArrowRight':
      case 'ArrowDown':
        tab?.next()
        break
      case 'Space':
        e.shiftKey ? tab?.prev() : tab?.next()
    }
  }
}
```

**修改方案**: 修改为滚动行为而非翻页：
```typescript
useEventListener(iframe, 'keydown', (e: KeyboardEvent) => {
  const container = rendition?.manager?.container

  switch (e.code) {
    case 'ArrowDown':
      container?.scrollBy({ top: 50, behavior: 'smooth' })
      e.preventDefault()
      break
    case 'ArrowUp':
      container?.scrollBy({ top: -50, behavior: 'smooth' })
      e.preventDefault()
      break
    case 'Space':
      container?.scrollBy({
        top: e.shiftKey ? -container.clientHeight : container.clientHeight,
        behavior: 'smooth'
      })
      e.preventDefault()
      break
    case 'Home':
      container?.scrollTo({ top: 0, behavior: 'smooth' })
      e.preventDefault()
      break
    case 'End':
      container?.scrollTo({
        top: container.scrollHeight,
        behavior: 'smooth'
      })
      e.preventDefault()
      break
  }
})
```

### 14.4 CSS overflow 设置

**位置**: `packages/epubjs/src/managers/default/index.js:1082-1108`

**问题**: `updateFlow` 方法中，滚动模式的 `overflow` 默认为 `auto`，但需要确保正确设置

**修改方案**: 确保 `scrolled-doc` 模式下设置正确的 overflow：
```javascript
updateFlow(flow, defaultScrolledOverflow = 'auto') {
  let isPaginated = flow === 'paginated' || flow === 'auto'

  this.isPaginated = isPaginated

  if (
    flow === 'scrolled-doc' ||
    flow === 'scrolled-continuous' ||
    flow === 'scrolled'
  ) {
    this.updateAxis('vertical')
    // 明确设置滚动模式
    this.overflow = 'auto'
  } else {
    this.updateAxis('horizontal')
    this.overflow = 'hidden'
  }

  this.viewSettings.flow = flow
  this.stage && this.stage.overflow(this.overflow)
  this.updateLayout()
}
```

### 14.5 Reader.tsx 点击事件 preventDefault

**位置**: `apps/reader/src/components/Reader.tsx:409-411`

**问题代码**:
```typescript
useEventListener(iframe, 'click', (e) => {
  e.preventDefault() // 这会阻止某些默认行为
  // ...
})
```

**修改方案**: 谨慎使用 `preventDefault()`，只在必要时调用

### 14.6 修改清单

- [ ] 移除或禁用 `wheel` 事件监听器
- [ ] 移除或禁用 `touchstart` 触摸滑动翻页逻辑
- [ ] 修改 `keydown` 事件处理为滚动行为
- [ ] 确保 CSS 设置正确的 `overflow-y: auto`
- [ ] 检查并修改点击事件的 `preventDefault()` 调用
- [ ] 测试滚动行为是否正常
- [ ] 测试进度保存是否正常
- [ ] 测试标注功能是否正常

## 15. 标注功能与滚动模式的兼容性

当前标注功能与滚动模式**基本兼容**，但有一些需要注意的地方：

### 15.1 兼容性分析

**标注渲染流程**:
1. 用户选中文本 → 调用 `tab.rangeToCfi(range)` 生成 CFI
2. CFI 保存到标注数据中
3. 渲染时，EPUB.js 的 `Annotations` 类根据 CFI 查找对应位置并注入 SVG 高亮

**为什么兼容**:
- **CFI 基于 DOM 结构** - `cfiFromRange` 使用 `EpubCFI` 类，根据 DOM 节点路径生成 CFI，与 flow 模式无关
- **EPUB.js Annotations 不依赖分页** - 标注通过 `cfiRange` 定位，EPUB.js 会在视图渲染时自动注入
- **按 section 过滤标注** (`Annotation.tsx:169`) - 确保标注只在对应的章节渲染

### 15.2 需要修改的问题

#### 问题 1: 跨页选择逻辑

**位置**: `apps/reader/src/models/reader.ts`

**问题**: 分页模式下有跨页选择逻辑，用于处理选区跨越两页的情况。在滚动模式下，所有内容都在一个连续容器中，不需要此逻辑。

**当前代码**: 需要检查是否存在跨页选择相关代码

**修改方案**: 在滚动模式下禁用跨页选择逻辑

#### 问题 2: 点击标注后的定位行为

**位置**: `apps/reader/src/components/Annotation.tsx:138-140`

```typescript
g?.addEventListener('click', () => {
  tab.setAnnotationRange(annotation.cfi)
  setClickedAnnotation(true)
})
```

**问题**: 点击标注后，可能会调用 `display()` 方法翻页到标注位置。在滚动模式下，应该使用滚动而非翻页。

**修改方案**:
```typescript
g?.addEventListener('click', () => {
  const container = rendition?.manager?.container
  const targetEl = container?.querySelector(`[data-cfi="${annotation.cfi}"]`)
  if (targetEl && container) {
    targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
  setClickedAnnotation(true)
})
```

#### 问题 3: 文本选择菜单位置计算

**位置**: `apps/reader/src/components/TextSelectionMenu.tsx:169-173`

```typescript
top: layout(containerRect.height, height, {
  offset: anchorRect.top - (lineHeight - anchorRect.height) / 2,
  size: lineHeight,
  position,
}),
```

**问题**: 在滚动模式下，`anchorRect.top` 是相对于视口的位置，需要确保计算正确。

**修改方案**: 测试并确保位置计算在滚动模式下正确

### 15.3 测试清单

- [ ] 选中文字创建标注 - 标注位置正确
- [ ] 点击标注 - 正确滚动到标注位置
- [ ] 滚动后标注不消失 - 标注随内容滚动
- [ ] 跨段落选择 - CFI 生成正确
- [ ] 标注编辑/删除 - 功能正常
- [ ] 自由笔记 (free-note) - 功能正常

## 16. 分阶段实现建议

### 实现顺序依赖图

```
Phase 1 (核心滚动)
       ↓
Phase 2 (固定滚动模式)
       ↓
Phase 3 (最大宽度限制)
       ↓
Phase 4 (标注优化)
       ↓
Phase 5 (性能优化与清理)
```

### 优先级建议

| 优先级 | 阶段 | 原因 |
|--------|------|------|
| **P0** | Phase 1 | 不完成无法正常滚动 |
| **P0** | Phase 2 | 不完成无法固定使用滚动模式 |
| **P1** | Phase 3 | 提升大屏阅读体验 |
| **P1** | Phase 4 | 标注功能优化，但现有功能可用 |
| **P2** | Phase 5 | 性能优化和代码清理，不影响功能 |

**建议先完成 Phase 1+2，验证滚动模式可用后，再逐步实现后续阶段。**

---

### Phase 1: 核心滚动功能（必须完成）

这是实现滚动模式的基础，不完成则无法正常滚动。

#### 1.1 移除滚轮事件拦截
**文件**: `apps/reader/src/components/Reader.tsx:456-462`

```typescript
// 移除或注释掉这段代码
// useEventListener(iframe, 'wheel', (e) => {
//   if (e.deltaY < 0) {
//     tab.prev()
//   } else {
//     tab.next()
//   }
// })
```

#### 1.2 移除触摸滑动事件拦截
**文件**: `apps/reader/src/components/Reader.tsx:466-508`

```typescript
// 移除或注释掉 touchstart 监听器中的翻页逻辑
```

#### 1.3 修改键盘事件为滚动行为
**文件**: `apps/reader/src/components/Reader.tsx:50-69`

```typescript
// 修改 handleKeyDown 函数，方向键和空格键改为滚动
useEventListener(iframe, 'keydown', (e: KeyboardEvent) => {
  const container = rendition?.manager?.container
  switch (e.code) {
    case 'ArrowDown':
      container?.scrollBy({ top: 50, behavior: 'smooth' })
      break
    case 'ArrowUp':
      container?.scrollBy({ top: -50, behavior: 'smooth' })
      break
    case 'Space':
      container?.scrollBy({
        top: e.shiftKey ? -container.clientHeight : container.clientHeight,
        behavior: 'smooth'
      })
      break
  }
})
```

#### 1.4 设置正确的 CSS overflow
**文件**: `apps/reader/src/styles.ts`

```typescript
export function updateCustomStyle(...) {
  let css = `
    body {
      overflow-y: auto !important;
      overflow-x: hidden !important;
    }
  `
  // ...
}
```

**验收标准**:
- [ ] 鼠标滚轮可以正常滚动
- [ ] 触摸板可以双指滚动
- [ ] 键盘方向键可以滚动
- [ ] 没有出现滚动被拦截的情况

---

### Phase 2: 固定使用 scrolled-doc 模式

将阅读器固定为滚动模式，移除分页相关代码。

#### 2.1 简化 Flow 枚举
**文件**: `apps/reader/src/state.ts`

```typescript
export enum Flow {
  ScrolledDoc = 'scrolled-doc',
}

export const defaultSettings: Settings = {
  flow: Flow.ScrolledDoc,
  // ...
}
```

#### 2.2 在 Reader.tsx 中固定使用 scrolled-doc
**文件**: `apps/reader/src/components/Reader.tsx:382-403`

```typescript
// 应用滚动模式 - 固定使用 scrolled-doc
useEffect(() => {
  if (!rendition) return
  rendition.flow(Flow.ScrolledDoc)
}, [rendition])
```

#### 2.3 移除 TypographyView 中的 Flow 设置
**文件**: `apps/reader/src/components/viewlets/TypographyView.tsx`

```typescript
// 移除 Flow 下拉选择框，或保留但仅显示一个选项
```

#### 2.4 移除自动检测逻辑
**文件**: `apps/reader/src/components/Reader.tsx:335-358`

```typescript
// 移除 ResizeObserver 中的 auto 模式判断逻辑
```

**验收标准**:
- [ ] 所有设备默认使用滚动模式
- [ ] UI 中不再有分页/滚动切换选项
- [ ] 代码中移除了 auto 模式判断逻辑

---

### Phase 3: 最大宽度限制

实现大屏设备的最大阅读宽度限制。

#### 3.1 添加最大宽度常量
**文件**: `apps/reader/src/components/Reader.tsx`

```typescript
const MAX_READING_WIDTH = 800
```

#### 3.2 实现最大宽度样式
**文件**: `apps/reader/src/styles/scroll.css`（新建）

```css
/* 滚动模式下的容器样式 */
.epub-view.scrolled-doc {
  overflow-y: auto;
  overflow-x: hidden;
}

/* 限制最大阅读宽度并居中 */
.ReaderContainer {
  display: flex;
  justify-content: center;
}

.ReaderContainer .epub-view {
  width: 100%;
  max-width: 800px;
}

/* 移动端全宽显示 */
@media (max-width: 600px) {
  .ReaderContainer .epub-view {
    max-width: 100%;
  }
}
```

#### 3.3 在 Reader.tsx 中应用容器类名
**文件**: `apps/reader/src/components/Reader.tsx`

```typescript
<div ref={ref} className="ReaderContainer">
  {/* 内容 */}
</div>
```

**验收标准**:
- [ ] 大屏（>800px）内容居中，两侧留白
- [ ] 小屏（<600px）内容全宽显示
- [ ] 滚动流畅无卡顿

---

### Phase 4: 标注功能优化

优化标注功能在滚动模式下的体验。

#### 4.1 修改点击标注后的定位行为
**文件**: `apps/reader/src/components/Annotation.tsx`

```typescript
g?.addEventListener('click', async () => {
  const container = rendition?.manager?.container
  // 使用 CFI 查找目标元素并滚动
  const target = await rendition?.location.from(annotation.cfi)
  if (target && container) {
    // 滚动到目标位置
    container.scrollTo({ top: target.top, behavior: 'smooth' })
  }
  setClickedAnnotation(true)
})
```

#### 4.2 禁用跨页选择逻辑（如果存在）
**文件**: `apps/reader/src/models/reader.ts`

```typescript
setupAcrossPageSelection() {
  // 滚动模式下不需要跨页选择逻辑
  // 原生 Selection API 可以正常工作
}
```

#### 4.3 测试文本选择菜单位置
**文件**: `apps/reader/src/components/TextSelectionMenu.tsx`

测试并确保在滚动模式下菜单位置计算正确。

**验收标准**:
- [ ] 点击标注后平滑滚动到目标位置
- [ ] 标注高亮显示正确
- [ ] 文本选择菜单位置正确
- [ ] 创建/编辑/删除标注功能正常

---

### Phase 5: 性能优化与清理

#### 5.1 防抖滚动位置保存
**文件**: `apps/reader/src/models/reader.ts`

```typescript
const saveScrollPosition = debounce((tab: BookTab) => {
  tab.saveScrollPosition()
}, 500)

useEventListener(container, 'scroll', () => {
  saveScrollPosition(tab)
})
```

#### 5.2 清理分页相关代码
- 移除 `Flow.Paginated`、`Flow.Auto` 等未使用的枚举值
- 移除分页模式相关的样式和逻辑
- 清理国际化的分页相关文本

#### 5.3 更新文档和测试
- 更新用户文档
- 完善测试用例

**验收标准**:
- [ ] 滚动位置正确保存和恢复
- [ ] 代码体积减小，无冗余代码
- [ ] 文档已更新

---

### 风险与建议

1. **Phase 1 风险最低** - 只是移除事件拦截，可随时回滚
2. **Phase 2 需要测试** - 确保所有书籍在滚动模式下正常显示
3. **Phase 3 注意响应式** - 确保不同屏幕尺寸下布局正确
4. **Phase 4 需要深入测试** - 标注功能较复杂，需要充分测试
5. **Phase 5 可以延后** - 不影响核心功能
