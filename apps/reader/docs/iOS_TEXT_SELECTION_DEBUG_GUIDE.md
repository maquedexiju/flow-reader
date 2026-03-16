# iOS 文本选择调试指南

## 已添加的调试日志

### 1. useTextSelection.ts 调试日志

已添加以下调试信息：
- `selectionchange` 事件：记录 selection 对象详情、文本内容、选区状态
- `contextmenu` 事件：记录系统菜单触发
- `touchmove` 事件：在有选中时记录触摸信息
- `touchend` 事件：记录触摸结束时的 selection 状态

### 2. Reader.tsx 调试日志

已添加以下调试信息：
- `click` 事件：记录点击坐标、目标元素、当前 selection 状态
- 点击位置分析：记录是左侧/右侧/中间区域
- 翻页操作：记录何时阻止默认行为

---

## 调试步骤

### 第一步：打开 iOS Safari Web Inspector

1. **在 iOS 设备上启用开发者模式**
   - 设置 → Safari → 高级 → 开启"网页检查器"

2. **在 Mac 上连接 iOS 设备**
   - 使用 USB 连接 iOS 设备到 Mac
   - 打开 Mac 的 Safari
   - 菜单栏：开发 → [你的设备名] → [你的网页]

3. **打开控制台**
   - 点击"控制台"标签页
   - 确保日志级别包含"日志"

### 第二步：重现问题并观察日志

#### 测试场景 1：初始文本选择
1. 长按文本创建选区
2. 观察控制台输出：
   ```
   [iOS Debug] selectionchange triggered: { ... }
   ```
3. 检查：
   - `hasSelection` 是否为 `true`
   - `text` 是否包含选中的文本
   - `isCollapsed` 是否为 `false`

#### 测试场景 2：拖动选择助手（蓝色圆点）
1. 长按创建选区后，尝试拖动左侧或右侧的蓝色选择助手
2. 观察控制台输出：
   ```
   [iOS Debug] touchmove during selection: { ... }
   [iOS Debug] iframe click event: { ... }
   [iOS Debug] Click position analysis: { ... }
   ```
3. **关键检查点**：
   - `touchmove` 事件是否触发？
   - `click` 事件是否在拖动时触发？
   - `click` 事件中 `hasSelection` 是否为 `true`？
   - 是否有 `e.preventDefault()` 被调用？

#### 测试场景 3：点击翻页区域
1. 点击屏幕左侧或右侧边缘
2. 观察：
   ```
   [iOS Debug] Left side click, preventing default for prev page
   或
   [iOS Debug] Right side click, preventing default for next page
   ```
3. 确认翻页功能是否正常

### 第三步：分析日志

#### 情况 A：拖动选择助手时 `touchmove` 未触发
**可能原因**：
- 其他地方的 `touchmove` 事件阻止了默认行为
- CSS 属性阻止了触摸事件

**检查点**：
1. 检查 `useDisablePinchZooming.ts`：
   ```typescript
   const handleTouchMove = (event: TouchEvent) => {
     event.preventDefault()  // ← 这会阻止所有 touchmove
   }
   ```
   这个是全局的 `touchmove` 监听器，可能影响了选择助手的拖动。

2. **解决方案**：修改 `useDisablePinchZooming.ts`，在有文本选择时不阻止默认行为：
   ```typescript
   const handleTouchMove = (event: TouchEvent) => {
     const selection = win?.getSelection()
     if (!hasSelection(selection)) {
       event.preventDefault()
     }
   }
   ```

#### 情况 B：拖动选择助手时 `click` 事件触发并调用 `preventDefault()`
**问题分析**：
- 即使修复了之前的代码，如果点击位置在边缘区域，仍然会调用 `e.preventDefault()`
- 这会阻止选择助手的拖动

**检查日志**：
```
[iOS Debug] Click position analysis: {
  leftSide: true,  // 或 rightSide: true
  ...
}
[iOS Debug] Left side click, preventing default for prev page
```

**解决方案**：在 `click` 事件处理中，检测是否有文本选中，如果有则不处理翻页：
```typescript
if (isTouchScreen && container) {
  const currentSelection = iframe?.getSelection()
  if (hasSelection(currentSelection)) {
    // 有文本选择，不处理翻页
    console.log('[iOS Debug] Has text selection, skipping page turn')
    return
  }

  // ... 原来的翻页逻辑
}
```

#### 情况 C：完全没有任何日志
**可能原因**：
1. 页面未重新加载
2. 缓存问题
3. 代码未正确部署

**解决方案**：
1. 强制刷新页面（iOS Safari：长按刷新按钮 → "重新加载不使用缓存"）
2. 检查代码是否已保存并重新构建
3. 在控制台手动输入 `console.log('test')` 确认控制台工作正常

