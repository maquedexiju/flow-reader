# Free-Note 功能设计文档

## 1. 概述

Free-note（自由笔记）是 EPUB 阅读器中的一种新型笔记类型，允许用户在阅读过程中为当前章节添加独立的笔记内容，无需选中文本。根据最新需求调整，设计重点突出"标题"作为核心内容，并采用全局悬浮框进行统一操作。

## 2. 与现有标注系统的对比

### 2.1 核心差异

| 维度 | 标注 (Annotation) | Free-Note |
|------|------------------|-----------|
| **触发方式** | 选中文本后弹出菜单创建 | 点击按钮直接创建 |
| **关联对象** | 必须绑定到具体文本选中区域 | 关联当前章节（可选全书） |
| **位置引用** | `cfi` 精确定位到段落/句子 | `href` 关联到章节 |
| **原文引用** | `text` 字段存储被标注的原文 | `text` 字段存储笔记标题 |
| **内容字段** | `notes` 存储简短批注 | `notes` 存储完整笔记内容 |
| **内容长度** | 短批注为主 | 支持长文笔记 |
| **删除行为** | 清除书中高亮 + CFI 缓存 | 仅删除笔记本身 |

### 2.2 使用场景

- **标注**：「这段话很重要」→ 高亮 + 简短批注
- **Free-Note**：「读完这一章的感想/总结」→ 独立笔记

---

## 3. 数据结构

### 3.1 Annotation 类型扩展

```typescript
interface Annotation {
  id: string
  type: 'highlight' | 'note' | 'underline' | 'free-note'  // 新增 free-note
  text: string        // free-note: 笔记标题（默认章节名）
  notes: string       // free-note: 完整笔记内容
  cfi?: string        // free-note: 不需要（没有精确位置）
  href?: string       // free-note: 章节 href
  color?: string      // free-note: 'gray'
  spine?: {
    index: number
    title: string
    path: string[]
  }
  createAt: number
  updatedAt: number
  percent?: number    // free-note: 可选
}
```

### 3.2 数据存储

- **复用现有存储**：free-note 作为 `Annotation` 的一种 type，直接存入 `book.annotations` 数组
- **无需独立表**：统一导出、统一管理

---

## 4. UI 设计

### 4.1 入口位置（根据新需求调整）

#### 4.1.1 阅读器顶部面包屑（唯一入口）

根据新需求，**仅保留阅读器顶部面包屑位置的前边**作为添加笔记的入口：

```
┌──────────────────────────────────────────────────────────────┐
│  [📝]  第一章 / 第二节 / 认知偏差    下一章 [>]    12 / 45    │
└──────────────────────────────────────────────────────────────┘
```

- **[📝]** 按钮位于面包屑导航的最前面
- 点击后为当前章节创建或编辑 free-note
- **移除了**目录面板和标注面板中的其他入口点

#### 4.1.2 简化入口说明

- **单一入口原则**：所有free-note操作都通过顶部[📝]按钮进行
- **智能识别**：如果当前章节已有free-note，点击按钮将编辑现有笔记
- **全局操作**：使用统一的全局悬浮框进行创建和编辑

### 4.2 列表项展示（突出标题设计）

根据新需求，**突出"标题"作为核心内容**：

```
┌─────────────────────────────────────────┐
│ Free-Note（标题为核心）                  │
│ [📝] **认知偏差总结** ← 标题作为主要内容   │
│       本章主要讨论了认知偏差的形成...    │
│       📍 第三章  [编辑] [删除]           │
└─────────────────────────────────────────┘
```

**设计变更要点**：
- 标题字段成为主要内容展示区域
- 内容预览作为辅助信息
- 保持简洁的视觉层次

### 4.3 全局悬浮框编辑器（统一操作界面）

根据新需求，**所有编辑和添加操作都通过全局悬浮框进行**：

```
全局悬浮框 - Free-Note 编辑器
┌─────────────────────────────────────┐
│ 编辑笔记 ✕                           │
│                                     │
│ 标题（核心输入区域）                 │
│ ┌─────────────────────────────────┐ │
│ │ 认知偏差总结                     │ │
│ └─────────────────────────────────┘ │
│                                     │
│ 内容（详细笔记）                     │
│ ┌─────────────────────────────────┐ │
│ │ 本章主要讨论了认知偏差的形成...  │ │
│ │ 1. 确认偏差的定义                │ │
│ │ 2. 实际应用场景                  │ │
│ └─────────────────────────────────┘ │
│                                     │
│    [取消]            [保存]         │
└─────────────────────────────────────┘
```

