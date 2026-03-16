# Valtio 状态管理最佳实践

本文档整理了 Flow 项目中使用 Valtio 进行状态管理的最佳实践，特别是组件内直接更新状态的场景。

## 核心概念

Valtio 是一个轻量级的状态管理库，通过 Proxy 实现响应式状态管理。在 Flow 项目中，我们主要使用以下 API：

- `proxy()` - 创建响应式状态对象
- `useSnapshot()` - 在组件中使用状态快照
- `subscribe()` - 订阅状态变化
- `ref()` - 标记非响应式引用
- `snapshot()` - 获取状态的不可变快照

## 状态结构设计

### 1. 使用类定义状态模型

Flow 项目采用类来定义复杂的状态模型，这样可以：
- 封装业务逻辑
- 提供方法进行状态更新
- 保持类型安全

```typescript
export class BookTab extends BaseTab {
  epub?: Book
  iframe?: Window & AsRef
  rendition?: Rendition & { manager?: any }
  
  // 业务方法
  updateBook(changes: Partial<BookRecord>) {
    // 状态更新逻辑
  }
  
  putAnnotation(/* 参数 */) {
    // 添加注释
  }
}
```

### 2. 创建全局状态实例

```typescript
export const reader = proxy(new Reader())

// 提供自定义 hook
export function useReaderSnapshot() {
  return useSnapshot(reader)
}
```

## 组件内直接更新状态的模式

### 模式 1: 直接修改状态属性

这是最简单直接的方式，适用于简单状态更新：

```typescript
// 在组件中直接修改
function MyComponent() {
  const { focusedGroup } = useReaderSnapshot()
  
  const handleSelect = (index: number) => {
    // 直接修改状态
    reader.selectGroup(index)
  }
  
  return (
    <button onClick={() => handleSelect(0)}>
      Select Group
    </button>
  )
}
```

### 模式 2: 使用方法封装复杂更新

对于复杂的状态更新，应该在类中定义专门的方法：

```typescript
// 在 BookTab 类中定义更新方法
updateBook(changes: Partial<BookRecord>) {
  changes = {
    ...changes,
    updatedAt: Date.now(),
  }
  
  // 逐个属性赋值，确保 Valtio 能追踪变化
  const book = this.book
  if (changes.cfi) book.cfi = changes.cfi
  if (changes.percentage) book.percentage = changes.percentage
  if (changes.annotations) {
    // 数组更新：先清空再重新添加
    const annotations = book.annotations
    annotations.length = 0
    changes.annotations.forEach((ann) => annotations.push(ann))
  }
  
  // 持久化到数据库
  db?.books.update(this.book.id, changes)
}

// 在组件中使用
function BookControls({ tab }: { tab: BookTab }) {
  const handleUpdate = () => {
    // 调用封装好的方法
    tab.updateBook({ cfi: 'new-cfi', percentage: 0.5 })
  }
  
  return <button onClick={handleUpdate}>Update</button>
}
```

### 模式 3: 数组更新的最佳实践

数组更新需要特别注意，直接替换数组会导致 Valtio 无法追踪变化：

```typescript
// ❌ 错误：直接替换数组
this.book.annotations = newAnnotations

// ✅ 正确：使用快照和扩展运算符
const newAnnotations = [...snapshot(this.book.annotations), annotation]
this.updateBook({ annotations: newAnnotations as any })

// ✅ 正确：清空后重新添加
const annotations = book.annotations
annotations.length = 0
changes.annotations.forEach((ann) => annotations.push(ann))

// ✅ 正确：替换特定索引的元素
const newAnnotations = [...snapshot(this.book.annotations)]
newAnnotations[i] = updatedAnnotation
this.updateBook({ annotations: newAnnotations as any })
```

### 模式 4: 使用 ref 避免响应式

对于不需要响应式的对象（如 DOM 引用、大型对象），使用 `ref`：

```typescript
// 在类中使用 ref
export class BookTab extends BaseTab {
  epub?: Book & AsRef  // 标记为非响应式
  iframe?: Window & AsRef
  
  async render(el: HTMLDivElement) {
    this.epub = ref(await fileToEpub(file.file))  // 使用 ref 包装
  }
}
```

## 组件中使用状态

### 使用 useSnapshot 获取状态

