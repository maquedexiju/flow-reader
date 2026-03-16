# data.json 同步机制分析与改进方案

## 一、当前架构概述

### 1.1 数据结构

```typescript
// sync.ts:47-51
interface SerializedBooks {
  version: number      // 数据格式版本，当前为 1
  dbVersion: number    // Dexie 数据库版本
  books: BookRecord[]  // 书籍元数据数组
}

// db.ts:20-35
export interface BookRecord {
  // TODO: use file hash as id  ← 关键问题点
  id: string
  name: string
  size: number
  metadata: PackagingMetadataObject
  createdAt: number
  updatedAt?: number
  cfi?: string              // 阅读进度
  percentage?: number       // 阅读百分比
  definitions: string[]     // 生词/定义
  annotations: Annotation[] // 笔记/标注
  configuration?: {
    typography?: TypographyConfiguration
  }
}
```

### 1.2 同步提供者架构

```
┌─────────────────────────────────────────────────────────────┐
│                     应用层 (index.tsx)                       │
│  - 文件拖放/导入                                              │
│  - 阅读进度更新                                               │
│  - 手动同步触发                                               │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                   同步抽象层 (sync.ts)                        │
│  - initSyncProvider()    - 初始化提供者                        │
│  - uploadData()          - 上传 data.json                     │
│  - downloadBooks()       - 下载书籍元数据                      │
│  - uploadEpub()          - 上传 EPUB 文件                      │
│  - getMissingEpubs()     - 获取待下载书籍列表                   │
└─────────────────────────────────────────────────────────────┘
                              │
              ┌───────────────┴───────────────┐
              ▼                               ▼
┌─────────────────────────┐     ┌─────────────────────────┐
│   Dropbox 提供者          │     │   WebDAV 提供者           │
│   - filesUpload()       │     │   - PROPFIND            │
│   - filesDownload()     │     │   - GET/PUT             │
│   - filesDeleteV2()     │     │   - DELETE              │
└─────────────────────────┘     └─────────────────────────┘
```

### 1.3 触发同步的场景

| 场景 | 触发位置 | 同步方式 | 间隔控制 |
|------|----------|----------|----------|
| 阅读进度变化 | `useSync.ts:123-128` | 自动同步 | 120 秒 |
| 标注/定义变化 | `useSync.ts:130-146` | 自动同步 | 120 秒 |
| 配置变化 | `useSync.ts:142-146` | 自动同步 | 120 秒 |
| 添加新书籍 | `index.tsx:133-146` | 立即上传 EPUB + data.json | 无 |
| 远程文件变化 | `index.tsx:216-233` | 自动上传 data.json | 无 |
| 关闭页面 | `index.tsx:194-214` | `uploadDataImmediately()` | 强制 |
| 手动同步 | `useRemote.ts:153-201` | 用户手动触发 | 无 |

---

## 二、核心问题分析

### 2.1 Book ID 生成机制缺陷 🔴

#### 当前实现
```typescript
// file.ts:100-108
const book: BookRecord = {
  id: uuidv4(),  // 每次添加时随机生成
  name: file.name || `${metadata.title}.epub`,
  size: file.size,
  metadata,
  createdAt: Date.now(),
  definitions: [],
  annotations: [],
}
```

#### 问题场景

```
设备 A: 添加《三体.epub》 → uuid-A → annotations: ["笔记 A"]
设备 B: 添加《三体.epub》 → uuid-B → annotations: ["笔记 B"]

同步后：
┌─────────────────────────────────────────────────────────────┐
│ 云端 data.json（设备 A 上传）                                 │
│ [{id: "uuid-A", name: "三体.epub", annotations: ["笔记 A"]}] │
└─────────────────────────────────────────────────────────────┘
                         ↓ 被覆盖
┌─────────────────────────────────────────────────────────────┐
│ 云端 data.json（设备 B 上传）                                 │
│ [{id: "uuid-B", name: "三体.epub", annotations: ["笔记 B"]}] │
└─────────────────────────────────────────────────────────────┘

设备 A 下次同步：
  - 发现自己的 uuid-A 不见了
  - 新增了 uuid-B（实际是同一本书）
  - 结果：一本书变两本，笔记分散
```