**全局悬浮框特性**：
- 统一所有free-note操作的入口
- 模态对话框，覆盖整个界面
- 支持键盘快捷键（ESC关闭）
- 自动聚焦标题输入框

---

## 5. 事件流程

### 5.1 创建流程（新需求优化）

```
简化后的 Free-Note 创建/编辑流程:
用户点击顶部 [📝] 按钮
  → 检查当前章节是否已有free-note
  → 如果有 → 打开全局悬浮框并加载现有内容
  → 如果没有 → 打开全局悬浮框，预填充章节标题
  → 用户编辑标题（核心）和内容
  → 点击保存 → 创建或更新annotation
  → 触发Valtio snapshot更新
  → 关闭全局悬浮框
```

**流程优化说明**：
- 单一入口：所有操作都通过顶部按钮
- 智能识别：自动判断是创建还是编辑
- 统一界面：全局悬浮框处理所有交互

### 5.2 点击行为（新需求调整）

```typescript
// Free-Note 点击行为（标注面板中）
onClick(freeNoteItem) {
  // 1. 如果有 href，跳转到章节
  if (annotation.href) {
    focusedBookTab.display(annotation.href)
  }

  // 2. 打开全局悬浮框进行编辑
  reader.openFreeNoteDialog({
    tab: focusedBookTab,
    annotation: annotation
  })
}

// 顶部按钮点击行为
onClickTopNoteButton() {
  const currentChapter = getCurrentNavItem()
  const existingNote = findExistingFreeNote(currentChapter.href)
  
  if (existingNote) {
    // 编辑现有笔记
    reader.openFreeNoteDialog({
      tab: focusedBookTab,
      annotation: existingNote
    })
  } else {
    // 创建新笔记
    reader.openFreeNoteDialog({
      tab: focusedBookTab,
      chapterTitle: currentChapter.label,
      chapterHref: currentChapter.href
    })
  }
}
```

### 5.3 删除行为

```typescript
// 高亮标注删除
onDelete(highlightItem) {
  // 1. 从 annotations 数组移除
  book.annotations = annotations.filter(a => a.id !== id)

  // 2. 清除书中高亮（EPUB 内部渲染）
  annotations.undraw(id)

  // 3. 清除 CFI 引用缓存
  reader.purgeCfiCache(id)
}

// Free-Note 删除
onDelete(freeNoteItem) {
  // 1. 从 annotations 数组移除
  book.annotations = annotations.filter(a => a.id !== id)
  // 2. 无需清理高亮/C FI
}
```

### 5.4 导出行为（支持新格式）

