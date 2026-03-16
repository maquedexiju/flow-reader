# Flow 阅读器同步逻辑分析

本文档分析 Flow 阅读器的云端同步机制，包括 data.json 更新时机、云端同步触发时机、以及书本文件与云端数据的交互模式。

## 一、本地更新 data.json 的时机

### 1.1 syncedAt（文件级时间戳）的更新规则

`syncedAt` 是 data.json 文件级别的时间戳，**仅在数据有实质变化时更新**：

```typescript
// sync.ts:computeDataHash() - 用于检测实质变化
function computeDataHash(books: BookRecord[]): string {
  const simplified = books.map(b => ({
    id: b.id,
    updatedAt: b.updatedAt,
    annotations: b.annotations?.length ?? 0,
    definitions: b.definitions?.length ?? 0,
    cfi: b.cfi,
    percentage: b.percentage,
  }))
  return JSON.stringify(simplified)
}
```

**触发条件**：当前数据哈希与上次上传的哈希不同时，自动更新 `syncedAt` 为当前时间。

### 1.2 触发 data.json 更新的操作

| 操作 | 触发位置 | 说明 |
|------|----------|------|
| **添加书籍** | `file.ts:addBook()` | 新书添加到本地后，自动上传 EPUB + 更新 data.json |
| **删除书籍** | `index.tsx:删除按钮` | 本地删除书籍后，立即上传更新后的 data.json（云端 EPUB 保留）|
| **添加/删除标注** | `useSync.ts:annotations effect` | 用户添加或删除标注时触发 |
| **添加/删除定义** | `useSync.ts:definitions effect` | 用户添加或删除定义时触发 |
| **阅读进度变化** | `useSync.ts:progress effect` | 翻页导致 CFI 或 percentage 变化时触发（有 120 秒间隔限制）|
| **配置变化** | `useSync.ts:configuration effect` | 阅读器配置（如字体、主题）变化时触发 |
| **关闭页面** | `index.tsx:beforeunload` | 页面关闭前强制同步进度（绕过 120 秒限制，**会对比云端数据新旧**）|

### 1.3 不触发更新的操作

- 仅打开书籍阅读（不翻页、不添加标注）
- 重复上传相同内容的数据

## 二、云端同步和对比的时机

### 2.1 同步触发时机

| 时机 | 调用函数 | 行为 |
|------|----------|------|
| **页面初始化** | `syncDataByTimestamp()` | 对比本地与云端 syncedAt，新者覆盖旧者 |
| **手动点击"云同步"** | `syncDataByTimestamp()` | 同上 |
| **添加书籍后** | `uploadData()` | 直接上传本地数据（假设本地更新）|
| **删除书籍后** | `uploadData()` | 直接上传本地数据（假设本地更新）|
| **阅读时数据变化** | `uploadData()` via `useSync` | 受 120 秒间隔限制，延迟执行 |
| **关闭页面** | `syncDataByTimestamp()` | 对比云端数据新旧后同步（已修复，之前直接上传会覆盖云端数据）|
| **从链接下载书籍后** | `uploadData()` | 下载并添加书籍后同步 |

### 2.2 文件级时间戳对比逻辑

```typescript
// sync.ts:syncDataByTimestamp()
export async function syncDataByTimestamp() {
  const localSyncedAt = await getLocalSyncedAt()
  const remoteData = await downloadCloudData()
  const remoteSyncedAt = remoteData?.syncedAt ?? 0

  // 云端较新：下载覆盖本地
  if (remoteSyncedAt > localSyncedAt) {
    await db?.books.clear()
    await db?.books.bulkPut(remoteData.books)
    await setLocalSyncedAt(remoteSyncedAt)
    return { action: 'downloaded' }
  }

  // 本地较新：上传覆盖云端
  if (localSyncedAt > remoteSyncedAt) {
    await uploadData(localBooks, localSyncedAt)
    return { action: 'uploaded' }
  }

  // 时间戳相同：无需操作
  return { action: 'unchanged' }
}
```

### 2.3 同步间隔限制

- **常规同步**：120 秒最小间隔（`SYNC_INTERVAL = 120 * 1000`）
- **关闭页面**：绕过间隔限制，立即执行
- **手动同步**：立即执行