#### 影响
- 同一本书在不同设备上 id 不同，无法自动合并笔记
- 后上传者覆盖先上传者的数据，导致笔记丢失
- 无法实现书籍去重

---

### 2.2 冲突检测机制缺失 🔴

#### 当前实现
```typescript
// sync.ts:64-75
function deserializeData(text: string) {
  const { version, dbVersion, books } = JSON.parse(text)

  if (version < VERSION) {
    // migrate data.json  ← 空实现
  }
  if (db && dbVersion < db.verno) {
    // migrate BookRecord  ← 空实现
  }

  return books
}
```

#### 问题
- 无版本对比，无法检测数据冲突
- 无冲突解决策略，简单覆盖导致数据丢失
- 多设备同时修改同一本书时，后上传者覆盖先上传者

---

### 2.3 同步间隔过长 (120 秒) 🟡

```typescript
// useSync.ts:11-12
const SYNC_INTERVAL = 120 * 1000 // 120 秒
```

#### 风险
| 场景 | 问题 |
|------|------|
| 设备宕机/崩溃 | 间隔期内所有进度丢失 |
| 多设备快速切换 | 进度不同步，体验割裂 |
| 网络不稳定 | 重试延迟导致数据丢失窗口增大 |

---

### 2.4 删除操作不完整 🟡

```typescript
// index.tsx:454-496
db?.books.bulkDelete(bookIds)
db?.covers.bulkDelete(bookIds)
db?.files.bulkDelete(bookIds)

// WebDAV 只删除 EPUB 文件
provider.deleteFile(`/epubs/${b.name}`)

// ← 问题：没有更新 data.json！
```

#### 后果
```
设备 B 删除《三体》:
  1. 本地删除 books/covers/files
  2. 删除云端 /epubs/三体.epub
  3. data.json 仍包含《三体》记录

设备 A 下次同步:
  - 从 data.json 恢复《三体》元数据
  - 发现 EPUB 文件缺失
  - 结果：已删除的书"复活"了
```

---

### 2.5 文件与元数据同步分离 🟡

```typescript
// EPUB 文件上传
await provider.uploadEpub(`/epubs/${book.name}`, fileRecord.file)

// data.json 更新
await uploadData(books)
```

两个独立操作，可能部分成功：
- EPUB 上传成功，data.json 更新失败 → 云端有文件无记录
- data.json 更新成功，EPUB 上传失败 → 云端有记录无文件

---

### 2.6 EPUB 文件不会自动下载 🟡

```typescript
// index.tsx:235-246
useEffect(() => {
  if (!previousRemoteBooks && remoteBooks && remoteBooks.length > 0) {
    db?.books.bulkPut(remoteBooks)  // 写入元数据
    // ← 但不会自动下载 EPUB 文件
  }
}, [remoteBooks])
```

#### 用户体验断裂
```
设备 A: 添加《三体》→ 上传 data.json + EPUB
设备 B: 同步 → 下载 data.json → 看到《三体》但打不开
       ↓
       需要手动点击"同步云端书籍"才能下载 EPUB
```

---

### 2.7 原子写入缺失 🟡

```typescript
// sync.ts:160-180
export async function uploadData(books: BookRecord[]) {
  await currentProvider.uploadFile(
    `/${DATA_FILENAME}`,
    serializeData(books),
    { overwrite: true }
  )
}
```

#### 风险
- 上传中断 → 文件损坏/截断
- 多设备同时写入 → 相互覆盖
- WebDAV 423 Locked 仅重试 3 次（6 秒），可能不足

---

## 三、完整改进方案

### 3.1 使用文件哈希作为 Book ID

#### 目标
- 同一本书在任何设备上 id 相同
- 自动去重，避免重复添加
- 笔记天然关联到同一本书

#### 实现