```typescript
// 在组件中使用状态
function ReaderGroup({ index }: { index: number }) {
  // 获取 group 的快照
  const group = reader.groups[index]!
  const { tabs, selectedIndex } = useSnapshot(group)
  
  // 获取 reader 的快照
  const { focusedIndex } = useReaderSnapshot()
  
  return (
    <div>
      {tabs.map((tab, i) => (
        <Tab key={tab.id} active={i === selectedIndex} />
      ))}
    </div>
  )
}
```

### 避免在 useSnapshot 中解构

```typescript
// ❌ 避免：解构会导致失去响应性
const { epub, rendition } = useSnapshot(tab)

// ✅ 正确：保持对象引用
const tabSnapshot = useSnapshot(tab)
const { epub, rendition } = tabSnapshot
```

## 状态更新优化

### 1. 批量更新

Valtio 会自动批量处理同步更新：

```typescript
// 这些更新会被自动批量处理
function updateMultiple() {
  tab.keyword = 'new keyword'
  tab.activeResultID = 'result-1'
  tab.results = newResults
}
```

### 2. 异步更新处理

对于异步操作，使用快照确保数据一致性：

```typescript
async search(keyword = this.keyword) {
  return new Promise<IMatch[] | undefined>((resolve) => {
    requestIdleCallback(() => {
      if (!keyword) {
        resolve(undefined)
        return
      }
      
      // 使用快照获取当前状态
      const currentKeyword = snapshot(this).keyword
      if (currentKeyword !== keyword) return
      
      // 处理搜索结果
      const results: IMatch[] = []
      resolve(results)
    })
  })
}
```

### 3. 防抖和节流

对于频繁更新的操作，使用防抖/节流：

```typescript
import { debounce } from '@github/mini-throttle/decorators'

class BookTab {
  keyword = ''
  
  setKeyword(keyword: string) {
    if (this.keyword === keyword) return
    this.keyword = keyword
    this.onKeywordChange()
  }
  
  // 防抖处理搜索
  @debounce(1000)
  async onKeywordChange() {
    this.results = await this.search()
  }
}
```

## 调试和开发

### 1. 状态订阅调试

```typescript
// 订阅状态变化进行调试
subscribe(reader, () => {
  console.log('Reader state changed:', snapshot(reader))
})

subscribe(reader.focusedGroup!, () => {
  console.log('Group state changed:', snapshot(reader.focusedGroup))
})
```

### 2. 开发工具

在开发环境中，可以将状态挂载到 window 对象：

```typescript
if (!IS_SERVER) {
  window.reader = reader
}
```

## 常见陷阱和解决方案

### 1. 构造函数中避免订阅

```typescript
// ❌ 错误：在构造函数中订阅会导致问题
constructor(public book: BookRecord) {
  super(book.id, book.name)
  // 不要在这里订阅 db.books，会导致非响应式更新
}

// ✅ 正确：在需要时进行订阅
async loadBook() {
  // 在方法中进行订阅
}
```

### 2. 避免直接修改快照

```typescript
// ❌ 错误：直接修改快照
const snap = useSnapshot(tab)
snap.book.cfi = 'new-cfi'  // 这不会生效

// ✅ 正确：直接修改原始对象
tab.book.cfi = 'new-cfi'
```

### 3. 数组和对象的正确更新

```typescript
// ❌ 错误：直接替换对象
this.book = { ...this.book, cfi: 'new-cfi' }

// ✅ 正确：逐个属性更新
this.book.cfi = 'new-cfi'

// ❌ 错误：直接替换数组
this.book.annotations = [...this.book.annotations, newAnnotation]

// ✅ 正确：使用 push 或重新赋值
this.book.annotations.push(newAnnotation)
```

## 进阶模式和最佳实践

### 1. 选择性重渲染优化

Valtio 的代理机制允许组件只订阅它们实际使用的属性，这比传统的状态管理库更加精确：

```typescript
// 组件只会在 activeTab 变化时重新渲染
function TabNavigation() {
  const { ui } = useSnapshot(reader)
  return ui.activeTab ? <div>Sidebar content</div> : null
}

// 组件只会在 data 变化时重新渲染
function UsersList() {
  const { data } = useSnapshot(reader)
  return data.users.map(user => <div key={user.id}>{user.name}</div>)
}
```

### 2. 计算属性（Computed Properties）

使用 `derive` 创建自动更新的计算属性：

