import { parseCookies } from 'nookies'
import useSWR from 'swr/immutable'
import { useState, useCallback } from 'react'

import {
  DATA_FILENAME,
  dropboxBooksFetcher,
  dropboxFilesFetcher,
  listFiles,
  downloadBooks,
  mapToToken,
  getSyncProvider,
  SyncProviderType,
  uploadData,
  getLastSyncTime,
  syncDataByTimestamp,
} from '@flow/reader/sync'
import { BookRecord, db } from '@flow/reader/db'

const WEBDAV_CONFIG_KEY = 'webdav-config'

/**
 * 检查 Dropbox 是否已授权
 */
export function isDropboxAuthorized(): boolean {
  if (typeof window === 'undefined') return false
  const cookies = parseCookies()
  return !!cookies[mapToToken['dropbox']]
}

/**
 * 检查 WebDAV 是否已授权
 */
function isWebdavAuthorized(): boolean {
  if (typeof window === 'undefined') return false
  const stored = localStorage.getItem(WEBDAV_CONFIG_KEY)
  if (!stored) return false
  try {
    const config = JSON.parse(stored)
    return !!config.serverUrl && (
      !!config.token || (!!config.username && !!config.password)
    )
  } catch {
    return false
  }
}

/**
 * 获取当前使用的同步提供者类型
 */
function getCurrentProviderType(): SyncProviderType | null {
  if (typeof window === 'undefined') return null

  // 优先使用 localStorage 中记录的提供者类型
  const storedProvider = localStorage.getItem('sync-provider-type') as SyncProviderType | null
  if (storedProvider) {
    // 验证所选提供者是否已授权
    if (storedProvider === 'webdav' && isWebdavAuthorized()) {
      return 'webdav'
    }
    if (storedProvider === 'dropbox' && isDropboxAuthorized()) {
      return 'dropbox'
    }
    // 所选提供者未授权，fallback 到其他已授权的提供者
  }

  // 向后兼容：如果只有 Dropbox 授权，返回 dropbox
  if (isDropboxAuthorized() && !isWebdavAuthorized()) {
    return 'dropbox'
  }

  // 如果只有 WebDAV 授权，返回 webdav
  if (isWebdavAuthorized() && !isDropboxAuthorized()) {
    return 'webdav'
  }

  // 都授权或都未授权，默认返回 null
  return null
}

/**
 * WebDAV 文件列表获取器
 */
async function webdavFilesFetcher(path: string) {
  const result = await listFiles(path)
  return result
}

/**
 * WebDAV 书籍数据获取器
 */
async function webdavBooksFetcher(path: string) {
  const result = await downloadBooks(path)
  return result
}

export function useRemoteFiles() {
  const providerType = getCurrentProviderType()
  const isDropbox = providerType === 'dropbox' && isDropboxAuthorized()
  const isWebdav = providerType === 'webdav' && isWebdavAuthorized()

  // Dropbox
  const dropboxSwr = useSWR(
    isDropbox ? '/files' : null,
    dropboxFilesFetcher,
    { shouldRetryOnError: false }
  )

  // WebDAV
  const webdavSwr = useSWR(
    isWebdav ? '/epubs' : null,
    webdavFilesFetcher,
    { shouldRetryOnError: false }
  )

  return isDropbox ? dropboxSwr : webdavSwr
}

export function useRemoteBooks() {
  const providerType = getCurrentProviderType()
  const isDropbox = providerType === 'dropbox' && isDropboxAuthorized()
  const isWebdav = providerType === 'webdav' && isWebdavAuthorized()

  // Dropbox
  const dropboxSwr = useSWR(
    isDropbox ? `/${DATA_FILENAME}` : null,
    dropboxBooksFetcher,
    { shouldRetryOnError: false }
  )

  // WebDAV
  const webdavSwr = useSWR(
    isWebdav ? `/${DATA_FILENAME}` : null,
    webdavBooksFetcher,
    { shouldRetryOnError: false }
  )

  return isDropbox ? dropboxSwr : webdavSwr
}

/**
 * 检查是否有任何同步提供者已授权
 */
export function isSyncAuthorized(): boolean {
  return isDropboxAuthorized() || isWebdavAuthorized()
}

/**
 * 获取当前授权的提供者类型（用于 UI 显示）
 */
export function getAuthorizedProviderType(): SyncProviderType | null {
  if (typeof window === 'undefined') return null

  const storedProvider = localStorage.getItem('sync-provider-type') as SyncProviderType | null
  if (storedProvider && (
    (storedProvider === 'dropbox' && isDropboxAuthorized()) ||
    (storedProvider === 'webdav' && isWebdavAuthorized())
  )) {
    return storedProvider
  }

  if (isWebdavAuthorized()) return 'webdav'
  if (isDropboxAuthorized()) return 'dropbox'

  return null
}

/**
 * 手动同步 Hook - 用于触发手动同步和获取同步状态
 */
export function useManualSync() {
  const [syncing, setSyncing] = useState(false)
  const [lastSyncTime, setLastSyncTime] = useState<number>(0)
  const [error, setError] = useState<string | null>(null)

  const sync = useCallback(async () => {
    setSyncing(true)
    setError(null)

    try {
      // 使用新的基于文件级时间戳的同步
      const result = await syncDataByTimestamp()
      setLastSyncTime(Date.now())

      console.log('[Sync] useManualSync - sync completed:', result)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sync failed')
      throw err
    } finally {
      setSyncing(false)
    }
  }, [])

  const getLastSyncTimeFormatted = useCallback(() => {
    if (!lastSyncTime) return null
    const date = new Date(lastSyncTime)
    const now = new Date()
    const diff = now.getTime() - date.getTime()
    const minutes = Math.floor(diff / 60000)
    const hours = Math.floor(diff / 3600000)
    const days = Math.floor(diff / 86400000)

    if (minutes < 1) return '刚刚'
    if (minutes < 60) return `${minutes}分钟前`
    if (hours < 24) return `${hours}小时前`
    return `${days}天前`
  }, [lastSyncTime])

  return {
    syncing,
    error,
    lastSyncTime,
    getLastSyncTimeFormatted,
    sync,
  }
}