### 第四步：使用断点调试

#### 方法 1：在关键位置添加 `debugger` 语句
在 `useTextSelection.ts` 的 `selectionchange` 处理函数中添加：
```typescript
useEventListener(
  isTouchScreen ? win?.document : win,
  isTouchScreen ? 'selectionchange' : 'mouseup',
  () => {
    debugger  // ← 会在这里暂停
    const s = win?.getSelection()
    // ...
  },
)
```

#### 方法 2：在 Safari Web Inspector 中设置断点
1. 打开"资源"标签页
2. 找到 `useTextSelection.ts` 或编译后的 JS 文件
3. 点击行号设置断点
4. 触发事件时会自动暂停

### 第五步：检查 CSS 样式

某些 CSS 属性可能阻止文本选择的正常工作：

1. **检查 iframe 内容的样式**
   ```javascript
   // 在控制台执行
   var iframe = document.querySelector('iframe')
   var doc = iframe.contentDocument
   var body = doc.body
   console.log('Body styles:', {
     userSelect: window.getComputedStyle(body).userSelect,
     webkitUserSelect: window.getComputedStyle(body).webkitUserSelect,
     touchCallout: window.getComputedStyle(body).webkitTouchCallout,
     userDrag: window.getComputedStyle(body).webkitUserDrag
   })
   ```

2. **期望值**：
   - `userSelect`: `text` 或 `auto`
   - `webkitTouchCallout`: `none`（我们想要禁用系统菜单）
   - `userDrag`: 不应为 `none`

3. **如果发现 `user-select: none`**：
   检查 `apps/reader/src/styles/index.ts` 或相关的 CSS 文件，确保没有对文本内容应用 `user-select: none`。

---

## 常见问题排查表

| 症状 | 可能原因 | 检查方法 | 解决方案 |
|------|---------|---------|---------|
| 无法拖动选择助手 | `touchmove` 被全局阻止 | 查看 `useDisablePinchZooming.ts` | 有选中时不阻止 `touchmove` |
| 选择助手一动就全选 | `click` 事件干扰 | 检查 `click` 事件日志 | 有选中时不处理 `click` |
| 选择助手无法显示 | 系统菜单冲突 | 检查 `contextmenu` 事件 | 确保阻止系统菜单 |
| 选择后立即消失 | 其他事件处理重置 | 检查所有事件监听器 | 在选中时跳过其他处理 |
| 日志不输出 | 缓存/未重新加载 | 手动执行 `console.log` | 强制刷新页面 |

---

## 进一步调试工具

### 1. 创建测试页面
在项目中创建一个简单的测试页面，只包含基本的文本选择功能，排除其他干扰：

```typescript
// apps/reader/src/pages/test-selection.tsx
export default function TestSelection() {
  return (
    <div style={{
      padding: '20px',
      fontSize: '18px',
      lineHeight: '1.6',
      userSelect: 'text',
      WebkitUserSelect: 'text'
    }}>
      <h1>测试文本选择</h1>
      <p>这是一段用于测试的文本。请在 iOS 上长按选择这段文字，然后尝试拖动选择助手。</p>
      <p>如果能正常拖动，说明基础功能正常，问题可能在其他代码中。</p>
    </div>
  )
}
```

### 2. 使用 iOS 模拟器（如果使用 Xcode）
- Xcode → Window → Devices and Simulators
- 选择一个 iOS 模拟器运行
- 使用 Safari 连接到模拟器进行调试

### 3. 使用第三方工具
- **VConsole**: 移动端调试工具
  ```bash
  npm install vconsole
  ```
  在入口文件添加：
  ```typescript
  import VConsole from 'vconsole'
  if (isTouchScreen) {
    new VConsole()
  }
  ```

---

## 问题记录模板

当你发现新问题时，记录以下信息：

```
### 问题描述
[简要描述问题]

### 复现步骤
1.
2.
3.

### 期望行为
[应该发生什么]

### 实际行为
[实际发生了什么]

### 相关日志
```
粘贴控制台日志
```

### 环境信息
- iOS 版本:
- Safari 版本:
- 设备型号:
```

---

## 下一步行动

根据日志分析结果，可能需要：

1. **修改 `useDisablePinchZooming.ts`** - 仅在无选中时阻止 `touchmove`
2. **修改 `Reader.tsx` 的 click 处理** - 有选中时不处理翻页
3. **检查 CSS 样式** - 确保没有 `user-select: none`
4. **测试简化场景** - 创建最小测试用例验证基础功能

请按照上述步骤进行调试，并将日志结果反馈给我，我会根据具体情况提供进一步的解决方案。
