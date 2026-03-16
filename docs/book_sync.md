# EPUB 书籍同步设计文档

## 概述

支持 EPUB 文件的上传、下载、同步功能。用户添加书籍时自动上传到云端，可手动从云端下载缺失的书籍。

## 云端存储结构

```
/flow-library/
├── data.json              # 现有元数据同步（阅读进度、标注等）
└── epubs/                 # EPUB 文件目录
    ├── 百年孤独.epub
    ├── 三体.epub
    └── example-book.epub
```

## 功能设计

### 1. 自动上传

- 用户添加书籍时，保存到本地 IndexedDB 后自动上传到云端 `/epubs/书名.epub`
- 使用书名（含 `.epub` 后缀）作为文件名，支持用户手动上传到云端

### 2. 手动同步

- 图书馆页面显示"同步云端书籍"按钮
- 点击后扫描云端所有 EPUB 文件
- 对比本地书籍列表，找出云端有但本地没有的书籍
- 弹框显示待下载列表，用户确认后开始下载
- 下载过程显示进度条
- 下载完成后显示结果

### 3. 同步提供者

- 优先支持 WebDAV
- Dropbox 预留接口（抛出未实现错误）

## 接口设计

### SyncProvider 扩展

```typescript
export interface SyncProvider {
  // ... 现有方法 ...

  // EPUB 文件上传
  uploadEpub(path: string, file: File): Promise<void>

  // 列出云端所有 EPUB 文件
  listEpubs(): Promise<RemoteEpub[]>
}

export interface RemoteEpub {
  name: string           // 文件名，如 "百年孤独.epub"
  bookName: string       // 不含后缀，如 "百年孤独"
  size: number           // 文件大小（字节）
  modifiedAt: string     // 最后修改时间（ISO 8601）
}
```

### 核心函数

```typescript
// 上传单本 EPUB 到云端
export async function uploadEpub(book: BookRecord): Promise<void>

// 扫描云端所有 EPUB
export async function scanRemoteEpubs(): Promise<RemoteEpub[]>

// 下载单本 EPUB
export async function downloadEpub(remoteEpub: RemoteEpub): Promise<File>

// 获取待下载的书籍列表（云端有但本地没有）
export async function getMissingEpubs(): Promise<RemoteEpub[]>

// 同步下载（带进度回调）
export async function syncMissingEpubs(
  epubList: RemoteEpub[],
  onProgress?: (current: number, total: number, currentName: string) => void
): Promise<{
  downloaded: string[]
  failed: { name: string; error: string }[]
}>
```

## UI 流程

```
图书馆页面
    │
    ▼
点击"同步云端书籍"
    │
    ▼
检查云端书籍
    │
    ▼
弹框显示待下载列表 ──→ 用户取消
    │
    ▼ 用户确认
显示进度条下载
    │
    ▼
显示结果弹窗
    │
    ▼
刷新书籍列表
```

## 实现文件

| 文件 | 修改内容 |
|------|----------|
| `src/sync-providers/index.ts` | 扩展 `SyncProvider` 接口，添加 `RemoteEpub` |
| `src/sync-providers/webdav.ts` | 实现 `uploadEpub` 和 `listEpubs` |
| `src/sync-providers/dropbox.ts` | 预留空实现（抛出错误） |
| `src/sync.ts` | 添加同步核心函数 |
| `src/pages/index.tsx` | 添加同步按钮和弹窗 UI |

## 错误处理

1. 未配置同步提供者：提示用户先配置
2. 网络错误：显示失败列表，允许重试
3. 文件已存在：跳过（使用书名对比）
4. 下载失败：记录错误，继续下载其他书籍

## 注意事项

1. TypeScript 严格模式：所有类型必须明确定义
2. 使用书名而非 book-id 作为标识，支持手动上传
3. WebDAV 优先实现，Dropbox 预留接口
4. 同步检查后必须弹框确认，不自动下载
