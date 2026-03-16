import { useCallback, useEffect, useRef } from 'react'
import { useSnapshot } from 'valtio'

import { Annotation } from '@flow/reader/annotation'
import { BookRecord, db } from '@flow/reader/db'
import { BookTab } from '@flow/reader/models'
import { uploadData, getLastSyncTime, syncDataByTimestamp } from '@flow/reader/sync'

import { useRemoteBooks } from './useRemote'

// 两次自动同步之间的最小间隔时间（毫秒）
const SYNC_INTERVAL = 120 * 1000 // 120 秒

/**
 * 检查是否可以进行同步（距离上次同步已超过 SYNC_INTERVAL）
 */
function canSync(): boolean {
  return Date.now() - getLastSyncTime() >= SYNC_INTERVAL
}

/**
 * 执行同步操作（内部使用 getLastSyncTime 检查）
 * 返回合并后的书籍数据
 */
async function doUploadData(books: BookRecord[]): Promise<BookRecord[]> {
  console.log('[Sync] doUploadData - uploading', books.length, 'books')
  const mergedBooks = await uploadData(books)
  console.log('[Sync] doUploadData - done')
  return Array.isArray(mergedBooks) ? mergedBooks : books
}

export function useSync(tab: BookTab) {
  const { mutate } = useRemoteBooks()
  const { location, book } = useSnapshot(tab)

  const id = tab.book.id
  const lastChangesRef = useRef<Partial<BookRecord> | null>(null)
  const syncTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const progressRef = useRef<{ cfi?: string; percentage?: number } | null>(null)
  const isMountedRef = useRef(false)

  // 组件挂载时，从数据库重新加载最新数据（防止后台同步后 valtio 未更新）
  useEffect(() => {
    if (!isMountedRef.current) {
      isMountedRef.current = true
      // 从数据库获取最新数据并更新 valtio
      db?.books.get(id).then((dbBook) => {
        if (!dbBook) return

        const needsUpdate =
          dbBook.annotations?.length !== book.annotations?.length ||
          dbBook.definitions?.length !== book.definitions?.length ||
          dbBook.cfi !== book.cfi ||
          dbBook.percentage !== book.percentage

        if (needsUpdate) {
          console.log('[Sync] useSync - mounted, updating valtio from database:', {
            localAnnotations: book.annotations?.length,
            dbAnnotations: dbBook.annotations?.length,
            localPercentage: book.percentage,
            dbPercentage: dbBook.percentage,
          })
          // 使用 skipTimestamp 避免更新时间戳，防止本地时间戳总是比云端新
          tab.updateBook({
            annotations: dbBook.annotations,
            definitions: dbBook.definitions,
            cfi: dbBook.cfi,
            percentage: dbBook.percentage,
          }, { skipTimestamp: true })
        } else {
          console.log('[Sync] useSync - mounted, data in sync')
        }
      })
    }
  }, [id])

  const sync = useCallback(
    async (changes: Partial<BookRecord>) => {
      console.log('[Sync] useSync - sync called for book:', id, 'changes:', Object.keys(changes))
      console.log('[Sync] useSync - changes content:', JSON.stringify(changes, null, 2))

      // 累积变更
      lastChangesRef.current = {
        ...lastChangesRef.current,
        ...changes,
      }

      console.log('[Sync] useSync - accumulated changes:', Object.keys(lastChangesRef.current || {}))

      // 清除之前的定时器
      if (syncTimeoutRef.current) {
        clearTimeout(syncTimeoutRef.current)
      }

      // 如果可以立即同步，立即执行
      if (canSync()) {
        console.log('[Sync] useSync - can sync immediately, scheduling...')
        syncTimeoutRef.current = setTimeout(async () => {
          try {
            await mutate(
              async (remoteBooks: BookRecord[] | undefined) => {
                console.log('[Sync] useSync - mutate callback, remoteBooks:', remoteBooks?.length ?? 0)
                if (!remoteBooks || !lastChangesRef.current) return remoteBooks

                const changes = lastChangesRef.current
                lastChangesRef.current = null

                const i = remoteBooks.findIndex((b: BookRecord) => b.id === id)
                if (i < 0) {
                  console.log('[Sync] useSync - book not found in remoteBooks')
                  return remoteBooks
                }

                console.log('[Sync] useSync - updating book at index', i)
                console.log('[Sync] useSync - old annotations:', remoteBooks[i]?.annotations?.length ?? 0)
                console.log('[Sync] useSync - new annotations:', changes.annotations?.length ?? 0)

                remoteBooks[i] = {
                  ...remoteBooks[i]!,
                  ...changes,
                }

                console.log('[Sync] useSync - calling doUploadData with', remoteBooks.length, 'books')
                const mergedBooks = await doUploadData(remoteBooks)

                // 更新 valtio 状态：从合并后的数据中找到当前书籍并更新
                const mergedBook = mergedBooks.find((b) => b.id === id)
                if (mergedBook) {
                  const updates: Partial<BookRecord> = {}

                  // 只有在数据实际发生变化时才更新 valtio，避免无限循环
                  if (mergedBook.annotations?.length !== book.annotations?.length) {
                    updates.annotations = mergedBook.annotations
                  }
                  if (mergedBook.definitions?.length !== book.definitions?.length) {
                    updates.definitions = mergedBook.definitions
                  }
                  // 进度信息也需要更新（例如从其他设备同步）
                  if (mergedBook.cfi && mergedBook.cfi !== book.cfi) {
                    updates.cfi = mergedBook.cfi
                  }
                  if (mergedBook.percentage !== undefined && mergedBook.percentage !== book.percentage) {
                    updates.percentage = mergedBook.percentage
                  }

                  if (Object.keys(updates).length > 0) {
                    console.log('[Sync] useSync - updating valtio state with merged book:', Object.keys(updates))
                    // 使用 skipTimestamp 避免更新时间戳，防止本地时间戳总是比云端新
                    tab.updateBook(updates, { skipTimestamp: true })
                  } else {
                    console.log('[Sync] useSync - no changes detected, skipping valtio update')
                  }
                }

                return [...remoteBooks]
              },
              { revalidate: false },
            )
          } catch (error) {
            console.error('[Sync] useSync - Failed to sync:', error)
          }
        }, 100) // 短暂延迟以合并快速连续的变更
        return
      }

      // 如果距离上次同步时间不足，延迟到可以同步时再执行
      const delay = SYNC_INTERVAL - (Date.now() - getLastSyncTime())
      console.log('[Sync] useSync - cannot sync yet, delay:', delay, 'ms')
      syncTimeoutRef.current = setTimeout(async () => {
        try {
          await mutate(
            async (remoteBooks: BookRecord[] | undefined) => {
              console.log('[Sync] useSync - delayed mutate callback, remoteBooks:', remoteBooks?.length ?? 0)
              if (!remoteBooks || !lastChangesRef.current) return remoteBooks

              const changes = lastChangesRef.current
              lastChangesRef.current = null

              const i = remoteBooks.findIndex((b: BookRecord) => b.id === id)
              if (i < 0) {
                console.log('[Sync] useSync - book not found in remoteBooks (delayed)')
                return remoteBooks
              }

              console.log('[Sync] useSync - updating book at index', i, '(delayed)')
              remoteBooks[i] = {
                ...remoteBooks[i]!,
                ...changes,
              }

              const mergedBooks = await doUploadData(remoteBooks)

              // 更新 valtio 状态：从合并后的数据中找到当前书籍并更新
              const mergedBook = mergedBooks.find((b) => b.id === id)
              if (mergedBook) {
                const updates: Partial<BookRecord> = {}

                // 只有在数据实际发生变化时才更新 valtio，避免无限循环
                if (mergedBook.annotations?.length !== book.annotations?.length) {
                  updates.annotations = mergedBook.annotations
                }
                if (mergedBook.definitions?.length !== book.definitions?.length) {
                  updates.definitions = mergedBook.definitions
                }
                // 进度信息也需要更新（例如从其他设备同步）
                if (mergedBook.cfi && mergedBook.cfi !== book.cfi) {
                  updates.cfi = mergedBook.cfi
                }
                if (mergedBook.percentage !== undefined && mergedBook.percentage !== book.percentage) {
                  updates.percentage = mergedBook.percentage
                }

                if (Object.keys(updates).length > 0) {
                  console.log('[Sync] useSync - updating valtio state with merged book (delayed):', Object.keys(updates))
                  // 使用 skipTimestamp 避免更新时间戳，防止本地时间戳总是比云端新
                  tab.updateBook(updates, { skipTimestamp: true })
                } else {
                  console.log('[Sync] useSync - no changes detected (delayed), skipping valtio update')
                }
              }

              return [...remoteBooks]
            },
            { revalidate: false },
          )
        } catch (error) {
          console.error('[Sync] useSync - delayed sync failed:', error)
        }
      }, delay)
    },
    [id, mutate, tab],
  )

  // 清理定时器
  useEffect(() => {
    return () => {
      if (syncTimeoutRef.current) {
        clearTimeout(syncTimeoutRef.current)
      }
    }
  }, [])

  // 进度实时同步：当进度发生变化时，调用 sync 进行同步
  // sync 函数内部会处理 120 秒间隔限制
  // 只有在进度真正变化时才触发
  useEffect(() => {
    const currentProgress = {
      cfi: tab.location?.start.cfi,
      percentage: tab.book.percentage,
    }

    // 检查进度是否真正有变化
    const hasProgressChanged =
      currentProgress.cfi !== progressRef.current?.cfi ||
      currentProgress.percentage !== progressRef.current?.percentage

    if (!hasProgressChanged) return

    // 更新引用
    progressRef.current = currentProgress

    console.log('[Sync] useSync - progress changed, syncing:', currentProgress)

    // 调用 sync 进行同步（内部会处理 120 秒间隔）
    sync({ cfi: currentProgress.cfi, percentage: currentProgress.percentage })
  }, [tab.location?.start.cfi, tab.book.percentage, sync])

  // 关闭页面时强制同步进度（确保进度不丢失，同时对比云端数据新旧）
  useEffect(() => {
    const handleBeforeUnload = () => {
      console.log('[Sync] useSync - syncing on unload with timestamp comparison...')
      // 使用 syncDataByTimestamp 对比云端数据新旧，避免覆盖较新的云端数据
      syncDataByTimestamp().catch((error) => {
        console.error('[Sync] useSync - beforeunload sync failed:', error)
      })
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload)
    }
  }, [sync, tab])

  // annotations 和 definitions 实时同步（用户添加/删除标注时立即同步）
  useEffect(() => {
    console.log('[Sync] useSync - definitions changed:', book.definitions?.length ?? 0)
    sync({
      definitions: book.definitions as string[],
    })
  }, [book.definitions, sync])

  useEffect(() => {
    console.log('[Sync] useSync - annotations changed:', book.annotations?.length ?? 0)
    if (book.annotations && book.annotations.length > 0) {
      console.log('[Sync] useSync - annotations:', JSON.stringify(book.annotations, null, 2))
    }
    sync({
      annotations: book.annotations as Annotation[],
    })
  }, [book.annotations, sync])

  useEffect(() => {
    sync({
      configuration: book.configuration,
    })
  }, [book.configuration, sync])
}
