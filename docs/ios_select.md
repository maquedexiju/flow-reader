# iOS 端文字选择与划线标注实现说明

## 概述

iOS 端（包括 Safari、WKWebView 等）的文字选择功能基于 **`selectionchange` 事件** 和 **`selectionchange` 全局监听** 实现，与桌面端使用 `mouseup` 事件不同。

## 核心实现逻辑

### 1. 检测触摸屏设备

**文件**: `apps/reader/src/platform.ts`

```typescript
// 检测是否为触摸屏设备（包括 iOS）
export const isTouchScreen = IS_SERVER ? false : 'ontouchstart' in window

// 根据设备类型提供不同的尺寸值
export const scale = (value: number, valueInTouchScreen: number) =>
  isTouchScreen ? valueInTouchScreen : value
```

在 iOS 设备上，`isTouchScreen` 返回 `true`，用于区分移动端和桌面端的行为。

---

### 2. 文本选择监听

**文件**: `apps/reader/src/hooks/useTextSelection.ts`

```typescript
export function useTextSelection(win?: Window) {
  const [selection, setSelection] = useState<Selection | undefined>()
  const render = useForceRender()

  // iOS 使用 selectionchange 事件监听
  useEventListener(
    isTouchScreen ? win?.document : win,  // iOS: document, 桌面: window
    isTouchScreen ? 'selectionchange' : 'mouseup',  // iOS: selectionchange
    () => {
      const s = win?.getSelection()

      if (hasSelection(s)) {
        render()
        setSelection(s)
      }
    },
  )

  // 禁用 iOS 长按时的系统上下文菜单
  useEventListener(win, 'contextmenu', (e) => {
    if (isTouchScreen) {
      e.preventDefault()
    }
  })

  return [selection, setSelection] as const
}
```

#### iOS 特殊处理说明：

- **为什么用 `selectionchange`**：iOS 上创建文本选择时，`mouseup`、`touchend`、`pointerup` 等事件都无法正常触发，只有 `selectionchange` 事件能可靠监听。
- **监听目标是 `document`**：在触摸屏设备上，事件监听器绑定到 `win?.document` 而不是 `win`。**注意**：在 TypeScript 中，`Document` 和 `Window` 的事件类型略有不同，实际代码中可能需要类型断言。
- **禁用系统菜单**：
  - JS 层面：通过 `preventDefault()` 阻止 `contextmenu` 事件
  - CSS 层面：使用 `-webkit-touch-callout: none` 完全禁用 iOS 长按系统菜单（**关键补充**）

```css
/* CSS: 真正禁用 iOS 长按弹出系统菜单的关键 */
-webkit-touch-callout: none;
```

---

### 3. 选择菜单显示逻辑

**文件**: `apps/reader/src/components/TextSelectionMenu.tsx`

#### 定位策略（iOS 优先显示在选区上方）

```typescript
// iOS 上总是显示在选区上方（Before），避免与系统选择助手冲突
const forward = isTouchScreen
  ? false  // iOS: 强制反向，菜单显示在选区上方
  : selection
  ? isForwardSelection(selection)  // 桌面: 根据选择方向
  : true

const rects = [...range.getClientRects()].filter((r) => Math.round(r.width))
const anchorRect = rects && (forward ? last(rects) : rects[0])
```

