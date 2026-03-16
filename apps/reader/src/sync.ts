import { Dropbox, DropboxResponse } from 'dropbox'
import { saveAs } from 'file-saver'
import JSZip from 'jszip'
import { parseCookies } from 'nookies'

import { BookRecord, db } from './db'
import { addBook, readBlob } from './file'
import { providers, SyncProvider, SyncProviderType, RemoteEpub } from './sync-providers'

export type { SyncProviderType, SyncProvider, RemoteEpub } from './sync-providers'
export { providers } from './sync-providers'
export { db } from './db'
export type { BookRecord } from './db'

export const mapToToken = {
  dropbox: 'dropbox-refresh-token',
  webdav: 'webdav-config',
}

export const OAUTH_SUCCESS_MESSAGE = 'oauth_success'

export const dbx = new Dropbox({
  clientId: process.env.NEXT_PUBLIC_DROPBOX_CLIENT_ID,
  refreshToken: '__fake_token__',
})
let _req: Promise<void> | undefined
dbx.auth.refreshAccessToken = () => {
  const cookies = parseCookies()
  const refreshToken = cookies[mapToToken['dropbox']]
  if (!refreshToken) {
    // `reject` to skip subsequent api requests
    return Promise.reject()
  }
  _req ??= fetch(`/api/refresh`)
    .then((res) => res.json())
    .then((data) => {
      dbx.auth.setAccessToken(data.accessToken)
      dbx.auth.setAccessTokenExpiresAt(data.accessTokenExpiresAt)
    })
    .finally(() => {
      // will fail if no refresh token
      _req = undefined
    })
  return _req
}

interface SerializedBooks {
  version: number
  dbVersion: number
  syncedAt?: number
  books: BookRecord[]
}

const VERSION = 1
export const DATA_FILENAME = 'data.json'

// 用于存储最后一次上传时的数据哈希，用于判断是否有实质变化
let lastUploadedDataHash: string | null = null

/**
 * 计算数据的简单哈希（用于检测变化）
 */
function computeDataHash(books: BookRecord[]): string {
  // 提取用于比较的关键字段，忽略 syncedAt 等元数据
  const simplified = books.map(b => ({
    id: b.id,
    updatedAt: b.updatedAt,
    // 比较 annotations 的实际内容，而不仅仅是数量
    // 按 id 排序确保顺序不影响哈希
    annotations: b.annotations
      ? [...b.annotations].sort((a, b) => a.id.localeCompare(b.id)).map(a => ({
          id: a.id,
          type: a.type,
          color: a.color,
          text: a.text,
          notes: a.notes,
          cfi: a.cfi,
          href: a.href,
          spineIndex: a.spine.index,
          spinePath: a.spine.path?.join('/'),
          updatedAt: a.updatedAt,
        }))
      : [],
    definitions: b.definitions?.length ?? 0,
    cfi: b.cfi,
    percentage: b.percentage,
  }))
  return JSON.stringify(simplified)
}

/**
 * 序列化数据
 * syncedAt 始终基于数据内容变化自动计算，不允许调用者强制指定
 */
function serializeData(books: BookRecord[]): { data: string; syncedAt: number | undefined } {
  const currentHash = computeDataHash(books)
  const hasChanges = lastUploadedDataHash !== currentHash

  // 只有在有实质变化时才更新时间戳
  const syncedAt = hasChanges ? Date.now() : undefined

  if (hasChanges) {
    lastUploadedDataHash = currentHash
  }

  const data = JSON.stringify({
    version: VERSION,
    dbVersion: db?.verno,
    syncedAt,
    books,
  })

  return { data, syncedAt }
}

/**
 * 反序列化完整数据（包含 syncedAt）
 */
function deserializeFullData(text: string): SerializedBooks {
  const data = JSON.parse(text) as SerializedBooks

  if (data.version < VERSION) {
    // migrate `data.json`
  }
  if (db && data.dbVersion && data.dbVersion < db.verno) {
    // migrate `BookRecord`
  }

  return data
}

/**
 * 反序列化（仅返回 books，兼容旧代码）
 */
function deserializeData(text: string): BookRecord[] {
  return deserializeFullData(text).books
}