```typescript
// file.ts 改进
import SparkMD5 from 'spark-md5'

async function hashFile(file: File): Promise<string> {
  const buffer = await file.arrayBuffer()
  const hash = SparkMD5.ArrayBuffer.hash(buffer)
  return hash
}

export async function addBook(file: File) {
  console.log('[addBook] Starting to add book:', file.name)

  // 1. 计算文件哈希
  const fileHash = await hashFile(file)

  // 2. 检查是否已存在相同书籍（去重）
  const existingBook = await db?.books.get(fileHash)
  if (existingBook) {
    console.log('[addBook] Book already exists:', existingBook.name)
    return existingBook
  }

  const epub = await fileToEpub(file)

  // 3. 加载元数据
  let metadata: any
  try {
    metadata = await Promise.race([
      epub.loaded.metadata,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Metadata loading timeout')), 5000)
      )
    ])
  } catch (error) {
    metadata = {
      title: file.name.replace(/\.epub$/i, ''),
      creator: '',
      publisher: '',
      description: '',
      language: [],
      subjects: [],
    }
  }

  // 4. 使用哈希作为 id
  const book: BookRecord = {
    id: fileHash,           // ← 关键改动
    name: file.name || `${metadata.title}.epub`,
    size: file.size,
    metadata,
    createdAt: Date.now(),
    definitions: [],
    annotations: [],
  }

  await db?.books.add(book)
  await addFile(book.id, file, epub)
  return book
}
```

#### 迁移现有数据
```typescript
// 添加数据库版本升级逻辑
this.version(6)
  .stores({
    books: 'id, name, size, metadata, createdAt, updatedAt, cfi, percentage, definitions, annotations, configuration',
  })
  .upgrade(async (t) => {
    // 对已有书籍，保留原 id，但添加 fileHash 字段用于后续迁移
    await t.table('books').toCollection().modify(async (book) => {
      const fileRecord = await t.table('files').get(book.id)
      if (fileRecord?.file) {
        const buffer = await fileRecord.file.arrayBuffer()
        book._fileHash = SparkMD5.ArrayBuffer.hash(buffer)
      }
    })
  })
```

---

### 3.2 冲突检测与解决

#### 数据结构扩展
```typescript
// db.ts 扩展 BookRecord
export interface BookRecord {
  id: string
  // ... 现有字段 ...
  updatedAt?: number    // 最后修改时间（用于 LWW 策略）
  _version?: number     // 乐观锁版本号
  _deviceId?: string    // 最后修改设备标识
}

// 冲突检测结果
interface ConflictResult {
  local: BookRecord
  remote: BookRecord
  hasConflict: boolean
}
```

#### 冲突检测函数
```typescript
// sync.ts 新增
function detectConflict(local: BookRecord | undefined, remote: BookRecord): ConflictResult {
  if (!local) {
    // 本地不存在，无冲突（直接采用远程）
    return { local: local!, remote, hasConflict: false }
  }

  const hasConflict =
    (local.updatedAt && remote.updatedAt && local.updatedAt !== remote.updatedAt) ||
    (local._version && remote._version && local._version !== remote._version) ||
    (JSON.stringify(local.annotations) !== JSON.stringify(remote.annotations))

  return { local, remote, hasConflict }
}
```

#### 冲突解决策略

**策略 1: LWW (Last Write Wins) - 默认**
```typescript
function resolveConflictLWW(local: BookRecord, remote: BookRecord): BookRecord {
  return (local.updatedAt ?? 0) > (remote.updatedAt ?? 0) ? local : remote
}
```

