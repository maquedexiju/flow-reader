# 移动端阅读器空白问题分析

## 问题描述
- 桌面端可以正常显示
- 桌面端切换到 device toolbar 也可以正常显示
- **iOS 和 Android 上阅读器显示空白**（只有添加 free-note 和同步的按钮，中间的文字、面包屑都没有）
- 该问题是改用了 scroll 模式后出现的

## 问题定位

### 核心问题：移动端 Flex 布局高度继承链断裂

#### 关键代码位置

**`apps/reader/src/components/Reader.tsx`** 第 263 行 - DropZone：
```tsx
<DropZone className={clsx('flex-1', isTouchScreen || 'h-0')}>
```
- 桌面端：`flex-1 h-0` → `flex-grow: 1; height: 0px`
- 移动端：`flex-1` → 只有 `flex-grow: 1`

**`apps/reader/src/components/Reader.tsx`** 第 555 行 - ReaderContainer：
```tsx
<div className={clsx('ReaderContainer relative flex-1', isTouchScreen || 'h-0')}>
```
- 桌面端：`flex-1 h-0` → 明确的高度基准
- 移动端：`flex-1` → 依赖父元素高度

**`apps/reader/src/components/Reader.tsx`** 第 544 行 - 移动端额外内边距：
```tsx
<div className={clsx('flex h-full flex-col', mobile && 'py-[3vw]')}>
```
移动端（`mobile === true`，即屏幕宽度 `< 640px`）会添加 `py-[3vw]` 内边距。

### 问题原因分析

#### 桌面端可以工作：
1. `h-0` (`height: 0px`) 与 `flex-1` 结合，创建了明确的 flex 基准
2. 子元素 `h-full` 能正确计算百分比高度
3. ResizeObserver 能获取到正确的容器尺寸

#### 移动端空白的原因：
1. **高度继承链断裂**：没有 `h-0`，`PaneContainer` 的 `h-full` 依赖父元素高度，但父元素 `DropZone` 只有 `flex-1`，在嵌套 flex 容器中无法正确传递高度
2. **内边距影响**：`py-[3vw]` 改变了容器的内容高度计算
3. **iframe 渲染时机**：epubjs 在移动端 WebView 中对容器高度计算更严格，当容器高度为 0 或未确定时，iframe 内容无法正确渲染

### 其他相关代码

**`apps/reader/src/platform.ts`** - 设备检测：
```typescript
export const isTouchScreen = IS_SERVER ? false : 'ontouchstart' in window
```
注意：现代桌面浏览器（Chrome、Edge）在开启设备模拟器时也会返回 `true`，所以 desktop + device toolbar 也会走移动端代码路径。

**`apps/reader/src/hooks/useMobile.ts`** - 移动端检测：
```typescript
const mq = window.matchMedia('(max-width: 640px)')
setMobile(mq.matches)
```
真正的移动设备通常是屏幕宽度 `< 640px`，这与 `isTouchScreen` 不同。

### 调试方法

在移动端浏览器控制台执行以下检查：

```javascript
// 1. 检查 ReaderContainer 高度
document.querySelector('.ReaderContainer').offsetHeight

// 2. 检查 iframe 是否加载
document.querySelector('.ReaderContainer iframe')

// 3. 检查 PaneContainer 高度
document.querySelector('.PaneContainer').offsetHeight

// 4. 检查 epubjs 容器高度
const container = document.querySelector('.ReaderContainer > div')
if (container) {
  console.log('Container height:', container.scrollHeight)
  console.log('Container children:', container.children.length)
}
```

## 解决方案建议

### 方案 1：在移动端也明确设置高度（推荐）

修改 `Reader.tsx` 第 555 行：
```tsx
// 原代码
className={clsx('ReaderContainer relative flex-1', isTouchScreen || 'h-0')}

// 修改为
className={clsx('ReaderContainer relative h-full', isTouchScreen ? 'flex-1' : 'flex-1 h-0')}
```

同时修改第 263 行：
```tsx
// 原代码
className={clsx('flex-1', isTouchScreen || 'h-0')}

// 修改为
className={clsx('flex-1 h-0')}
```

### 方案 2：初始化时直接设置 scroll 模式

在 `models/reader.ts` 第 476-482 行：
```typescript
this.rendition = ref(
  this.epub.renderTo(el, {
    width: '100%',
    height: '100%',
    allowScriptedContent: true,
    flow: 'scrolled-doc',  // 添加这行，移除后续 useEffect 中的切换
  }),
)
```

### 方案 3：使用 min-height 确保最小高度

修改样式确保移动端容器有最小高度：
```tsx
<div className={clsx('ReaderContainer relative flex-1 min-h-[1px]', isTouchScreen || 'h-0')}>
```

## 补充说明

### 为什么 desktop + device toolbar 可以工作？
1. 桌面浏览器的 flexbox 实现更宽容
2. `ontouchstart` 检测可能不完全匹配 device toolbar 模式
3. 桌面端的 ResizeObserver 触发时机和移动端 WebView 不同

### 为什么切换到 scroll 模式后出现？
1. Scroll 模式使用 `ContinuousViewManager`，依赖 `container` 元素进行滚动
2. 在 `Reader.tsx` 第 91-92 行获取 container：
   ```typescript
   get container() {
     return this?.rendition?.manager?.container as HTMLDivElement | undefined
   }
   ```
3. 如果 container 高度为 0 或未正确计算，`scrolled-doc` 模式无法渲染内容

## 相关文件
- `apps/reader/src/components/Reader.tsx`
- `apps/reader/src/models/reader.ts`
- `apps/reader/src/platform.ts`
- `apps/reader/src/hooks/useMobile.ts`
- `packages/epubjs/src/managers/continuous/index.js`
- `packages/epubjs/src/managers/default/index.js`