/**
 * 合并本地和云端书籍数据
 * 规则：按时间戳合并，时间戳新者覆盖旧者，无冲突检测
 */
/**
 * 合并本地和云端书籍数据
 * 使用时间戳比较，保留最新的数据
 */
export function mergeBookRecords(local: BookRecord[], remote: BookRecord[]): BookRecord[] {
  const localMap = new Map(local.map(b => [b.id, b]))
  const merged: BookRecord[] = []

  console.log('[Sync] mergeBookRecords - local:', local.length, 'books, remote:', remote.length, 'books')
  console.log('[Sync] mergeBookRecords - local book IDs:', local.map(b => b.id).slice(0, 10), local.length > 10 ? '...' : '')
  console.log('[Sync] mergeBookRecords - remote book IDs:', remote.map(b => b.id).slice(0, 10), remote.length > 10 ? '...' : '')

  for (const remoteBook of remote) {
    const localBook = localMap.get(remoteBook.id)

    if (!localBook) {
      // 本地不存在，直接使用云端数据（深拷贝）
      console.log('[Sync] mergeBookRecords - book only in remote:', remoteBook.name, '(id:', remoteBook.id, ')')
      merged.push(JSON.parse(JSON.stringify(remoteBook)))
      continue
    }

    // 两边都存在，比较时间戳
    const localTime = localBook.updatedAt ?? 0
    const remoteTime = remoteBook.updatedAt ?? 0

    console.log('[Sync] mergeBookRecords - comparing:', remoteBook.name)
    console.log('[Sync]   localTime:', localTime, '(', new Date(localTime).toISOString(), ')', 'remoteTime:', remoteTime, '(', new Date(remoteTime).toISOString(), ')')
    console.log('[Sync]   local annotations:', localBook.annotations?.length ?? 0, 'remote annotations:', remoteBook.annotations?.length ?? 0)
    console.log('[Sync]   local definitions:', localBook.definitions?.length ?? 0, 'remote definitions:', remoteBook.definitions?.length ?? 0)
    console.log('[Sync]   local cfi:', localBook.cfi, 'remote cfi:', remoteBook.cfi)
    console.log('[Sync]   local percentage:', localBook.percentage, 'remote percentage:', remoteBook.percentage)

    if (localTime >= remoteTime) {
      // 本地更新或相同，使用本地数据（深拷贝）
      console.log('[Sync]   -> using LOCAL data (localTime >= remoteTime)')
      merged.push(JSON.parse(JSON.stringify(localBook)))
    } else {
      // 云端更新，使用云端数据（深拷贝）
      console.log('[Sync]   -> using REMOTE data (remoteTime > localTime)')
      merged.push(JSON.parse(JSON.stringify(remoteBook)))
    }
  }

  // 添加本地独有的书籍（云端没有的）
  const remoteIds = new Set(remote.map(b => b.id))
  for (const localBook of local) {
    if (!remoteIds.has(localBook.id)) {
      console.log('[Sync] mergeBookRecords - book only in local:', localBook.name, '(id:', localBook.id, ')')
      merged.push(JSON.parse(JSON.stringify(localBook)))
    }
  }

  console.log('[Sync] mergeBookRecords - merged:', merged.length, 'books')
  return merged
}

/**
 * 更新书籍记录时，仅在实际变更时更新 updatedAt 和 _syncVersion
 */
