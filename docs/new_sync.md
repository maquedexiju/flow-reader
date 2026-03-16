# 新版同步设计文档

## 概述

本文档描述 Flow 阅读器书籍和数据的同步机制改进方案。核心变更：
1. **书籍（EPUB 文件）**：WebDAV 作为备份存储，支持上传和下载，本地删除不影响云端
2. **数据（data.json）**：基于时间戳的增量同步，仅变更数据更新时间戳

---

## 一、书籍同步设计

### 1.1 核心原则

| 操作 | 行为 |
|------|------|
| 本地添加书籍 | 自动上传到 WebDAV |
| 本地删除书籍 | **不删除**云端备份 |
| 云端添加书籍 | 可手动下载到本地 |
| 云端删除书籍 | 不适用（云端只作为备份） |

### 1.2 同步方向

```
┌─────────────────┐         ┌─────────────────┐
│    本地存储      │         │   WebDAV 云端    │
│  (IndexedDB)    │         │   (备份存储)     │
│                 │         │                 │
│  + 添加书籍 ─────┼────────►│  上传 EPUB       │
│                 │         │                 │
│  - 删除书籍 ─┐  │         │  (保留备份)      │
│              │  │         │                 │
│  ? 缺失书籍 ◄─┼─────────┼── 下载 EPUB       │
│              │  │         │                 │
└───────────────┘  │         └─────────────────┘
                   │
                   └──► 本地删除不影响云端备份
```

### 1.3 阅读进度和翻页同步

**重要：阅读进度（翻页位置）只在以下时机同步到云端：**

1. **关闭阅读器时** - 用户退出书籍阅读界面
2. **关闭网页/应用时** - 页面卸载前触发最终同步

日常翻页操作只在本地更新，不实时同步到云端，减少网络请求频率。

**标注（annotations）和定义（definitions）仍然实时同步**，当用户添加/删除标注时立即同步到云端。

### 1.4 书籍上传逻辑

```typescript
/**
 * 添加书籍时自动上传到云端
 */
export async function addBook(file: File): Promise<BookRecord> {
  // 1. 计算文件哈希作为 ID
  const fileHash = await hashFile(file)

  // 2. 检查本地是否已存在（去重）
  const existingBook = await db?.books.get(fileHash)
  if (existingBook) {
    return existingBook  // 已存在，直接返回
  }

  // 3. 保存到本地 IndexedDB
  const book = await saveBookToLocal(file)

  // 4. 自动上传到 WebDAV
  await uploadEpubToWebdav(book, file)

  // 5. 更新 data.json
  await uploadData()

  return book
}
```

### 1.5 书籍删除逻辑

```typescript
/**
 * 删除书籍：只删除本地，保留云端备份
 */
export async function deleteBook(bookId: string): Promise<void> {
  // 1. 只删除本地数据
  await db?.books.delete(bookId)
  await db?.covers.delete(bookId)
  await db?.files.delete(bookId)

  // 2. 更新 data.json（反映本地状态）
  await uploadData()

  // ⚠️ 注意：不删除云端 EPUB 文件
  // 云端备份保留，可随时恢复
}
```

### 1.6 书籍下载逻辑

```typescript
/**
 * 从云端下载缺失的书籍
 */
export async function downloadMissingBooks(): Promise<{
  downloaded: string[]
  failed: { name: string; error: string }[]
}> {
  // 1. 获取云端 EPUB 列表
  const remoteEpubs = await scanRemoteEpubs()

  // 2. 获取本地书籍列表
  const localBooks = await db?.books.toArray() ?? []
  const localNames = new Set(
    localBooks.map(b => b.name.replace(/\.epub$/i, ''))
  )

  // 3. 找出缺失的书籍
  const missing = remoteEpubs.filter(
    epub => !localNames.has(epub.bookName)
  )

  // 4. 下载缺失的书籍
  const downloaded: string[] = []
  const failed: { name: string; error: string }[] = []

  for (const epub of missing) {
    try {
      const file = await downloadEpub(epub)
      await addBook(file)  // 这会触发上传检查，但会因哈希重复而跳过
      downloaded.push(epub.name)
    } catch (error) {
      failed.push({ name: epub.name, error: (error as Error).message })
    }
  }

  return { downloaded, failed }
}
```