**策略 2: 合并 annotations**
```typescript
function resolveConflictMerge(
  local: BookRecord,
  remote: BookRecord
): BookRecord {
  // 合并 annotations（去重）
  const annotationMap = new Map<string, Annotation>()

  local.annotations.forEach(a => annotationMap.set(a.id, a))
  remote.annotations.forEach(a => {
    if (!annotationMap.has(a.id) || (a.updatedAt ?? 0) > (annotationMap.get(a.id)?.updatedAt ?? 0)) {
      annotationMap.set(a.id, a)
    }
  })

  // 合并 definitions（去重）
  const definitionSet = new Set([...local.definitions, ...remote.definitions])

  return {
    ...local,
    annotations: [...annotationMap.values()],
    definitions: [...definitionSet],
    updatedAt: Math.max(local.updatedAt ?? 0, remote.updatedAt ?? 0),
    _version: Math.max(local._version ?? 1, remote._version ?? 1) + 1,
  }
}
```

**策略 3: 用户手动选择**
```typescript
// 检测到冲突时弹窗
function showConflictDialog(
  local: BookRecord,
  remote: BookRecord
): Promise<'keep-local' | 'keep-remote' | 'merge'> {
  return new Promise((resolve) => {
    // 显示弹窗，让用户选择
    // 保留本地 | 保留远程 | 合并
  })
}
```

#### 集成到同步流程
```typescript
// sync.ts: deserializeData 改进
function deserializeData(text: string, localBooks?: BookRecord[]) {
  const { version, dbVersion, books: remoteBooks } = JSON.parse(text)

  if (version < VERSION) {
    // 版本迁移逻辑
    return migrateData({ version, dbVersion, books: remoteBooks }, VERSION)
  }

  // 冲突检测与解决
  const resolvedBooks = remoteBooks.map((remote: BookRecord) => {
    const local = localBooks?.find(b => b.id === remote.id)
    const { hasConflict } = detectConflict(local, remote)

    if (hasConflict) {
      // 使用合并策略
      return local ? resolveConflictMerge(local, remote) : remote
    }

    return remote
  })

  return resolvedBooks
}
```

---

### 3.3 缩短同步间隔 + 智能策略

```typescript
// useSync.ts 改进
const SYNC_INTERVAL_VISIBLE = 30 * 1000   // 页面可见时 30 秒
const SYNC_INTERVAL_HIDDEN = 120 * 1000   // 页面隐藏时 120 秒

function getSyncInterval(): number {
  if (typeof document === 'undefined') return SYNC_INTERVAL_HIDDEN
  return document.hidden ? SYNC_INTERVAL_HIDDEN : SYNC_INTERVAL_VISIBLE
}

function canSync(): boolean {
  return Date.now() - getLastSyncTime() >= getSyncInterval()
}
```

#### 事件驱动的立即同步
```typescript
// 关键操作立即同步，不受间隔限制
const IMMEDIATE_SYNC_EVENTS = [
  'annotation-add',
  'annotation-delete',
  'book-finish',  // 读完一本书
]

async function sync(options: { immediate?: boolean } = {}) {
  if (options.immediate || canSync()) {
    await doUploadData(books)
  } else {
    // 加入队列，延迟执行
    enqueueSync()
  }
}
```

---

### 3.4 完善删除操作

```typescript
// index.tsx: 删除按钮处理改进
<Button
  onClick={async () => {
    // 1. 本地删除
    await db?.books.bulkDelete(bookIds)
    await db?.covers.bulkDelete(bookIds)
    await db?.files.bulkDelete(bookIds)

    // 2. 更新 data.json（关键！）
    const allBooks = await db?.books.toArray() ?? []
    await uploadData(allBooks)
    mutateRemoteBooks(allBooks, { revalidate: false })

    // 3. 删除云端 EPUB 文件
    if (currentProvider === 'webdav') {
      const provider = getSyncProvider()
      await Promise.all(
        selectedBooks.map((b) =>
          provider.deleteFile(`/epubs/${b.name}`)
        )
      )
    } else if (currentProvider === 'dropbox') {
      await dbx.filesDeleteBatch({
        entries: selectedBooks.map((b) => ({
          path: `/epubs/${b.name}`,
        })),
      })
    }

    mutateRemoteFiles()
  }}
>
```

---

### 3.5 自动下载关联 EPUB