export function updateBookRecord(
  local: BookRecord,
  updates: Partial<BookRecord>
): BookRecord {
  console.log('[Sync] updateBookRecord - called for:', local.name, 'with keys:', Object.keys(updates))

  // 检查是否有实质性变更
  const hasChanges = Object.entries(updates).some(([key, value]) => {
    // 忽略 _syncVersion 等内部字段
    if (key.startsWith('_')) return false

    const localValue = local[key as keyof BookRecord]

    // 深度比较（用于 annotations/definitions 数组）
    if (Array.isArray(value) && Array.isArray(localValue)) {
      const changed = JSON.stringify(value.sort()) !== JSON.stringify(localValue.sort())
      if (changed) {
        console.log('[Sync] updateBookRecord - detected change in array:', key, 'local len:', localValue.length, 'update len:', value.length)
      }
      return changed
    }

    const changed = localValue !== value
    if (changed && typeof value !== 'object') {
      console.log('[Sync] updateBookRecord - detected change in', key, ':', localValue, '->', value)
    }
    return changed
  })

  if (!hasChanges) {
    // 无变更，保持原时间戳
    console.log('[Sync] updateBookRecord - no changes detected, keeping original timestamp (updatedAt:', local.updatedAt, ')')
    return local
  }

  // 有变更，更新时间戳和同步版本号
  const newTimestamp = Date.now()
  console.log('[Sync] updateBookRecord - changes detected, updating timestamp to:', newTimestamp, '(', new Date(newTimestamp).toISOString(), ')')

  const result = {
    ...local,
    ...updates,
    updatedAt: newTimestamp,
    _syncVersion: (local._syncVersion ?? 0) + 1,
  }

  console.log('[Sync] updateBookRecord - updated book:', {
    id: result.id,
    name: result.name,
    updatedAt: result.updatedAt,
    _syncVersion: result._syncVersion,
    annotations: result.annotations?.length ?? 0,
    definitions: result.definitions?.length ?? 0,
  })

  return result
}

// ========== 新提供者抽象层 ==========

let currentProvider: SyncProvider | null = null
let providerType: SyncProviderType = 'dropbox'
let lastSyncTime = 0 // 记录最后同步时间，用于 120 秒间隔控制

// 初始化提供者
export async function initSyncProvider(type: SyncProviderType): Promise<void> {
  providerType = type
  currentProvider = await providers[type]()
}

// 获取当前提供者
export function getSyncProvider(): SyncProvider {
  if (!currentProvider) {
    throw new Error('Sync provider not initialized. Call initSyncProvider first.')
  }
  return currentProvider
}

// 获取当前提供者类型
export function getCurrentProviderType(): SyncProviderType {
  return providerType
}

/**
 * 根据 localStorage 中的配置自动初始化同步提供者
 * 优先使用用户选择的提供者，否则根据授权情况自动选择
 */
export async function autoInitSyncProvider(): Promise<SyncProviderType | null> {
  if (typeof window === 'undefined') return null

  const WEBDAV_CONFIG_KEY = 'webdav-config'
  const DROPBOX_COOKIE_KEY = mapToToken['dropbox']

  // 检查 WebDAV 配置
  const webdavConfigStr = localStorage.getItem(WEBDAV_CONFIG_KEY)
  let webdavAuthorized = false
  if (webdavConfigStr) {
    try {
      const config = JSON.parse(webdavConfigStr)
      webdavAuthorized = !!config.serverUrl && (
        !!config.token || (!!config.username && !!config.password)
      )
    } catch {
      webdavAuthorized = false
    }
  }

  // 检查 Dropbox 授权
  const cookies = parseCookies()
  const dropboxAuthorized = !!cookies[DROPBOX_COOKIE_KEY]

  // 获取用户选择的提供者类型
  const storedProvider = localStorage.getItem('sync-provider-type') as SyncProviderType | null

  // 优先使用用户选择的提供者
  if (storedProvider) {
    if (storedProvider === 'webdav' && webdavAuthorized) {
      await initSyncProvider('webdav')
      return 'webdav'
    }
    if (storedProvider === 'dropbox' && dropboxAuthorized) {
      await initSyncProvider('dropbox')
      return 'dropbox'
    }
  }

  // 没有选择或选择的提供者未授权，自动选择一个已授权的
  if (webdavAuthorized) {
    await initSyncProvider('webdav')
    return 'webdav'
  }

  if (dropboxAuthorized) {
    await initSyncProvider('dropbox')
    return 'dropbox'
  }

  return null
}

/**
 * 检查是否有任何同步提供者已授权
 */
export async function isSyncAuthorized(): Promise<boolean> {
  if (typeof window === 'undefined') return false

  // 检查 WebDAV 配置
  const webdavConfigStr = localStorage.getItem('webdav-config')
  let webdavAuthorized = false
  if (webdavConfigStr) {
    try {
      const config = JSON.parse(webdavConfigStr)
      webdavAuthorized = !!config.serverUrl && (
        !!config.token || (!!config.username && !!config.password)
      )
    } catch {
      webdavAuthorized = false
    }
  }

  // 检查 Dropbox 授权
  const cookies = parseCookies()
  const dropboxAuthorized = !!cookies[mapToToken['dropbox']]

  return webdavAuthorized || dropboxAuthorized
}