### 1.7 用户界面

```
图书馆页面
├── 书籍列表（仅显示本地书籍）
│   └── 每本书显示云同步状态图标
│       ├── ✓  已同步（本地和云端都有）
│       └── ⚠️  云端版本更新
│
├── [同步云端书籍] 按钮
│   └── 点击后：
│       1. 扫描云端 EPUB
│       2. 对比本地列表
│       3. 显示待下载列表（弹框）
│       4. 用户确认后下载
│
└── [上传选中书籍] 按钮（可选）
    └── 将本地书籍上传到云端备份
```

**重要：本地图书馆只显示已下载到本地的书籍，不显示仅在云端的书籍。**

---

## 二、data.json 同步设计

### 2.1 数据结构

```typescript
interface BookRecord {
  id: string              // 文件哈希
  name: string
  // ... 其他元数据 ...
  updatedAt: number       // 记录最后修改时间戳
  _syncVersion: number    // 同步版本号（乐观锁）
}

interface DataJson {
  version: number         // 数据格式版本
  dbVersion: number       // 数据库版本
  syncedAt: number        // 上次同步时间
  books: BookRecord[]     // 书籍列表
}
```

### 2.2 核心原则

| 原则 | 说明 |
|------|------|
| 时间戳优先 | 以 `updatedAt` 最大者为最新数据 |
| 增量更新 | 只更新有变更的数据 |
| 保留原始时间 | 未变更的数据保持原时间戳 |
| 简单覆盖 | 时间戳新者直接覆盖旧者 |

### 2.3 时间戳更新规则

```typescript
/**
 * 更新书籍记录时，仅在实际变更时更新 updatedAt
 */
function updateBookRecord(
  local: BookRecord,
  updates: Partial<BookRecord>
): BookRecord {
  // 检查是否有实质性变更
  const hasChanges = Object.entries(updates).some(([key, value]) => {
    // 忽略 _syncVersion 等内部字段
    if (key.startsWith('_')) return false

    const localValue = local[key as keyof BookRecord]

    // 深度比较（用于 annotations/definitions 数组）
    if (Array.isArray(value) && Array.isArray(localValue)) {
      return JSON.stringify(value.sort()) !== JSON.stringify(localValue.sort())
    }

    return localValue !== value
  })

  if (!hasChanges) {
    // 无变更，保持原时间戳
    return local
  }

  // 有变更，更新时间戳
  return {
    ...local,
    ...updates,
    updatedAt: Date.now(),
    _syncVersion: (local._syncVersion ?? 0) + 1,
  }
}
```

### 2.4 同步逻辑（时间戳优先）

```typescript
/**
 * 对比本地和云端数据，按时间戳合并
 * 规则：时间戳新者覆盖旧者，无冲突检测
 */
function mergeBookRecords(local: BookRecord[], remote: BookRecord[]): BookRecord[] {
  const localMap = new Map(local.map(b => [b.id, b]))
  const merged: BookRecord[] = []

  for (const remoteBook of remote) {
    const localBook = localMap.get(remoteBook.id)

    if (!localBook) {
      // 本地不存在，直接使用云端数据
      merged.push(remoteBook)
      continue
    }

    // 两边都存在，比较时间戳
    const localTime = localBook.updatedAt ?? 0
    const remoteTime = remoteBook.updatedAt ?? 0

    if (localTime >= remoteTime) {
      // 本地更新或相同，使用本地数据
      merged.push(localBook)
    } else {
      // 云端更新，使用云端数据
      merged.push(remoteBook)
    }
  }

  // 添加本地独有的书籍（云端没有的）
  const remoteIds = new Set(remote.map(b => b.id))
  for (const localBook of local) {
    if (!remoteIds.has(localBook.id)) {
      merged.push(localBook)
    }
  }

  return merged
}
```