```typescript
// index.tsx: 远程数据写入改进
useEffect(() => {
  if (!previousRemoteBooks && remoteBooks && remoteBooks.length > 0) {
    db?.books.bulkPut(remoteBooks).then(async () => {
      // 找出新添加的书籍（本地 ID 不存在）
      const localBooks = await db?.books.toArray() ?? []
      const localIds = new Set(localBooks.map(b => b.id))
      const newBooks = remoteBooks.filter(b => !localIds.has(b.id))

      if (newBooks.length > 0) {
        // 设置待下载标记，触发 UI 提示
        setPendingDownloads(newBooks)

        // 可选：自动下载（需用户确认或设置中配置）
        // await downloadMissingEpubs(newBooks)
      }
    })
  }
}, [remoteBooks])
```

#### UI 提示组件
```typescript
// index.tsx 新增组件
{pendingDownloads && pendingDownloads.length > 0 && (
  <div className="fixed bottom-4 right-4 bg-white rounded-lg shadow-lg p-4 z-50">
    <h3 className="font-bold mb-2">
      发现 {pendingDownloads.length} 本云端书籍待下载
    </h3>
    <ul className="text-sm mb-4 max-h-32 overflow-y-auto">
      {pendingDownloads.map(book => (
        <li key={book.id}>{book.name}</li>
      ))}
    </ul>
    <div className="flex gap-2">
      <Button variant="secondary" onClick={() => setPendingDownloads(null)}>
        稍后
      </Button>
      <Button onClick={() => {
        downloadMissingEpubs(pendingDownloads)
        setPendingDownloads(null)
      }}>
        下载全部
      </Button>
    </div>
  </div>
)}
```

---

### 3.6 原子写入实现

```typescript
// sync.ts: uploadData 改进
export async function uploadData(books: BookRecord[]): Promise<void> {
  const provider = getSyncProvider()
  const data = serializeData(books)
  const tempPath = `/${DATA_FILENAME}.tmp`
  const finalPath = `/${DATA_FILENAME}`

  // 1. 写入临时文件
  await provider.uploadFile(tempPath, data, { overwrite: true })

  // 2. 验证写入成功
  const verifyBlob = await provider.downloadFile(tempPath)
  const verifyText = await verifyBlob.text()
  if (verifyText !== data) {
    throw new Error('Upload verification failed')
  }

  // 3. 原子重命名（WebDAV MOVE / Dropbox copy+delete）
  if (provider.type === 'webdav') {
    await provider.moveFile(tempPath, finalPath)
  } else {
    // Dropbox: copy then delete
    await provider.copyFile(tempPath, finalPath)
    await provider.deleteFile(tempPath)
  }

  lastSyncTime = Date.now()
}
```

#### WebDAV Provider 扩展
```typescript
// sync-providers/webdav.ts 新增
async function moveFile(from: string, to: string): Promise<void> {
  const response = await request(from, {
    method: 'MOVE',
    headers: {
      'Destination': cfg.serverUrl + to,
      'Overwrite': 'T',
    },
  })

  if (!response.ok) {
    throw new Error(`WebDAV MOVE failed: ${response.status}`)
  }
}
```

---

### 3.7 离线队列机制

```typescript
// 新增：sync-queue.ts
interface SyncQueueItem {
  id: string
  bookId: string
  action: 'update' | 'delete'
  changes: Partial<BookRecord>
  timestamp: number
  retryCount: number
}

class SyncQueue {
  private queue: SyncQueueItem[] = []
  private processing = false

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

  private async process() {
    if (this.processing || this.queue.length === 0) return
    if (!navigator.onLine) return

    this.processing = true

    while (this.queue.length > 0) {
      const item = this.queue[0]
      try {
        const books = await db?.books.toArray()
        await uploadData(books!)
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
    this.processing = false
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

export const syncQueue = new SyncQueue()
```

---

### 3.8 完整同步流程图