/**
 * 原子上传：先写临时文件，再重命名（用于 WebDAV）
 */
async function uploadWithAtomicity(
  provider: SyncProvider,
  filename: string,
  content: string
): Promise<void> {
  const tempPath = `/${filename}.tmp`
  const finalPath = `/${filename}`

  console.log('[Sync] uploadWithAtomicity - writing to temp file:', tempPath)

  // 1. 写入临时文件
  await provider.uploadFile(tempPath, content, { overwrite: true })
  console.log('[Sync] uploadWithAtomicity - temp file written, verifying...')

  // 2. 验证上传内容
  const verifyBlob = await provider.downloadFile(tempPath)
  const verifyText = await verifyBlob.text()
  if (verifyText !== content) {
    console.error('[Sync] uploadWithAtomicity - verification failed, cleaning up temp file')
    await provider.deleteFile(tempPath)
    throw new Error('Upload verification failed')
  }

  console.log('[Sync] uploadWithAtomicity - verification passed, renaming...')

  // 3. 原子重命名（WebDAV MOVE 操作）
  if (provider.type === 'webdav') {
    // WebDAV MOVE 操作
    await (provider as any).moveFile?.(tempPath, finalPath) ||
      // 如果 provider 没有 moveFile 方法，使用 delete + upload 降级方案
      (await provider.deleteFile(finalPath).catch(() => {}), await provider.uploadFile(finalPath, content, { overwrite: true }))
    console.log('[Sync] uploadWithAtomicity - MOVE completed')
  } else {
    // Dropbox: 直接覆盖（Dropbox 本身保证原子性）
    await provider.uploadFile(finalPath, content, { overwrite: true })
    await provider.deleteFile(tempPath)
    console.log('[Sync] uploadWithAtomicity - Dropbox upload completed')
  }

  console.log('[Sync] uploadWithAtomicity - done')
}

/**
 * 上传 data.json：直接上传本地数据（不再合并，由文件级 syncedAt 决定覆盖）
 * @returns 上传的书籍数据
 */
export async function uploadData(books?: BookRecord[]): Promise<BookRecord[] | void | DropboxResponse<any>> {
  // 如果没有传入 books，从本地数据库读取
  if (!books) {
    books = await db?.books.toArray() ?? []
  }

  console.log('[Sync] uploadData - starting with', books.length, 'books')
  console.log('[Sync] uploadData - provider:', currentProvider?.type || 'none')

  if (currentProvider) {
    const { data, syncedAt } = serializeData(books)
    console.log('[Sync] uploadData - serialized data size:', data.length, 'bytes')
    console.log('[Sync] uploadData - syncedAt:', syncedAt)

    // 使用原子上传
    await uploadWithAtomicity(currentProvider, DATA_FILENAME, data)
    lastSyncTime = Date.now()
    console.log('[Sync] uploadData - uploaded successfully, lastSyncTime:', lastSyncTime)

    // 更新 localStorage 的 syncedAt（只有在有变化时才更新）
    if (syncedAt) {
      await setLocalSyncedAt(syncedAt)
      console.log('[Sync] uploadData - updated local syncedAt:', syncedAt)
    }

    return books
  }

  // 向后兼容：使用旧的 Dropbox 方式
  console.log('[Sync] uploadData - using Dropbox fallback')
  const { data, syncedAt } = serializeData(books)
  const result = await dbx.filesUpload({
    path: `/${DATA_FILENAME}`,
    mode: { '.tag': 'overwrite' },
    contents: data,
  })
  lastSyncTime = Date.now()
  console.log('[Sync] uploadData - Dropbox upload done, lastSyncTime:', lastSyncTime)

  // 更新 localStorage 的 syncedAt
  if (syncedAt) {
    await setLocalSyncedAt(syncedAt)
  }

  return result
}

/**
 * 立即同步数据（用于关闭页面等场景，绕过 120 秒间隔限制）
 * 直接上传本地数据，不进行合并
 */