**iOS 特殊优化**：
- 设置 `forward = false` 强制菜单显示在选区**上方**
- 避免与 iOS 原生的"文本选择助手"（selection helpers）重叠
- 计算 `top` 值时建议增加 **10-20px 的 margin**，因为 iOS 的放大镜和手柄触控区域较大，避免误触
- 参考：[Hide the two text selection helpers in mobile browsers](https://stackoverflow.com/questions/68081757-hide-the-two-text-selection-helpers-in-mobile-browsers)

#### 菜单位置计算

**文件**: `apps/reader/src/components/base/ContextView.tsx`

使用 `layout()` 函数智能定位菜单，避免超出视口：

```typescript
style={{
  left: layout(containerRect.width, width, {
    offset: anchorRect.left + viewRect.left - containerRect.left,
    size: anchorRect.width,
    mode: LayoutAnchorMode.ALIGN,
    position,  // Before (上方) 或 After (下方)
  }),
  top: layout(containerRect.height, height, {
    offset: anchorRect.top - (lineHeight - anchorRect.height) / 2,
    size: lineHeight,
    position,
  }),
}}
```

---

### 4. 用户交互流程

#### 完整的文本选择与划线流程（iOS）：

```
1. iOS 用户长按屏幕选中文本
   ↓
2. 系统触发 selectionchange 事件（高频触发⚠️）
   ↓
3. useTextSelection 捕获事件，检查 selection
   ↓
4. selectionchange 回调执行，调用 render() 强制重渲染
   ↓
5. TextSelectionMenu 组件重新渲染
   ↓
6. 计算选区位置和文本内容：
   - 获取 Range: range = selection.getRangeAt(0)
   - 获取文本: text = contents.textContent?.trim()
   - 计算定位: 使用 rects 和 layout() 函数
   ↓
7. 显示选择菜单（显示在选区上方）
   ↓
8. 用户点击颜色按钮（例如黄色高亮）
   ↓
9. 调用 tab.putAnnotation('highlight', cfi, 'yellow', text)
   ↓
10. 保存到数据库，自动渲染高亮标注
```

**⚠️ 性能优化建议**：

`selectionchange` 在用户拖动选择手柄时会**高频触发**（每帧都可能触发），如果 `render()` 涉及复杂的计算或大量 DOM 操作，会导致 iOS 选区拖动异常卡顿。

**推荐优化方案**：

1. **防抖 (Debounce)**：延迟触发渲染
2. **RequestAnimationFrame**：确保在下一帧渲染
3. **条件渲染**：仅在 `selection.isCollapsed === false` 时执行

示例代码见 **扩展阅读** 部分的性能优化指南。

---

### 5. 关键技术点

#### ✅ CFI 定位

```typescript
const cfi = tab.rangeToCfi(range)  // Range → EPUB CFI
```

CFI (Canonical Fragment Identifier) 是 EPUB 标准的文本定位格式，确保跨章节、跨设备的精确定位。

**⚠️ 注意**：在内容动态缩放（Zoom）后，CFI 虽然不变，但位置（Top/Left）会变化，需要重新计算 Rects。

#### ✅ 避免事件冲突

```typescript
// 在 Reader.tsx 的 touchstart 事件中
iframe.ontouchend = function handleTouchEnd(e: TouchEvent) {
  iframe.ontouchend = undefined  // 清除之前的监听
  const selection = iframe.getSelection()
  if (hasSelection(selection)) return  // 有选择时不处理翻页
  // ... 处理翻页逻辑
}
```

- 当检测到文本选择时，直接返回，不执行翻页逻辑
- 避免选择文本时误触发翻页

#### ✅ 禁用系统菜单

```typescript
// useTextSelection.ts
useEventListener(win, 'contextmenu', (e) => {
  if (isTouchScreen) {
    e.preventDefault()  // 阻止 iOS 系统菜单
  }
})
```

---

## 已知问题：无法修改选区范围

### 问题描述

在 iOS 上，虽然选择框可以出现，但**无法拖动选择助手（selection handles，即蓝色圆点）来扩展或收缩选区范围**。用户只能重新长按创建新的选择，无法调整现有选择。

### 问题原因

**文件**: `apps/reader/src/components/Reader.tsx` (BookPane 组件)

```typescript
useEventListener(iframe, 'click', (e) => {
  // https://developer.chrome.com/blog/tap-to-search
  e.preventDefault()  // ❌ 这行代码导致问题！

  for ( const el of e.composedPath() as any) {
    // ...
  }
  // ...
})
```

#### 🔴 根本原因分析：

1. **`click` 事件上的 `preventDefault()`**
   - 在 iOS 上，**拖动选择助手时会触发 `click` 事件**
   - `e.preventDefault()` 会阻止浏览器的默认行为
   - 这导致选择助手无法响应拖动操作

2. **iOS 选择助手的交互机制**
   - iOS 的文本选择助手（蓝色圆点）依赖于 `click` 和 `touch` 事件进行拖动
   - 阻止 `click` 事件会中断选择助手的拖动功能
   - 用户只能通过重新长按来创建新的选择，无法调整现有选择范围

3. **事件冲突**
   - 代码原本的意图是阻止点击时的默认跳转行为（如点击链接）
   - 但无条件的 `preventDefault()` 也影响了文本选择的拖动交互

4. **可能的其他原因**（需要排查）：
   - **CSS 干扰**：检查是否有 `-webkit-user-select: none` 或 `user-drag: none` 被应用到容器上
   - **Touch 事件冲突**：检查 `touchstart` 或 `touchmove` 是否有 `preventDefault()` 调用

---

## 相关文件清单

| 文件路径 | 说明 |
|---------|------|
| `apps/reader/src/platform.ts` | 检测触摸屏设备，提供响应式尺寸 |
| `apps/reader/src/hooks/useTextSelection.ts` | 文本选择监听钩子（核心） |
| `apps/reader/src/components/TextSelectionMenu.tsx` | 选择菜单组件（显示/定位/交互） |
| `apps/reader/src/components/Annotation.tsx` | 标注渲染组件 |
| `apps/reader/src/models/reader.ts` | BookTab 标注 CRUD 逻辑 |
| `apps/reader/src/components/base/ContextView.tsx` | 菜单位置布局算法 |
| `apps/reader/src/annotation.ts` | 标注类型和颜色定义 |
| `apps/reader/src/components/Reader.tsx` | **关键**：BookPane 的 click 事件处理 |

---

## 注意事项

### ⚠️ iOS 限制

1. **`selectionchange` 是唯一可靠的事件**
   - iOS 上无法使用 `mouseup`、`touchend` 等事件检测文本选择
   - 必须监听 `document` 上的 `selectionchange` 事件

2. **系统菜单冲突**
   - 长按时系统会显示"拷贝/查找"菜单
   - 必须通过 `preventDefault()` 阻止，否则自定义菜单无法正常显示
   - **补充**：同时使用 CSS `-webkit-touch-callout: none` 确保完全禁用

3. **菜单定位优先级**
   - 为避免与"文本选择助手"重叠，iOS 菜单强制显示在选区上方
   - 使用 `forward = false` 实现
   - 建议增加 10-20px margin 避免误触

4. **触摸事件与选择的冲突**
   - `touchstart` 事件中需要检查 `hasSelection()`，避免选择时误触发翻页
   - 使用 `iframe.ontouchend` 而非 `addEventListener`，确保能正确清除监听

5. **❌ 选择助手拖动问题**
   - 问题根源：`click` 事件上的无条件 `preventDefault()`
   - 影响：阻止了选择助手的拖动功能，用户无法调整选区范围
   - **排查清单**：
     - 检查 `click` 事件是否有 `preventDefault()`
     - 检查 `touchstart/touchmove` 是否有 `preventDefault()`
     - 检查是否有 `-webkit-user-select: none` CSS
     - 检查是否有 `user-drag: none` CSS

### 🔧 调试建议

- 在 iOS Safari 中使用 **Web Inspector** 调试
- 监听 `selectionchange` 事件验证触发时机
- 检查 `getSelection()` 返回的 Selection 对象
- 验证 `layout()` 函数计算的菜单位置是否正确
- **测试选择助手拖动功能**：长按选择 → 拖动蓝色圆点 → 观察选区是否变化
- 使用 Performance 工具检测 `selectionchange` 的触发频率

---

## 扩展阅读

- [EPUB CFI 规范](https://www.w3.org/publishing/epub32/epub-cfi.html)
- [Selection API MDN](https://developer.mozilla.org/en-US/docs/Web/API/Selection)
- [Range API MDN](https://developer.mozilla.org/en-US/docs/Web/API/Range)
- [Hide text selection helpers on mobile](https://stackoverflow.com/questions/68081757/hide-the-two-text-selection-helpers-in-mobile-browsers)
- [iOS text selection and click events](https://stackoverflow.com/questions/3413683/disabling-the-context-menu-on-long-taps-on-android)

### 性能优化示例

#### 方案 1：使用防抖 (Debounce)

```typescript
import { debounce } from 'lodash'

export function useTextSelection(win?: Window) {
  const [selection, setSelection] = useState<Selection | undefined>()

  // 防抖：延迟 100ms 触发，避免高频重绘
  const handleSelectionChange = useCallback(
    debounce(() => {
      const s = win?.getSelection()
      if (hasSelection(s)) {
        setSelection(s)
      }
    }, 100),
    [win]
  )

  useEventListener(
    isTouchScreen ? win?.document : win,
    isTouchScreen ? 'selectionchange' : 'mouseup',
    handleSelectionChange
  )

  // 清理防抖定时器
  useEffect(() => {
    return () => {
      handleSelectionChange.cancel()
    }
  }, [handleSelectionChange])

  return [selection, setSelection] as const
}
```

#### 方案 2：使用 RequestAnimationFrame + 防抖

```typescript
export function useTextSelection(win?: Window) {
  const [selection, setSelection] = useState<Selection | undefined>()
  const rafRef = useRef<number>()
  const timeoutRef = useRef<number>()

  const handleSelectionChange = useCallback(() => {
    // 取消之前的 RAF 和定时器
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current)
    }
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current)
    }

    // 使用 RAF 确保在下一帧执行
    rafRef.current = requestAnimationFrame(() => {
      const s = win?.getSelection()
      if (hasSelection(s)) {
        setSelection(s)
      }
    })

    // 防抖：500ms 后强制刷新（防止拖动结束时漏更新）
    timeoutRef.current = setTimeout(() => {
      const s = win?.getSelection()
      if (hasSelection(s)) {
        setSelection(s)
      }
    }, 500)
  }, [win])

  useEventListener(
    isTouchScreen ? win?.document : win,
    isTouchScreen ? 'selectionchange' : 'mouseup',
    handleSelectionChange
  )

  useEffect(() => {
    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current)
      }
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current)
      }
    }
  }, [])

  return [selection, setSelection] as const
}
```

#### 方案 3：条件渲染（最简单有效）

```typescript
export function useTextSelection(win?: Window) {
  const [selection, setSelection] = useState<Selection | undefined>()
  const lastSelectionRef = useRef<Selection | undefined>()

  const handleSelectionChange = useCallback(() => {
    const s = win?.getSelection()

    // 仅在选区变化时更新，避免重复渲染
    if (hasSelection(s)) {
      // 检查选区是否真正变化
      if (s?.toString() !== lastSelectionRef.current?.toString()) {
        setSelection(s)
        lastSelectionRef.current = s
      }
    } else {
      // 清空选区
      if (lastSelectionRef.current) {
        setSelection(undefined)
        lastSelectionRef.current = undefined
      }
    }
  }, [win])

  useEventListener(
    isTouchScreen ? win?.document : win,
    isTouchScreen ? 'selectionchange' : 'mouseup',
    handleSelectionChange
  )

  return [selection, setSelection] as const
}
```

**推荐组合**：方案 3（条件渲染）+ 方案 1（轻量防抖），在保证响应性的同时避免卡顿。