```
┌─────────────────────────────────────────────────────────────────────────┐
│                          设备 A 添加《三体》                              │
│  1. 计算文件哈希 → id = md5(三体.epub)                                   │
│  2. 检查本地是否存在 → 不存在                                            │
│  3. 写入 IndexedDB: books.add({id, name, annotations: []})              │
│  4. 上传 EPUB: /epubs/三体.epub                                          │
│  5. 上传 data.json: [{id, name, annotations: []}]                       │
└─────────────────────────────────────────────────────────────────────────┘
                                   │
                                   ▼
                          ┌─────────────────┐
                          │   云端存储       │
                          │ - /epubs/三体    │
                          │ - /data.json    │
                          └─────────────────┘
                                   │
                                   ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                          设备 B 同步                                     │
│  1. 下载 data.json → remoteBooks = [{id: "md5-hash", ...}]            │
│  2. 检测本地书籍 → localBooks = []                                     │
│  3. bulkPut(remoteBooks) → 写入元数据                                   │
│  4. 检测 EPUB 文件 → 缺失                                               │
│  5. 提示用户下载 → 用户确认                                              │
│  6. 下载 /epubs/三体.epub → 写入 files                                  │
│  7. 书籍可正常打开，阅读进度、笔记与设备 A 同步                          │
└─────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────┐
│                          冲突解决示例                                    │
│                                                                         │
│  设备 A: {id: "hash1", annotations: ["笔记 A"], updatedAt: 1000}       │
│  设备 B: {id: "hash1", annotations: ["笔记 B"], updatedAt: 2000}       │
│                            ↓                                            │
│  检测到冲突：同一 id，不同 updatedAt                                     │
│                            ↓                                            │
│  合并策略:                                                               │
│    annotations = ["笔记 A", "笔记 B"] (按 id 去重，按时间取最新)            │
│    updatedAt = 2000                                                      │
│    _version = max(vA, vB) + 1                                           │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 四、实施计划

### 阶段 1: Book ID 改造 (优先级最高)
- [ ] 添加文件哈希计算功能
- [ ] 修改 `addBook()` 使用哈希作为 id
- [ ] 添加去重逻辑
- [ ] 数据库版本升级迁移

### 阶段 2: 冲突检测与解决
- [ ] 添加 `updatedAt` 和 `_version` 字段
- [ ] 实现 `detectConflict()` 函数
- [ ] 实现 LWW 和合并策略
- [ ] 集成到 `deserializeData()`

### 阶段 3: 完善删除和下载逻辑
- [ ] 删除时同步更新 data.json
- [ ] 添加待下载提示 UI
- [ ] 优化 EPUB 下载流程

### 阶段 4: 性能与可靠性
- [ ] 缩短同步间隔至 30 秒
- [ ] 实现原子写入
- [ ] 添加离线队列
- [ ] 增加重试机制

---

## 五、测试用例

### 5.1 Book ID 一致性测试
```
1. 设备 A 添加《三体.epub》，记录生成的 id
2. 设备 B 添加同一《三体.epub》文件
3. 验证：两个设备的 id 相同（MD5 哈希值）
4. 验证：不会创建重复记录
```

### 5.2 笔记同步测试
```
1. 设备 A 添加《三体》，添加笔记 ["A1", "A2"]
2. 等待同步完成
3. 设备 B 添加同一《三体》，添加笔记 ["B1"]
4. 等待同步完成
5. 验证：设备 A 看到 ["A1", "A2", "B1"]
6. 验证：设备 B 看到 ["A1", "A2", "B1"]
```

### 5.3 删除同步测试
```
1. 设备 A 和 B 都有《三体》
2. 设备 B 删除《三体》
3. 设备 A 刷新/重新打开应用
4. 验证：《三体》在设备 A 也被删除
```

### 5.4 冲突解决测试
```
1. 设备 A 和 B 都添加《三体》
2. 设备 A 添加笔记 "A"，设备 B 添加笔记 "B"
3. 同时触发同步
4. 验证：最终两边都看到 ["A", "B"]
```

---

## 六、参考文档

- [WebDAV 同步设计](./webdav.md)
- [WebDAV 配置指南](./webdav-config.md)
- [EPUB 书籍同步设计](./book_sync.md)