### 2.5 上传逻辑（增量）

```typescript
/**
 * 上传 data.json：直接上传本地数据（时间戳合并已在 mergeBookRecords 中完成）
 */
export async function uploadData(): Promise<void> {
  const provider = getSyncProvider()
  if (!provider) return

  // 1. 获取本地书籍
  const localBooks = await db?.books.toArray() ?? []

  // 2. 下载云端数据（用于对比）
  let remoteBooks: BookRecord[] = []
  try {
    const blob = await provider.downloadFile(`/${DATA_FILENAME}`)
    const text = await blob.text()
    const data = JSON.parse(text)
    remoteBooks = data.books || []
  } catch {
    // 云端无数据，直接上传
  }

  // 3. 合并数据（时间戳优先）
  const mergedBooks = mergeBookRecords(localBooks, remoteBooks)

  // 4. 序列化
  const data = JSON.stringify({
    version: VERSION,
    dbVersion: db?.verno,
    syncedAt: Date.now(),
    books: mergedBooks,
  })

  // 5. 原子上传
  await uploadWithAtomicity(provider, DATA_FILENAME, data)
}

/**
 * 原子上传：先写临时文件，再重命名
 */
async function uploadWithAtomicity(
  provider: SyncProvider,
  filename: string,
  content: string
): Promise<void> {
  const tempPath = `/${filename}.tmp`
  const finalPath = `/${filename}`

  // 1. 写入临时文件
  await provider.uploadFile(tempPath, content, { overwrite: true })

  // 2. 验证
  const verifyBlob = await provider.downloadFile(tempPath)
  const verifyText = await verifyBlob.text()
  if (verifyText !== content) {
    await provider.deleteFile(tempPath)
    throw new Error('Upload verification failed')
  }

  // 3. 原子重命名
  if (provider.type === 'webdav') {
    // WebDAV MOVE 操作
    await (provider as any).moveFile(tempPath, finalPath)
  } else {
    // Dropbox: copy + delete
    await (provider as any).copyFile(tempPath, finalPath)
    await provider.deleteFile(tempPath)
  }
}
```

### 2.6 下载逻辑

```typescript
/**
 * 下载并合并 data.json
 */
export async function downloadAndMerge(): Promise<BookRecord[]> {
  const provider = getSyncProvider()
  if (!provider) return []

  // 1. 下载云端数据
  const blob = await provider.downloadFile(`/${DATA_FILENAME}`)
  const text = await blob.text()
  const data = JSON.parse(text)
  const remoteBooks = data.books || []

  // 2. 获取本地数据
  const localBooks = await db?.books.toArray() ?? []

  // 3. 合并
  const merged = mergeBookRecords(localBooks, remoteBooks)

  // 4. 写入本地数据库
  await db?.books.bulkPut(merged)

  return merged
}
```

---

## 三、同步流程图

### 3.1 书籍添加流程

```
用户添加书籍
     │
     ▼
计算文件哈希 (ID)
     │
     ▼
检查本地是否已存在 ──────► 存在 ──► 返回已有记录，结束
     │
     ▼ 不存在
保存到 IndexedDB
     │
     ▼
上传 EPUB 到 WebDAV
     │
     ▼
更新 data.json
     │
     ▼
完成
```

### 3.2 书籍删除流程

```
用户删除书籍
     │
     ▼
从 IndexedDB 删除:
  - books
  - covers
  - files
     │
     ▼
更新 data.json
（移除该书条目）
     │
     ▼
⚠️ 不删除云端 EPUB
     │
     ▼
完成（云端保留备份）
```

### 3.3 data.json 同步流程