```typescript
const exportToMarkdown = (annotations: Annotation[]) => {
  const highlights = annotations.filter(a =>
    a.type === 'highlight' || a.type === 'note' || a.type === 'underline'
  )
  const freeNotes = annotations.filter(a => a.type === 'free-note')

  // 高亮标注导出格式
  const highlightMarkdown = highlights.map(h =>
    `### ${h.spine?.title}\n> ${h.text}\n\n${h.notes || ''}`
  ).join('\n\n')

  // Free-Note 导出格式（突出标题）
  const freeNoteMarkdown = freeNotes.map(n =>
    `## ${n.text || '自由笔记'}\n\n${n.notes}\n\n${n.spine?.title ? `_关联章节：${n.spine.title}_` : ''}`
  ).join('\n\n')

  return highlightMarkdown + '\n\n---\n\n' + freeNoteMarkdown
}
```

**导出格式调整**：
- Free-note标题使用二级标题（##）突出显示
- 更好地体现标题作为核心内容的设计理念

---

## 6. 需要实现的文件修改

### 6.1 代码文件（根据新需求调整）

```
flow/apps/reader/
├── src/annotation/index.ts           # 扩展 Annotation 类型（type 添加 'free-note'）
├── src/components/viewlets/AnnotationView.tsx  # 支持free-note显示和编辑
├── src/components/FreeNoteDialog.tsx # 新增：全局悬浮框组件
├── src/components/Reader.tsx         # 添加顶部笔记按钮和对话框集成
├── src/models/reader.ts              # 添加free-note相关方法
└── src/locales/                      # 更新翻译文件
```

**新增文件**：
- `FreeNoteDialog.tsx`: 全局悬浮框组件，统一处理创建和编辑
- 移除了分散的创建入口，集中到单一顶部按钮

### 6.2 翻译文件

```
flow/apps/reader/locales/
├── zh-CN.ts  # 添加:
│   ├── 'annotation.free_note': '自由笔记'
│   ├── 'annotation.add_free_note': '添加自由笔记'
│   ├── 'annotation.edit_free_note': '编辑笔记'
│   └── 'annotation.global_note': '全书笔记'
├── en-US.ts  # 同上
└── ja-JP.ts  # 同上
```

---

## 7. 实现计划（根据新需求调整）

### Phase 1: 核心数据结构
- [x] 扩展 Annotation 类型，添加 `'free-note'`
- [x] 添加翻译字符串

### Phase 2: 统一入口设计
- [x] 简化入口：仅保留阅读器顶部面包屑前的 [📝] 按钮
- [x] 移除目录面板和标注面板中的分散入口
- [x] 实现智能识别：自动判断创建或编辑

### Phase 3: 全局悬浮框系统
- [x] 创建 FreeNoteDialog 全局悬浮框组件
- [x] 集成到 Reader 组件中
- [x] 支持键盘快捷键（ESC关闭）
- [x] 自动聚焦标题输入框

### Phase 4: 标题核心设计
- [x] 调整UI突出标题作为主要内容
- [x] 更新导出格式，标题使用二级标题
- [x] 优化列表展示，标题作为首要信息

### Phase 5: 事件处理优化
- [x] 统一的事件处理：通过全局悬浮框处理所有操作
- [x] 简化状态管理：使用reader全局状态管理对话框
- [x] 优化点击行为：标注面板中点击直接打开编辑

### Phase 6: 测试验证
- [ ] 顶部按钮创建笔记
- [ ] 顶部按钮编辑现有笔记
- [ ] 全局悬浮框操作流畅性
- [ ] 标注面板中编辑功能
- [ ] 导出格式验证

---

## 8. 技术要点

### 8.1 自动关联当前章节

```typescript
const handleAddNote = () => {
  const currentChapter = focusedBookTab.currentNavItem
  const location = focusedBookTab.location

  createFreeNote({
    chapter: currentChapter,
    href: location?.start.href,
    index: location?.start.index,
  })
}
```

### 8.2 编辑器状态管理

```typescript
// 使用本地 state 或 Valtio
const [editorOpen, setEditorOpen] = useState(false)
const [selectedAnnotation, setSelectedAnnotation] = useState<Annotation | null>(null)

// 保存时更新
const saveFreeNote = (id: string, updates: { text?: string; notes?: string }) => {
  const currentAnnotations = snapshot(focusedBookTab.book.annotations)
  focusedBookTab.updateBook({
    annotations: currentAnnotations.map(a =>
      a.id === id ? { ...a, ...updates, updatedAt: Date.now() } : a
    ),
  })
  setEditorOpen(false)
}
```

### 8.3 列表分组逻辑

```typescript
// 按章节分组标注
const groupByChapter = (annotations: Annotation[]) => {
  const groups = new Map<string, Annotation[]>()

  annotations.forEach(anno => {
    const key = anno.spine?.title || '未关联'
    if (!groups.has(key)) {
      groups.set(key, [])
    }
    groups.get(key)!.push(anno)
  })

  return groups
}
```

---

## 9. 未来扩展

- [ ] 标签系统（跨书籍索引）
- [ ] Markdown 富文本编辑
- [ ] 笔记层级/嵌套
- [ ] 双向链接（笔记 ↔ 笔记）
- [ ] 全文搜索（笔记内容）

---

## 10. 需求变更总结

### 10.1 主要变更点

根据用户新需求，设计进行了以下关键调整：

1. **入口简化**：从多个入口点简化为单一入口
   - 原设计：阅读器工具栏、目录面板、标注面板都有入口
   - 新设计：仅保留阅读器顶部面包屑前的 [📝] 按钮

2. **操作统一**：所有操作通过全局悬浮框进行
   - 原设计：分散的编辑界面
   - 新设计：统一的全局悬浮框处理创建和编辑

3. **内容重点**：突出标题作为核心内容
   - 原设计：标题和内容并重
   - 新设计：标题作为主要内容，内容为辅助

4. **用户体验优化**：
   - 智能识别：自动判断创建或编辑现有笔记
   - 一键操作：减少用户决策成本
   - 统一界面：降低学习成本

### 10.2 实现状态

✅ **已完成**：
- 全局悬浮框组件（FreeNoteDialog）
- 顶部按钮集成
- 标题核心设计
- 统一事件处理
- 导出格式优化

### 10.3 后续优化方向

- [ ] 支持Markdown富文本编辑
- [ ] 添加标签系统
- [ ] 全文搜索笔记内容
- [ ] 笔记模板功能

---

*文档创建时间：2026-03-05*  
*最后更新时间：2026-03-05*  
*版本：v2.0（根据新需求调整）*