export async function uploadDataImmediately(books?: BookRecord[]): Promise<void> {
  // 如果没有传入 books，从本地数据库读取
  if (!books) {
    books = await db?.books.toArray() ?? []
  }

  console.log('[Sync] uploadDataImmediately - starting with', books.length, 'books')

  if (!currentProvider) {
    console.log('[Sync] uploadDataImmediately - no provider, skipping')
    return
  }

  // 直接上传本地数据
  const { data, syncedAt } = serializeData(books)
  await currentProvider.uploadFile(
    `/${DATA_FILENAME}`,
    data,
    { overwrite: true }
  )
  lastSyncTime = Date.now()
  console.log('[Sync] uploadDataImmediately - uploaded successfully, lastSyncTime:', lastSyncTime)

  // 更新 localStorage 的 syncedAt（只有在有变化时才更新）
  if (syncedAt) {
    await setLocalSyncedAt(syncedAt)
    console.log('[Sync] uploadDataImmediately - updated local syncedAt:', syncedAt)
  }
}

/**
 * 获取最后同步时间
 */
export function getLastSyncTime(): number {
  return lastSyncTime
}

// 文件列表获取（使用新提供者）
export async function listFiles(path: string): Promise<any[]> {
  if (currentProvider) {
    return currentProvider.listFiles(path)
  }
  // 向后兼容：使用旧的 Dropbox 方式
  return dbx.filesListFolder({ path }).then((d) => d.result.entries)
}

// 文件下载（使用新提供者）
export async function downloadBooks(path: string): Promise<BookRecord[]> {
  console.log('[Sync] downloadBooks - downloading from:', path)

  if (currentProvider) {
    const blob = await currentProvider.downloadFile(path)
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => {
        try {
          const data = deserializeFullData(reader.result as string)
          // 更新本地 syncedAt 标记
          if (data.syncedAt) {
            setLocalSyncedAt(data.syncedAt)
            lastUploadedDataHash = computeDataHash(data.books)
          }
          console.log('[Sync] downloadBooks - deserialized', data.books?.length ?? 0, 'books')
          resolve(data.books ?? [])
        } catch (e) {
          console.error('[Sync] downloadBooks - Failed to deserialize data:', e)
          reject(e)
        }
      }
      reader.onerror = (e) => {
        console.error('[Sync] downloadBooks - FileReader error:', e)
        reject(e)
      }
      reader.readAsText(blob)
    })
  }

  // 向后兼容：使用旧的 Dropbox 方式
  return dbx
    .filesDownload({ path })
    .then((d) => {
      const blob: Blob = (d.result as any).fileBlob
      return readBlob((r) => r.readAsText(blob))
    })
    .then((d) => deserializeData(d))
}

/**
 * 基于文件级 syncedAt 的同步：比较文件级时间戳，新者覆盖旧者
 * @returns 同步结果信息
 */