```
触发同步
     │
     ▼
下载云端 data.json
     │
     ▼
对比本地和云端书籍
     │
     ├──► 本地独有 ──► 添加到合并结果
     │
     ├──► 云端独有 ──► 添加到合并结果
     │
     └──► 两边都有
          │
          ▼
     比较 updatedAt
          │
          ├──► 本地 >= 云端 ──► 使用本地数据
          │
          └──► 云端 > 本地 ──► 使用云端数据
     │
     ▼
合并后的数据
     │
     ▼
上传新的 data.json
     │
     ▼
完成
```

---

## 四、接口设计

### 4.1 书籍同步接口

```typescript
interface BookSyncService {
  /**
   * 上传书籍到云端备份
   */
  uploadBook(bookId: string): Promise<void>

  /**
   * 从云端下载书籍
   */
  downloadBook(bookName: string): Promise<BookRecord>

  /**
   * 获取云端书籍列表
   */
  listRemoteBooks(): Promise<RemoteEpub[]>

  /**
   * 下载缺失的书籍
   */
  syncMissingBooks(): Promise<SyncResult>
}

interface SyncResult {
  downloaded: string[]      // 成功下载的书籍
  failed: Array<{           // 失败的记录
    name: string
    error: string
  }>
}
```

### 4.2 数据同步接口

```typescript
interface DataSyncService {
  /**
   * 上传 data.json（增量合并）
   */
  uploadData(): Promise<void>

  /**
   * 下载并合并 data.json
   */
  downloadAndMerge(): Promise<BookRecord[]>

  /**
   * 立即同步（用于关闭页面等场景）
   */
  syncImmediately(): Promise<void>

  /**
   * 获取最后同步时间
   */
  getLastSyncTime(): number
}
```

### 4.3 WebDAV Provider 扩展

```typescript
interface WebdavProvider extends SyncProvider {
  /**
   * WebDAV MOVE 操作（原子重命名）
   */
  moveFile(from: string, to: string): Promise<void>

  /**
   * WebDAV COPY 操作
   */
  copyFile(from: string, to: string): Promise<void>
}
```

---

## 五、错误处理

### 5.1 错误类型

| 错误 | 处理方式 |
|------|----------|
| 网络错误 | 加入离线队列，网络恢复后重试 |
| WebDAV 404 | 云端无数据，跳过下载 |
| WebDAV 423 Locked | 重试（最多 3 次，间隔递增） |
| 数据校验失败 | 回滚，不更新本地数据 |
| 认证失败 | 提示用户重新配置 |

### 5.2 重试机制

```typescript
async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  maxRetries: number = 3,
  baseDelay: number = 1000
): Promise<T> {
  let lastError: Error | undefined

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await fn()
    } catch (error) {
      lastError = error as Error

      // 423 Locked 或网络错误时重试
      if (isRetryableError(error)) {
        const delay = baseDelay * Math.pow(2, attempt - 1)
        await sleep(delay)
        continue
      }

      // 其他错误直接抛出
      throw error
    }
  }

  throw lastError
}
```

---

## 六、离线支持

### 6.1 离线队列

```typescript
interface SyncQueueItem {
  id: string
  type: 'book-add' | 'book-delete' | 'data-update'
  payload: any
  timestamp: number
  retryCount: number
}

class SyncQueue {
  private queue: SyncQueueItem[] = []

  // 入队
  enqueue(item: Omit<SyncQueueItem, 'id' | 'timestamp' | 'retryCount'>) {
    this.queue.push({
      ...item,
      id: uuidv4(),
      timestamp: Date.now(),
      retryCount: 0,
    })
    this.save()
    this.process()
  }

  // 处理队列
  private async process() {
    if (!navigator.onLine) return

    while (this.queue.length > 0) {
      const item = this.queue[0]
      try {
        await this.execute(item)
        this.queue.shift()
      } catch (error) {
        item.retryCount++
        if (item.retryCount >= 3) {
          this.queue.shift()  // 超过重试次数，丢弃
        }
        break
      }
    }
    this.save()
  }

  private save() {
    localStorage.setItem('sync-queue', JSON.stringify(this.queue))
  }

  load() {
    const stored = localStorage.getItem('sync-queue')
    if (stored) {
      this.queue = JSON.parse(stored)
    }
  }
}
```