```typescript
import { derive } from 'valtio/utils'

const state = proxy({
  books: [],
  filter: '',
  sortBy: 'name'
})

// 计算属性会自动缓存，只在依赖变化时重新计算
const computed = derive({
  filteredBooks: (get) => {
    const { books, filter, sortBy } = get(state)
    return books
      .filter(book => book.title.includes(filter))
      .sort((a, b) => a[sortBy].localeCompare(b[sortBy]))
  },
  bookCount: (get) => get(computed).filteredBooks.length
})
```

### 3. 模块化状态架构

将状态按功能模块组织，提高可维护性：

```typescript
// 创建模块化的状态工厂
const createFeatureState = <T>(initialState: T) => {
  const state = proxy({
    ...initialState,
    loading: false,
    error: null,
    lastUpdated: null,
  })

  const actions = {
    setLoading: (loading: boolean) => { state.loading = loading },
    setError: (error: string | null) => { state.error = error },
    reset: () => Object.assign(state, initialState),
  }

  return { state, actions }
}

// 使用模块化状态
const bookModule = createFeatureState({
  currentBook: null,
  bookmarks: [],
  progress: 0,
})

const annotationModule = createFeatureState({
  annotations: [],
  activeAnnotation: null,
})
```

### 4. 性能优化：批量更新

使用 `batch` 减少不必要的重渲染：

```typescript
import { batch } from 'valtio'

const updateBookProgress = (bookId: string, progress: number) => {
  batch(() => {
    const book = reader.focusedBookTab?.book
    if (book) {
      book.progress = progress
      book.lastReadAt = Date.now()
      book.updatedAt = Date.now()
    }
  })
}
```

### 5. 状态持久化

实现 localStorage 持久化：

```typescript
const createPersistedState = <T>(key: string, initialState: T) => {
  const loadState = (): T => {
    try {
      const saved = localStorage.getItem(key)
      return saved ? JSON.parse(saved) : initialState
    } catch (error) {
      console.warn(`Failed to load state for ${key}:`, error)
      return initialState
    }
  }

  const state = proxy(loadState())
  
  // 防抖保存
  let saveTimeout: NodeJS.Timeout
  subscribe(state, () => {
    clearTimeout(saveTimeout)
    saveTimeout = setTimeout(() => {
      try {
        localStorage.setItem(key, JSON.stringify(state))
      } catch (error) {
        console.error(`Failed to persist state for ${key}:`, error)
      }
    }, 500)
  })

  return state
}

// 使用持久化状态
const settingsState = createPersistedState('app-settings', {
  theme: 'light',
  fontSize: 16,
  fontFamily: 'serif',
})
```

### 6. 开发调试工具

在开发环境中添加调试功能：

```typescript
// 开发环境调试工具
if (process.env.NODE_ENV === 'development') {
  // 状态变化日志
  subscribe(reader, (ops) => {
    console.group('📊 Reader State Change')
    console.log('Operations:', ops)
    console.log('Current state:', snapshot(reader))
    console.groupEnd()
  })

  // 时间旅行调试
  let stateHistory: any[] = []
  subscribe(reader, () => {
    stateHistory.push(snapshot(reader))
    if (stateHistory.length > 50) stateHistory.shift()
  })

  // 暴露到全局对象
  if (!IS_SERVER) {
    window.__VALTIO_DEBUG__ = {
      reader,
      snapshot: () => snapshot(reader),
      history: stateHistory,
      restore: (index: number) => {
        if (stateHistory[index]) {
          Object.assign(reader, stateHistory[index])
        }
      }
    }
  }
}
```

### 7. 错误边界和恢复

实现状态错误处理：

```typescript
const createSafeState = <T>(initialState: T, key?: string) => {
  const state = proxy(initialState)
  
  if (key) {
    // 错误恢复机制
    subscribe(state, () => {
      try {
        const snap = snapshot(state)
        // 验证状态完整性
        validateState(snap)
      } catch (error) {
        console.error('State validation failed:', error)
        // 恢复到初始状态
        Object.assign(state, initialState)
      }
    })
  }
  
  return state
}
```

### 8. 测试策略

为 Valtio 状态编写测试：