export async function syncDataByTimestamp(): Promise<{
  action: 'uploaded' | 'downloaded' | 'unchanged' | 'skipped'
  localSyncedAt?: number
  remoteSyncedAt?: number
  booksCount?: number
}> {
  console.log('[Sync] syncDataByTimestamp - starting...')

  const provider = getSyncProvider()
  if (!provider) {
    console.log('[Sync] syncDataByTimestamp - no provider, skipping')
    return { action: 'skipped' }
  }

  // 获取本地数据
  const localBooks = await db?.books.toArray() ?? []

  // 计算本地实际最新的时间戳：从 localStorage 或书籍数据中获取最大值
  const storedSyncedAt = await getLocalSyncedAt()
  const maxBookUpdatedAt = localBooks.length > 0
    ? Math.max(...localBooks.map(b => b.updatedAt ?? 0))
    : 0
  const localSyncedAt = Math.max(storedSyncedAt ?? 0, maxBookUpdatedAt)

  console.log('[Sync] syncDataByTimestamp - local:', localBooks.length, 'books, syncedAt:', localSyncedAt, '(stored:', storedSyncedAt, ', maxBook:', maxBookUpdatedAt, ')')

  // 下载云端数据
  let remoteData: SerializedBooks | null = null
  try {
    const blob = await provider.downloadFile(`/${DATA_FILENAME}`)
    const text = await blob.text()
    remoteData = deserializeFullData(text)
    console.log('[Sync] syncDataByTimestamp - downloaded, remote syncedAt:', remoteData.syncedAt, 'books:', remoteData.books?.length ?? 0)
  } catch (e) {
    console.log('[Sync] syncDataByTimestamp - no remote data')
  }

  const remoteSyncedAt = remoteData?.syncedAt ?? 0
  const remoteBooks = remoteData?.books ?? []

  // 比较文件级时间戳
  const localTime = localSyncedAt ?? 0
  const remoteTime = remoteSyncedAt ?? 0

  console.log('[Sync] syncDataByTimestamp - comparing: localTime:', localTime, 'vs remoteTime:', remoteTime)

  // 云端数据较新，下载覆盖本地
  if (remoteTime > localTime) {
    console.log('[Sync] syncDataByTimestamp - remote is newer, downloading...')
    await db?.books.clear()
    await db?.books.bulkPut(remoteBooks)

    // 更新本地 syncedAt 标记
    await setLocalSyncedAt(remoteTime)

    // 更新 hash 缓存
    lastUploadedDataHash = computeDataHash(remoteBooks)

    return {
      action: 'downloaded',
      localSyncedAt: localTime,
      remoteSyncedAt: remoteTime,
      booksCount: remoteBooks.length,
    }
  }

  // 本地数据较新，上传覆盖云端
  // uploadData 内部会根据数据内容变化自动决定是否更新 syncedAt
  if (localTime > remoteTime) {
    console.log('[Sync] syncDataByTimestamp - local is newer, uploading...')
    await uploadData(localBooks)
    return {
      action: 'uploaded',
      localSyncedAt: localTime,
      remoteSyncedAt: remoteTime,
      booksCount: localBooks.length,
    }
  }

  // 时间戳相等，无需操作
  console.log('[Sync] syncDataByTimestamp - timestamps equal, no action needed')
  return {
    action: 'unchanged',
    localSyncedAt: localTime,
    remoteSyncedAt: remoteTime,
    booksCount: localBooks.length,
  }
}

/**
 * 获取本地 syncedAt（从 localStorage）
 */
export async function getLocalSyncedAt(): Promise<number | undefined> {
  const stored = localStorage.getItem('flow-synced-at')
  return stored ? parseInt(stored, 10) : undefined
}

/**
 * 设置本地 syncedAt
 */
export async function setLocalSyncedAt(syncedAt: number): Promise<void> {
  localStorage.setItem('flow-synced-at', syncedAt.toString())
}

/**
 * 下载并应用云端 data.json（基于文件级时间戳）
 * @deprecated 使用 syncDataByTimestamp 替代
 */
export async function downloadAndMerge(): Promise<BookRecord[]> {
  console.log('[Sync] downloadAndMerge - deprecated, using syncDataByTimestamp...')
  const result = await syncDataByTimestamp()
  if (result.action === 'downloaded') {
    return await db?.books.toArray() ?? []
  }
  return await db?.books.toArray() ?? []
}

// 兼容旧的 fetcher API
export const dropboxFilesFetcher = (path: string) => listFiles(path)
export const dropboxBooksFetcher = (path: string) => downloadBooks(path)

// ========== 导出备份功能 ==========

export async function pack() {
  const books = await db?.books.toArray()
  const covers = await db?.covers.toArray()
  const files = await db?.files.toArray()

  const zip = new JSZip()
  zip.file(DATA_FILENAME, serializeData(books ?? []).data)
  zip.file('covers.json', JSON.stringify(covers))

  const folder = zip.folder('files')
  files?.forEach((f) => folder?.file(f.file.name, f.file))

  const date = new Intl.DateTimeFormat('fr-CA').format().replaceAll('-', '')

  return zip.generateAsync({ type: 'blob' }).then((content) => {
    saveAs(content, `flow_backup_${date}.zip`)
  })
}