---

## 七、实施计划

### 阶段 1: 书籍同步改造
- [x] 修改删除逻辑：不删除云端 EPUB（已在 `apps/reader/src/pages/index.tsx:454-473` 实现）
- [x] 添加书籍恢复功能（从云端下载已删除的书）（`syncMissingEpubs` 函数已实现）
- [x] UI 显示云端备份状态（每本书籍显示同步状态图标）

### 阶段 2: 时间戳同步
- [x] 添加 `updatedAt` 字段到 BookRecord（已存在）
- [x] 添加 `_syncVersion` 字段到 BookRecord（db.ts 已更新，版本 7）
- [x] 修改数据更新逻辑：仅变更时更新时间戳（`updateBookRecord` 函数已实现）
- [x] 实现 `mergeBookRecords()` 合并函数（时间戳优先）（已实现）

### 阶段 3: 原子上传
- [x] WebDAV Provider 添加 `moveFile()` 方法（webdav.ts 已实现）
- [x] Dropbox Provider 添加 `copyFile()` 方法（dropbox.ts 已实现）
- [x] 修改 `uploadData()` 使用原子上传（已实现）
- [x] 添加上传验证（`uploadWithAtomicity` 函数已实现）

### 阶段 4: 阅读进度同步优化
- [x] 修改 `useSync` Hook：进度只在关闭时同步（useSync.ts 已更新）
- [x] 标注和定义保持实时同步

### 阶段 5: 书籍添加自动上传
- [x] 修改 `addBook` 函数：添加书籍后自动上传到云端（file.ts 已更新）
- [x] 添加 `isSyncAuthorized` 函数检查同步授权状态（sync.ts 已导出）

---

## 八、测试用例

### 8.1 书籍删除测试

```
1. 添加《三体》到本地
2. 等待同步完成（云端有 EPUB）
3. 本地删除《三体》
4. 验证：
   - 本地无《三体》
   - 云端 /epubs/三体.epub 仍存在
   - data.json 无《三体》条目
5. 从云端下载《三体》
6. 验证：书籍可正常打开，阅读进度恢复
```

### 8.2 时间戳同步测试

```
1. 设备 A: 添加《三体》，添加笔记 "A"
   → updatedAt: 1000
2. 等待同步完成
3. 设备 B: 下载《三体》，添加笔记 "B"
   → updatedAt: 2000
4. 设备 A 同步：
   - 比较时间戳：1000 < 2000
   - 使用云端数据（包含笔记 "B"）
5. 验证：设备 A 看到笔记 ["B"]（云端覆盖本地）
```

### 8.3 无变更时间戳测试

```
1. 本地书籍：{ id: "x", name: "测试", updatedAt: 1000 }
2. 云端书籍：{ id: "x", name: "测试", updatedAt: 1000 }
3. 执行同步
4. 验证：
   - 本地 updatedAt 仍为 1000（未变）
   - 未触发不必要的更新
```

---

## 九、总结

### 核心变更

| 项目 | 旧逻辑 | 新逻辑 |
|------|--------|--------|
| 书籍删除 | 删除云端 EPUB | 保留云端备份 |
| 时间戳 | 每次同步更新 | 仅变更时更新 |
| 合并策略 | 简单覆盖 | 时间戳新者覆盖旧者 |
| 原子性 | 无 | 临时文件 + 重命名 |

### 优势

1. **数据安全**：本地删除不影响云端备份，可恢复
2. **精确同步**：时间戳确保只同步真正变更的数据
3. **简单可靠**：时间戳新者直接覆盖，无复杂冲突逻辑
4. **性能优化**：减少不必要的上传和更新时间