```typescript
import { snapshot } from 'valtio'

describe('BookTab State', () => {
  let tab: BookTab
  
  beforeEach(() => {
    tab = new BookTab({
      id: 'test-book',
      name: 'Test Book',
      cfi: '',
      percentage: 0,
      annotations: [],
      definitions: [],
      configuration: {},
      createdAt: Date.now(),
      updatedAt: Date.now(),
    })
  })

  test('should update book progress', () => {
    tab.updateBook({ percentage: 0.5, cfi: 'test-cfi' })
    
    const currentState = snapshot(tab.book)
    expect(currentState.percentage).toBe(0.5)
    expect(currentState.cfi).toBe('test-cfi')
  })

  test('should add annotation correctly', () => {
    const annotation = {
      id: 'test-annotation',
      cfi: 'test-cfi',
      text: 'Test text',
      type: 'highlight' as const,
      color: 'yellow' as const,
    }
    
    tab.putAnnotation('highlight', 'test-cfi', 'yellow', 'Test text')
    
    const currentState = snapshot(tab.book)
    expect(currentState.annotations).toHaveLength(1)
    expect(currentState.annotations[0].text).toBe('Test text')
  })
})
```

## 常见陷阱和解决方案（进阶版）

### 1. 避免在 useSnapshot 中解构

```typescript
// ❌ 错误：解构会导致失去细粒度订阅
const { book, rendition } = useSnapshot(tab)

// ✅ 正确：按需订阅
const bookSnapshot = useSnapshot(tab.book)
const renditionSnapshot = useSnapshot(tab.rendition)

// ✅ 最佳：只订阅需要的属性
const { title } = useSnapshot(tab.book)
```

### 2. 避免重新分配对象引用

```typescript
// ❌ 错误：重新分配会丢失响应性
this.book = { ...this.book, cfi: 'new-cfi' }

// ✅ 正确：直接修改属性
this.book.cfi = 'new-cfi'

// ❌ 错误：重新分配整个对象
userStore.data = newUserData

// ✅ 正确：逐个属性更新
Object.assign(userStore.data, newUserData)
```

### 3. 避免在渲染中直接访问代理

```typescript
// ❌ 错误：直接访问代理对象
function MyComponent() {
  return <div>{reader.focusedTab?.book.title}</div>  // 不会触发重渲染
}

// ✅ 正确：使用 useSnapshot
function MyComponent() {
  const { focusedTab } = useSnapshot(reader)
  return <div>{focusedTab?.book.title}</div>
}
```

### 4. 处理循环引用

```typescript
// 使用 ref 避免循环引用
class BookTab {
  parent?: Group & AsRef
  
  setParent(group: Group) {
    this.parent = ref(group)  // 避免循环引用
  }
}
```

## 性能优化清单

### 渲染优化
- [ ] 使用细粒度订阅，只订阅组件需要的属性
- [ ] 避免在 useSnapshot 中解构大对象
- [ ] 使用计算属性缓存复杂计算
- [ ] 使用 batch 进行批量更新

### 内存优化
- [ ] 使用 ref 包装大型对象和非响应式数据
- [ ] 及时清理不再需要的状态
- [ ] 避免在状态中存储大型二进制数据

### 开发体验优化
- [ ] 添加状态变化日志
- [ ] 实现状态持久化
- [ ] 提供开发调试工具
- [ ] 编写完整的测试用例

## 项目实战建议

### 第一周：基础迁移
1. 将现有的 useState 状态迁移到 Valtio
2. 创建基础的状态结构和 action
3. 在 2-3 个组件中实现 useSnapshot

### 第二周：进阶优化
1. 实现计算属性和模块化状态
2. 添加状态持久化
3. 优化重渲染性能

### 第三周：生产就绪
1. 添加错误处理和恢复机制
2. 实现完整的测试覆盖
3. 添加开发调试工具

## 总结

基于业界最佳实践，Flow 项目中使用 Valtio 的核心原则：

1. **单一数据源**：所有状态集中在 Valtio proxy 中
2. **直接修改**：避免不可变更新，直接修改状态属性
3. **细粒度订阅**：组件只订阅需要的属性
4. **模块化设计**：按功能模块组织状态
5. **性能优先**：使用 batch、ref 等优化性能
6. **开发友好**：添加调试工具和错误处理
7. **测试驱动**：为状态逻辑编写完整测试

这些实践确保了状态管理既简单又高效，同时保持了代码的可维护性和可扩展性。