export async function unpack(file: File): Promise<BookRecord[]> {
  const zip = new JSZip()
  await zip.loadAsync(file)

  const booksJSON = zip.file(DATA_FILENAME)
  const coversJSON = zip.file('covers.json')

  if (!booksJSON || !coversJSON) {
    console.error('Invalid backup zip: missing data.json or covers.json')
    return []
  }

  const books = deserializeData(await booksJSON.async('text'))

  await db?.books.bulkPut(books)

  const coversText = await coversJSON.async('text')
  await db?.covers.bulkPut(JSON.parse(coversText))

  const folder = zip.folder('files')
  if (folder) {
    await Promise.all(
      Object.keys(folder.files).map(async (name) => {
        const zipObject = folder.file(name)
        if (!zipObject) return

        const book = books.find((b) => `files/${b.name}` === name)
        if (!book) return

        const data = await zipObject.async('blob')
        const newFile = new File([data], book.name)
        await db?.files.put({ file: newFile, id: book.id })
      })
    )
  }

  return books
}

// ========== EPUB 文件同步功能 ==========

/**
 * 上传单本 EPUB 到云端
 * @param book - 书籍记录
 */
export async function uploadEpub(book: BookRecord): Promise<void> {
  console.log('[Sync] uploadEpub - starting for book:', book.name, '(id:', book.id, ')')

  const provider = getSyncProvider()
  const fileRecord = await db?.files.get(book.id)

  if (!fileRecord) {
    console.error('[Sync] uploadEpub - File not found for book:', book.id)
    throw new Error(`File not found for book: ${book.id}`)
  }

  // 使用书名作为文件名（保持 .epub 后缀）
  const epubName = book.name.replace(/\.epub$/i, '') + '.epub'
  const path = `/epubs/${epubName}`

  console.log('[Sync] uploadEpub - uploading to:', path, 'file size:', fileRecord.file.size, 'bytes')

  await provider.uploadEpub(path, fileRecord.file)

  console.log('[Sync] uploadEpub - done')
}

/**
 * 扫描云端所有 EPUB 文件
 */
export async function scanRemoteEpubs(): Promise<RemoteEpub[]> {
  console.log('[Sync] scanRemoteEpubs - starting...')
  const provider = getSyncProvider()
  const result = await provider.listEpubs()
  console.log('[Sync] scanRemoteEpubs - found', result.length, 'EPUBs in cloud')
  return result
}

/**
 * 下载单本 EPUB 文件
 * @param remoteEpub - 远程 EPUB 信息
 */
export async function downloadEpub(remoteEpub: RemoteEpub): Promise<File> {
  const provider = getSyncProvider()
  const path = `/epubs/${remoteEpub.name}`

  const blob = await provider.downloadFile(path)
  return new File([blob], remoteEpub.name, { type: 'application/epub+zip' })
}

/**
 * 获取待下载的书籍列表（云端有但本地没有实际文件）
 */
export async function getMissingEpubs(): Promise<RemoteEpub[]> {
  console.log('[Sync] getMissingEpubs - starting...')
  const remoteEpubs = await scanRemoteEpubs()
  const localFiles = await db?.files.toArray()

  // 使用本地实际存在的文件名对比（不含 .epub 后缀）
  const localNames = new Set(
    localFiles?.map(f => {
      // 从文件名提取（files 表存储的是实际文件）
      return f.file.name.replace(/\.epub$/i, '')
    }) || []
  )

  const missing = remoteEpubs.filter(epub => !localNames.has(epub.bookName))

  console.log('[Sync] getMissingEpubs - local files:', localNames.size, ', remote EPUBs:', remoteEpubs.length, ', missing:', missing.length)
  return missing
}

/**
 * 同步下载缺失的 EPUB 文件
 * @param epubList - 待下载的 EPUB 列表
 * @param onProgress - 进度回调函数 (current, total, currentName)
 */
export async function syncMissingEpubs(
  epubList: RemoteEpub[],
  onProgress?: (current: number, total: number, currentName: string) => void
): Promise<{
  downloaded: string[]
  failed: { name: string; error: string }[]
}> {
  const downloaded: string[] = []
  const failed: { name: string; error: string }[] = []

  for (let i = 0; i < epubList.length; i++) {
    const epub = epubList[i]
    if (!epub) continue
    onProgress?.(i, epubList.length, epub.name)

    try {
      const file = await downloadEpub(epub)
      await addBook(file)
      downloaded.push(epub.name)
    } catch (error) {
      failed.push({ name: epub.name, error: (error as Error).message })
    }
  }

  return { downloaded, failed }
}
