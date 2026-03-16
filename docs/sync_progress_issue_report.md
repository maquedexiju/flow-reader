# 阅读器同步进度跳转问题分析报告

## 问题描述

在阅读器中同步时，同步后阅读器会刷新，阅读进度数据也是对的，但是重新打开时进度没有跳转到正确的位置，总是跳转到章节头部，没有跳转到真实的位置。

## 根本原因分析

经过代码审查，发现问题的核心在于**同步后重新打开书籍时的进度恢复机制存在多个问题**。

### 1. 问题位置

文件: `apps/reader/src/components/Reader.tsx`
函数: `ReaderPaneHeader` 中的 `handleSync` (第 621-657 行)

### 2. 问题代码

```typescript
const handleSync = async () => {
  try {
    await sync()
    // 同步成功后，关闭并重新打开当前书籍以刷新状态
    const groupIdx = reader.groups.findIndex(g => g.tabs.includes(tab))
    if (groupIdx >= 0) {
      const group = reader.groups[groupIdx]
      if (!group) return
      const tabIdx = group.tabs.indexOf(tab)
      if (tabIdx >= 0) {
        // 保存当前书的 ID 和进度
        const bookId = tab.book.id
        const currentLocation = tab.location?.start.cfi || tab.book.cfi  // <-- 问题1: 使用的是同步前的位置

        // 移除当前 tab
        reader.removeTab(tabIdx, groupIdx)

        // 短暂延迟后重新打开
        setTimeout(async () => {
          // 从数据库获取最新的书籍数据
          const book = await db?.books.get(bookId)
          if (book) {
            reader.addTab(book, groupIdx)
            // 恢复进度
            const newGroup = reader.groups[groupIdx]
            const newTab = newGroup?.tabs[newGroup?.selectedIndex ?? 0]
            if (newTab instanceof BookTab && currentLocation) {
              newTab.display(currentLocation, false)  // <-- 问题2: 此时 rendition 尚未准备好
            }
          }
        }, 100)
      }
    }
  } catch (error) {
    console.error('[ReaderPaneHeader] Sync failed:', error)
  }
}
```

### 3. 具体问题分析

#### 问题 1: 进度位置使用的是同步前的旧值

```typescript
const currentLocation = tab.location?.start.cfi || tab.book.cfi
```

这行代码在 `sync()` 调用之后，但在 `removeTab` 之前执行。虽然 `sync()` 完成了同步操作，但 `currentLocation` 捕获的是**同步前的本地进度**，而不是从云端同步过来的**最新进度**。

当云端有其他设备的更新进度时，本地数据库的 `book.cfi` 已经被更新为云端值，但 `currentLocation` 仍然保存着旧的本地值。

#### 问题 2: 在 Rendition 尚未准备好时就调用 display

当 `setTimeout` 回调执行时：

1. `reader.addTab(book, groupIdx)` 创建了一个新的 `BookTab` 实例
2. `newTab` 此时还没有调用 `render()` 方法（这发生在 `BookPane` 组件的 `useEffect` 中）
3. 因此 `newTab.rendition` 是 `undefined`
4. 调用 `newTab.display(currentLocation, false)` 时，实际上什么都不做：

```typescript
// BookTab.display 方法 (reader.ts 第 100-103 行)
display(target?: string, returnable = true) {
  this.rendition?.display(target)  // rendition 为 undefined，调用被忽略
  if (returnable) this.showPrevLocation()
}
```

#### 问题 3: render() 方法内部会覆盖 display 调用

即使 `newTab.display()` 能够执行，在 `BookTab.render()` 方法中（第 484-486 行）：

```typescript
this.rendition.display(
  this.location?.start.cfi ?? this.book.cfi ?? undefined,
)
```

这里会使用 `book.cfi`（数据库中的最新值），而不是 `currentLocation`。由于 `BookPane` 的 `useEffect` 异步执行，调用时机不确定，可能导致：
- `handleSync` 中的 `display` 先执行，但 rendition 不存在
- 随后 `render()` 执行，使用 `book.cfi` 进行显示
- 但 `book.cfi` 可能是正确的云端进度，而用户看到的表现是"跳转到章节头部"

#### 问题 4: scrolled-doc 模式下的 CFI 定位问题

在 `scrolled-doc` 模式下，epubjs 的 CFI 定位机制与翻页模式不同。查看 `DefaultViewManager.display()` 方法（第 271-349 行）：