## 三、书本文件与云端数据的交互模式

### 3.1 数据分离设计

```
云端存储结构：
├── data.json           # 书籍元数据、阅读进度、标注等
└── epubs/              # EPUB 文件备份目录
    ├── 三体.epub
    ├── 百年孤独.epub
    └── ...
```

### 3.2 交互模式

#### 添加书籍流程

```
用户添加书籍
    │
    ├──► 计算文件哈希（作为书籍 ID）
    │
    ├──► 保存到本地 IndexedDB
    │       ├── books 表（元数据）
    │       ├── files 表（EPUB 文件）
    │       └── covers 表（封面）
    │
    ├──► 上传 EPUB 到云端 /epubs/ 目录
    │
    └──► 更新 data.json（自动触发 syncedAt 更新）
```

#### 删除书籍流程

```
用户删除书籍
    │
    ├──► 从本地删除：
    │       ├── books 表
    │       ├── files 表
    │       └── covers 表
    │
    ├──► 更新 data.json（云端不再包含该书数据）
    │
    └──► ⚠️ 云端 EPUB 文件保留（作为备份）
            用户可从"云书下载"恢复
```

#### 同步数据流程（data.json）

```
触发同步
    │
    ├──► 下载云端 data.json
    │
    ├──► 比较 syncedAt（文件级时间戳）
    │       │
    │       ├──► 云端较新 ──► 用云端数据覆盖本地数据库
    │       │
    │       ├──► 本地较新 ──► 上传本地数据覆盖云端
    │       │
    │       └──► 时间相同 ──► 无操作
    │
    └──► 更新本地 syncedAt 标记
```

#### 同步 EPUB 文件流程

```
用户点击"云书下载"
    │
    ├──► 扫描云端 /epubs/ 目录
    │
    ├──► 对比本地 files 表
    │
    ├──► 显示缺失书籍列表
    │
    └──► 用户确认后下载并添加到本地
```

### 3.3 关键设计决策

| 决策 | 说明 |
|------|------|
| **删除书籍保留云端 EPUB** | 本地删除不影响云端备份，可随时恢复 |
| **data.json 基于文件级时间戳覆盖** | 不再逐本书合并，简化逻辑，避免冲突 |
| **阅读进度延迟同步** | 120 秒间隔减少频繁上传，关闭页面时强制同步 |
| **标注/定义实时同步** | 用户添加标注时立即触发同步（受间隔限制）|
| **新书籍 updatedAt = 0** | 确保云端数据优先（如果云端有该书的阅读数据）|

### 3.4 数据一致性保证

1. **本地优先原则**：本地操作立即生效，同步是后台行为
2. **新者覆盖**：时间戳新者直接覆盖旧者，无冲突解决逻辑
3. **EPUB 备份独立**：书籍文件备份与 data.json 同步解耦
4. **原子上传**：WebDAV 使用临时文件 + MOVE 操作保证原子性

## 四、代码关键位置参考

| 功能 | 文件位置 |
|------|----------|
| 核心同步函数 | `sync.ts:syncDataByTimestamp()` |
| 上传 data.json | `sync.ts:uploadData()` |
| 序列化数据 | `sync.ts:serializeData()` |
| 添加书籍 | `file.ts:addBook()` |
| 阅读时同步 | `hooks/remote/useSync.ts:useSync()` |
| 手动同步按钮 | `pages/index.tsx:handleSyncData()` |
| EPUB 上传 | `sync.ts:uploadEpub()` |
| EPUB 扫描 | `sync.ts:scanRemoteEpubs()` |
| 初始化同步 | `pages/index.tsx:useEffect(syncDataByTimestamp)` |
| 关闭页面同步 | `pages/index.tsx:beforeunload` |

## 五、注意事项

1. **syncedAt 存储**：本地 syncedAt 存储在 `localStorage` 的 `flow-synced-at` 键中
2. **云端无 data.json**：首次同步时，如果云端无数据，直接上传本地
3. **多设备同步**：最后操作的设备会覆盖其他设备的数据（基于时间戳）
4. **离线支持**：离线时的操作会在下次联网时通过 syncedAt 判断是否需要上传