```javascript
display(section, target) {
  // ...
  if (visible && section && this.layout.name !== 'pre-paginated') {
    // 如果 view 已经可见，直接滚动到目标位置
    if (target) {
      let offset = visible.locationOf(target)
      let width = visible.width()
      this.moveTo(offset, width)
    }
    displaying.resolve()
    return displayed
  }
  // ...
}
```

问题在于：
1. 如果目标 section 已经加载，会尝试直接滚动到该位置
2. 但 scrolled-doc 模式下，iframe 中的内容可能需要时间渲染
3. `locationOf` 方法可能无法正确解析 CFI，导致滚动到章节开始位置

### 4. 为什么总是跳转到章节头部

综合以上问题：

1. 如果云端进度是章节中间位置，但 `handleSync` 使用的是旧的本地进度
2. 或者 `display` 调用在 rendition 准备好之前被忽略
3. 或者 `render()` 中的 `display` 使用 `book.cfi`，但该 CFI 在当前视图状态下无法正确定位
4. 在 scrolled-doc 模式下，当 CFI 无法解析时，epubjs 默认显示章节的开始位置

## 建议修复方案

### 方案 1: 确保使用最新的云端进度

修改 `handleSync` 方法，在重新打开书籍时使用从数据库获取的最新进度：

```typescript
setTimeout(async () => {
  const book = await db?.books.get(bookId)
  if (book) {
    reader.addTab(book, groupIdx)
    const newGroup = reader.groups[groupIdx]
    const newTab = newGroup?.tabs[newGroup?.selectedIndex ?? 0]
    if (newTab instanceof BookTab) {
      // 使用数据库中最新的 cfi，而不是同步前的 currentLocation
      const latestCfi = book.cfi
      if (latestCfi) {
        // 等待 render 完成后再跳转
        const checkAndDisplay = () => {
          if (newTab.rendition) {
            newTab.display(latestCfi, false)
          } else {
            setTimeout(checkAndDisplay, 50)
          }
        }
        checkAndDisplay()
      }
    }
  }
}, 100)
```

### 方案 2: 使用 onRender 回调进行跳转

利用 `BookTab.onRender` 钩子，在渲染完成后执行跳转：

```typescript
setTimeout(async () => {
  const book = await db?.books.get(bookId)
  if (book) {
    reader.addTab(book, groupIdx)
    const newGroup = reader.groups[groupIdx]
    const newTab = newGroup?.tabs[newGroup?.selectedIndex ?? 0]
    if (newTab instanceof BookTab && book.cfi) {
      // 设置 onRender 回调，在渲染完成后跳转
      newTab.onRender = () => {
        newTab.display(book.cfi!, false)
        // 恢复原始的 onRender（如果有）
        newTab.onRender = applyCustomStyle
      }
    }
  }
}, 100)
```

### 方案 3: 更好的方案 - 不关闭再重新打开标签页

当前实现关闭再重新打开标签页的方式过于复杂。更好的方案是：

1. 同步完成后，直接使用 `mutate` 更新 SWR 缓存
2. 通过 `useSync` hook 自动将云端数据同步到当前打开的 `BookTab`
3. 如果检测到进度变化，调用 `tab.display(newCfi)` 进行跳转

这样可以避免：
- 关闭和重新创建标签页的开销
- 复杂的异步时序问题
- 用户体验的闪烁

### 方案 4: 修复 scrolled-doc 模式下的 CFI 定位

如果必须使用当前方案，需要确保 scrolled-doc 模式下 CFI 定位的准确性：

1. 在调用 `display` 之前，确保目标 section 已经加载
2. 或者使用百分比进度进行定位，而不是 CFI
3. 添加重试机制，如果第一次定位失败，等待内容加载后重试

## 总结

问题的根本原因是**时序问题**和**数据一致性问题**：

1. `handleSync` 使用的是同步前的旧进度，而不是数据库中的最新进度
2. `display` 调用发生在 `rendition` 初始化之前，导致调用被忽略
3. `scrolled-doc` 模式下的 CFI 定位在异步加载场景下可能不准确

建议采用**方案 2**作为快速修复，**方案 3**作为长期优化方向。

## 相关代码文件

- `apps/reader/src/components/Reader.tsx` - ReaderPaneHeader 组件，handleSync 方法
- `apps/reader/src/models/reader.ts` - BookTab 类，display 和 render 方法
- `apps/reader/src/hooks/remote/useSync.ts` - 自动同步逻辑
- `packages/epubjs/src/rendition.js` - epubjs rendition 的 display 实现
- `packages/epubjs/src/managers/default/index.js` - DefaultViewManager 的 display 实现
- `packages/epubjs/src/managers/continuous/index.js` - ContinuousViewManager 的 scrolled 模式实现
