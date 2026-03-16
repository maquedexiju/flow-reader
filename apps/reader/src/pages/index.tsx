import { useBoolean } from '@literal-ui/hooks'
import clsx from 'clsx'
import { useLiveQuery } from 'dexie-react-hooks'
import Head from 'next/head'
import { useRouter } from 'next/router'
import React, { useEffect, useState } from 'react'
import {
  MdCheckBox,
  MdCheckBoxOutlineBlank,
  MdCheckCircle,
  MdOutlineFileDownload,
  MdOutlineShare,
} from 'react-icons/md'
import { useSet } from 'react-use'
import { usePrevious } from 'react-use'

import { ReaderGridView, Button, TextField, DropZone } from '../components'
import { BookRecord, CoverRecord, db } from '../db'
import { addFile, fetchBook, handleFiles } from '../file'
import {
  useDisablePinchZooming,
  useLibrary,
  useMobile,
  useRemoteBooks,
  useRemoteFiles,
  useTranslation,
  isDropboxAuthorized,
} from '../hooks'
import { reader, useReaderSnapshot } from '../models'
import { lock } from '../styles'
import { dbx, mapToToken, pack, uploadData, uploadDataImmediately, getSyncProvider, autoInitSyncProvider, SyncProviderType, scanRemoteEpubs, getMissingEpubs, syncMissingEpubs, uploadEpub, RemoteEpub, DATA_FILENAME, syncDataByTimestamp, getLocalSyncedAt, setLocalSyncedAt } from '../sync'
import { copy } from '../utils'

const placeholder = `data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect fill="gray" fill-opacity="0" width="1" height="1"/></svg>`

const SOURCE = 'src'

// 格式化文件大小
function formatSize(bytes: number): string {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}

export default function Index() {
  const { focusedTab } = useReaderSnapshot()
  const router = useRouter()
  const src = new URL(window.location.href).searchParams.get(SOURCE)
  const [loading, setLoading] = useState(!!src)

  useDisablePinchZooming()

  useEffect(() => {
    let src = router.query[SOURCE]
    if (!src) return
    if (!Array.isArray(src)) src = [src]

    Promise.all(
      src.map((s) =>
        fetchBook(s).then((b) => {
          reader.addTab(b)
        }),
      ),
    ).finally(() => setLoading(false))
  }, [router.query])

  useEffect(() => {
    if ('launchQueue' in window && 'LaunchParams' in window) {
      window.launchQueue.setConsumer((params) => {
        console.log('launchQueue', params)
        if (params.files.length) {
          Promise.all(params.files.map((f) => f.getFile()))
            .then((files) => handleFiles(files))
            .then((books) => books.forEach((b) => reader.addTab(b)))
        }
      })
    }
  }, [])

  useEffect(() => {
    router.beforePopState(({ url }) => {
      if (url === '/') {
        reader.clear()
      }
      return true
    })
  }, [router])

  return (
    <>
      <Head>
        {/* https://github.com/microsoft/vscode/blob/36fdf6b697cba431beb6e391b5a8c5f3606975a1/src/vs/code/browser/workbench/workbench.html#L16 */}
        {/* Disable pinch zooming */}
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1.0, maximum-scale=1.0, minimum-scale=1.0, user-scalable=no"
        />
        <title>{focusedTab?.title ?? 'Flow'}</title>
      </Head>
      <ReaderGridView />
      {loading || <Library />}
    </>
  )
}

const Library: React.FC = () => {
  const books = useLibrary()
  const covers = useLiveQuery(() => db?.covers.toArray() ?? [])
  const t = useTranslation('home')

  const { data: remoteBooks, mutate: mutateRemoteBooks } = useRemoteBooks()
  const { data: remoteFiles, mutate: mutateRemoteFiles } = useRemoteFiles()
  const previousRemoteBooks = usePrevious(remoteBooks)
  const previousRemoteFiles = usePrevious(remoteFiles)

  const [select, toggleSelect] = useBoolean(false)
  const [selectedBookIds, { add, has, toggle, reset }] = useSet<string>()

  const [loading, setLoading] = useState<string | undefined>()
  const [readyToSync, setReadyToSync] = useState(false)
  const [currentProvider, setCurrentProvider] = useState<SyncProviderType | null>(null)

  // EPUB 同步相关状态
  const [isCheckingSync, setIsCheckingSync] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [syncProgress, setSyncProgress] = useState<{ current: number; total: number; currentName: string } | null>(null)
  const [missingEpubs, setMissingEpubs] = useState<RemoteEpub[] | null>(null)
  const [syncResult, setSyncResult] = useState<{ downloaded: string[]; failed: { name: string; error: string }[] } | null>(null)

  // data.json 同步相关状态
  const [isSyncingData, setIsSyncingData] = useState(false)

  const { groups } = useReaderSnapshot()

  // 处理文件添加并自动上传到云端
  const handleFilesAndUpload = async (files: FileList) => {
    const newBooks = await handleFiles(files)
    // 上传新添加的书籍到云端
    if ((isDropboxAuthorized() || currentProvider === 'webdav') && newBooks.length > 0) {
      for (const book of newBooks) {
        try {
          await uploadEpub(book)
        } catch (error) {
          console.error(`Failed to upload ${book.name}:`, error)
        }
      }
    }
    return newBooks
  }

  // 检查云端书籍
  const handleCheckSync = async () => {
    setIsCheckingSync(true)
    try {
      const missing = await getMissingEpubs()
      setMissingEpubs(missing)
    } catch (error) {
      console.error('Failed to check sync:', error)
      setMissingEpubs([])
    } finally {
      setIsCheckingSync(false)
    }
  }

  // 同步 data.json：使用文件级时间戳比较，新者覆盖旧者
  const handleSyncData = async () => {
    if (!isDropboxAuthorized() && currentProvider !== 'webdav') {
      alert('请先在设置中授权同步服务')
      return
    }

    setIsSyncingData(true)
    try {
      // 使用新的基于文件级时间戳的同步
      const result = await syncDataByTimestamp()

      console.log('[Sync] handleSyncData - result:', result)

      // 根据结果显示消息
      let message = ''
      switch (result.action) {
        case 'uploaded':
          message = `本地数据较新，已上传到云端\n同步了 ${result.booksCount} 本书`
          break
        case 'downloaded':
          message = `云端数据较新，已下载到本地\n同步了 ${result.booksCount} 本书`
          break
        case 'unchanged':
          message = '本地和云端数据相同，无需同步'
          break
        case 'skipped':
          message = '同步提供者未初始化，请检查同步配置'
          break
      }

      // 更新远程状态
      const currentBooks = await db?.books.toArray() ?? []
      mutateRemoteBooks(currentBooks, { revalidate: false })

      alert(message)
    } catch (error) {
      console.error('Failed to sync data.json:', error)
      alert('同步失败：' + (error as Error).message)
    } finally {
      setIsSyncingData(false)
    }
  }

  // 开始下载
  const handleStartDownload = async () => {
    if (!missingEpubs || missingEpubs.length === 0) return

    setMissingEpubs(null)
    setIsSyncing(true)
    setSyncProgress({ current: 0, total: missingEpubs.length, currentName: '' })

    try {
      const result = await syncMissingEpubs(missingEpubs, (current, total, currentName) => {
        setSyncProgress({ current, total, currentName })
      })
      setSyncResult(result)
      setIsSyncing(false)
      setSyncProgress(null)
    } catch (error) {
      console.error('Download failed:', error)
      setIsSyncing(false)
      setSyncProgress(null)
    }
  }

  // 关闭结果弹窗
  const handleCloseResult = () => {
    setSyncResult(null)
  }

  // 自动初始化同步提供者
  useEffect(() => {
    autoInitSyncProvider().then(setCurrentProvider)
  }, [])

  // 关闭网页时强制同步
  useEffect(() => {
    // 页面刚加载时不立即同步，避免覆盖云端的最新数据
    // 使用 setTimeout 延迟激活 beforeunload 处理器
    let activated = false
    const timer = setTimeout(() => {
      activated = true
    }, 5000) // 5 秒后才激活

    const handleBeforeUnload = async (e: BeforeUnloadEvent) => {
      if (!activated) {
        // 页面刚加载，不执行同步
        return
      }

      // 使用 syncDataByTimestamp 进行同步（会对比云端数据的新旧）
      try {
        console.log('[Sync] Before unload, syncing with timestamp comparison...')
        await syncDataByTimestamp()
      } catch (error) {
        console.error('[Sync] Before unload sync failed:', error)
      }
    }

    window.addEventListener('beforeunload', handleBeforeUnload)

    return () => {
      clearTimeout(timer)
      window.removeEventListener('beforeunload', handleBeforeUnload)
    }
  }, [])

  // 页面初始化时同步远程文件列表和本地数据
  useEffect(() => {
    // 未授权时不执行同步
    if (!isDropboxAuthorized() && currentProvider !== 'webdav') return
    if (previousRemoteFiles && remoteFiles) {
      // 远程文件列表加载完成，但这个 useEffect 不再负责同步
      // 同步逻辑由下面的 remoteBooks useEffect 处理
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remoteFiles, currentProvider])

  // 页面初始化时同步远程 data.json 和本地数据 - 使用文件级时间戳
  useEffect(() => {
    // 未授权时不执行同步
    if (!isDropboxAuthorized() && currentProvider !== 'webdav') return

    // 使用新的基于文件级时间戳的同步
    syncDataByTimestamp().then(async (result) => {
      console.log('[Sync] Initial sync result:', result)

      // 更新远程状态
      const currentBooks = await db?.books.toArray() ?? []
      mutateRemoteBooks(currentBooks, { revalidate: false })

      // 无论同步结果如何，都标记为可以同步
      setReadyToSync(true)
    }).catch((error) => {
      console.error('[Sync] Initial sync failed:', error)
      // 即使同步失败，也标记为可以同步（后续可以手动同步）
      setReadyToSync(true)
    })

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentProvider])

  useEffect(() => {
    // 未授权时不执行同步
    if (!isDropboxAuthorized() && currentProvider !== 'webdav') return
    if (!remoteFiles || !readyToSync) return

    db?.books.toArray().then(async (books) => {
      for (const remoteFile of remoteFiles) {
        const book = books.find((b) => b.name === remoteFile.name)
        if (!book) continue

        const file = await db?.files.get(book.id)
        if (file) continue

        setLoading(book.id)

        // 使用 provider 下载文件（仅 Dropbox 支持文件下载）
        if (currentProvider === 'dropbox') {
          await dbx
            .filesDownload({ path: `/files/${remoteFile.name}` })
            .then((d) => {
              const blob: Blob = (d.result as any).fileBlob
              return addFile(book.id, new File([blob], book.name))
            })
        }
        // WebDAV 目前只同步 data.json，不同步实际文件

        setLoading(undefined)
      }
    })
  }, [readyToSync, remoteFiles, currentProvider])

  // 当本地有书籍且云端没有数据时，上传本地数据到云端
  // 注意：这个逻辑已被 syncDataByTimestamp 替代，保留用于处理云端初始为空的情况
  useEffect(() => {
    if (!isDropboxAuthorized() && currentProvider !== 'webdav') return
    if (!readyToSync) {
      console.log('[Sync] Not ready to sync yet, skipping')
      return
    }

    // 只有在云端确实没有数据时才上传
    db?.books.toArray().then(async (books) => {
      console.log('[Sync] Checking if cloud is empty, local books:', books?.length ?? 0)
      if (!books || books.length === 0) return

      // 检查云端是否有 data.json
      const provider = getSyncProvider()
      if (!provider) return

      try {
        const blob = await provider.downloadFile(`/${DATA_FILENAME}`)
        const text = await blob.text()
        const data = JSON.parse(text)
        const remoteSyncedAt = data.syncedAt ?? 0

        // 如果云端有时间戳，说明有数据，不再上传
        if (remoteSyncedAt > 0) {
          console.log('[Sync] Cloud has data with syncedAt:', remoteSyncedAt, ', skipping upload')
          return
        }

        // 云端 syncedAt 为 0 或不存在，可能是旧数据，上传本地
        console.log('[Sync] Cloud data has no syncedAt, uploading local data')
      } catch (e) {
        // 云端没有 data.json，需要上传
        console.log('[Sync] Cloud has no data.json, uploading local books:', books.length)
      }

      const localSyncedAt = await getLocalSyncedAt() ?? Date.now()
      await uploadData(books)
      mutateRemoteBooks(books, { revalidate: false })
    })
  }, [readyToSync, mutateRemoteBooks, currentProvider])

  useEffect(() => {
    if (!select) reset()
  }, [reset, select])

  if (groups.length) return null
  if (!books) return null

  const selectedBooks = [...selectedBookIds].map(
    (id) => books.find((b) => b.id === id)!,
  )
  const allSelected = selectedBookIds.size === books.length

  return (
    <DropZone
      className="scroll-parent h-full p-4"
      onDrop={(e) => {
        const bookId = e.dataTransfer.getData('text/plain')
        const book = books.find((b) => b.id === bookId)
        if (book) reader.addTab(book)

        handleFilesAndUpload(e.dataTransfer.files)
      }}
    >
      <div className="mb-4 space-y-2.5">
        <div>
          <TextField
            name={SOURCE}
            placeholder="https://link.to/remote.epub"
            type="url"
            hideLabel
            actions={[
              {
                title: t('share'),
                Icon: MdOutlineShare,
                onClick(el) {
                  if (el?.reportValidity()) {
                    copy(`${window.location.origin}/?${SOURCE}=${el.value}`)
                  }
                },
              },
              {
                title: t('download'),
                Icon: MdOutlineFileDownload,
                async onClick(el) {
                  if (el?.reportValidity()) {
                    try {
                      console.log('[Download] Starting download, currentProvider:', currentProvider, 'isDropboxAuthorized:', isDropboxAuthorized())
                      const book = await fetchBook(el.value)
                      console.log('[Download] Book downloaded:', book?.name)
                      // 下载成功后，上传到云端同步
                      console.log('[Download] Checking sync condition, book:', !!book, 'isDropbox:', isDropboxAuthorized(), 'isWebDAV:', currentProvider === 'webdav')
                      if (book && (isDropboxAuthorized() || currentProvider === 'webdav')) {
                        console.log('[Download] Sync condition met, uploading...')
                        setLoading(book.id)
                        const allBooks = await db?.books.toArray()
                        console.log('[Download] All books from DB:', allBooks?.length ?? 0)
                        if (allBooks) {
                          await uploadData(allBooks)
                          // 上传成功后，更新远程状态
                          mutateRemoteBooks(allBooks, { revalidate: false })
                        }
                        setLoading(undefined)
                      } else {
                        console.log('[Download] Sync condition NOT met, skipping upload')
                      }
                    } catch (error) {
                      console.error('Failed to download book:', error)
                      alert('下载失败，请检查链接是否有效或书籍格式是否正确')
                    }
                  }
                },
              },
            ]}
          />
        </div>
        <div className="flex items-center justify-between gap-4">
          <div className="space-x-2">
            {books.length ? (
              <Button variant="secondary" onClick={toggleSelect}>
                {t(select ? 'cancel' : 'select')}
              </Button>
            ) : (
              <Button
                variant="secondary"
                disabled={!books}
                onClick={() => {
                  fetchBook(
                    'https://epubtest.org/books/Fundamental-Accessibility-Tests-Basic-Functionality-v1.0.0.epub',
                  )
                }}
              >
                {t('download_sample_book')}
              </Button>
            )}
            {select &&
              (allSelected ? (
                <Button variant="secondary" onClick={reset}>
                  {t('deselect_all')}
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  onClick={() => books.forEach((b) => add(b.id))}
                >
                  {t('select_all')}
                </Button>
              ))}
          </div>
          <div className="space-x-2">
            {select ? (
              <>
                <Button
                  disabled={!isDropboxAuthorized() && currentProvider !== 'webdav'}
                  title={!isDropboxAuthorized() && currentProvider !== 'webdav' ? '请先在设置中授权同步服务' : undefined}
                  onClick={async () => {
                    if (!isDropboxAuthorized() && currentProvider !== 'webdav') {
                      alert('请先在设置中授权同步服务')
                      return
                    }
                    toggleSelect()

                    const provider = getSyncProvider()

                    for (const book of selectedBooks) {
                      const file = await db?.files.get(book.id)
                      if (!file) continue

                      setLoading(book.id)

                      // 上传到 /epubs/ 目录
                      await provider.uploadEpub(`/epubs/${book.name}`, file.file)

                      setLoading(undefined)
                    }

                    mutateRemoteFiles()
                  }}
                >
                  {t('upload')}
                </Button>
                <Button
                  disabled={!isDropboxAuthorized() && currentProvider !== 'webdav'}
                  title={!isDropboxAuthorized() && currentProvider !== 'webdav' ? '请先在设置中授权同步服务' : undefined}
                  onClick={async () => {
                    if (!isDropboxAuthorized() && currentProvider !== 'webdav') {
                      alert('请先在设置中授权同步服务')
                      return
                    }
                    toggleSelect()
                    const bookIds = [...selectedBookIds]

                    // 1. 只删除本地数据，不删除云端 EPUB（云端保留备份）
                    db?.books.bulkDelete(bookIds)
                    db?.covers.bulkDelete(bookIds)
                    db?.files.bulkDelete(bookIds)

                    // 2. 更新 data.json（反映本地状态）
                    const allBooks = await db?.books.toArray() ?? []
                    await uploadData(allBooks)
                    mutateRemoteBooks(allBooks, { revalidate: false })

                    // ⚠️ 注意：不删除云端 EPUB 文件，保留备份
                  }}
                >
                  {t('delete')}
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="secondary"
                  disabled={!isDropboxAuthorized() && currentProvider !== 'webdav'}
                  onClick={handleCheckSync}
                >
                  {isCheckingSync ? '检查中...' : '云书下载'}
                </Button>
                <Button
                  variant="secondary"
                  disabled={!isDropboxAuthorized() && currentProvider !== 'webdav'}
                  onClick={handleSyncData}
                >
                  {isSyncingData ? '同步中...' : '云同步'}
                </Button>
                <Button className="relative">
                  <input
                    type="file"
                    accept="application/epub+zip,application/epub,application/zip"
                    className="absolute inset-0 cursor-pointer opacity-0"
                    onChange={(e) => {
                      const files = e.target.files
                      if (files) handleFilesAndUpload(files)
                    }}
                    multiple
                  />
                  {t('import')}
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="scroll h-full">
        <ul
          className="grid"
          style={{
            gridTemplateColumns: `repeat(auto-fill, minmax(calc(80px + 3vw), 1fr))`,
            columnGap: lock(16, 32),
            rowGap: lock(24, 40),
          }}
        >
          {books.map((book) => (
            <Book
              key={book.id}
              book={book}
              covers={covers}
              select={select}
              selected={has(book.id)}
              loading={loading === book.id}
              toggle={toggle}
            />
          ))}
        </ul>
      </div>

      {/* 检查后弹框：显示待下载列表 */}
      {missingEpubs !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
          <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4">
            <h2 className="text-lg font-bold mb-4">发现 {missingEpubs.length} 本云端书籍</h2>
            {missingEpubs.length === 0 ? (
              <div className="text-center">
                <p className="text-gray-500 mb-4">云端没有新书籍</p>
                <Button variant="secondary" onClick={() => setMissingEpubs(null)}>
                  完成
                </Button>
              </div>
            ) : (
              <>
                <div className="max-h-64 overflow-y-auto mb-4">
                  <ul className="space-y-1">
                    {missingEpubs.map(epub => (
                      <li key={epub.name} className="text-sm flex justify-between">
                        <span className="truncate">{epub.bookName}</span>
                        <span className="text-gray-400 text-xs whitespace-nowrap ml-2">{formatSize(epub.size)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="flex gap-2 justify-end">
                  <Button variant="secondary" onClick={() => setMissingEpubs(null)}>
                    取消
                  </Button>
                  <Button onClick={handleStartDownload}>
                    下载全部 ({missingEpubs.length})
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* 下载进度弹窗 */}
      {isSyncing && syncProgress && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
          <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4">
            <h2 className="text-lg font-bold mb-4">正在下载...</h2>
            <p className="mb-2 text-sm text-gray-600 truncate">
              {syncProgress.currentName}
            </p>
            <p className="mb-2">
              进度：{syncProgress.current} / {syncProgress.total}
            </p>
            <div className="w-full bg-gray-200 rounded-full h-2">
              <div
                className="bg-blue-500 h-2 rounded-full transition-all"
                style={{ width: `${(syncProgress.current / syncProgress.total) * 100}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* 下载结果弹窗 */}
      {syncResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
          <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4">
            <h2 className="text-lg font-bold mb-4">同步完成</h2>
            <div className="space-y-2">
              <p className="text-green-600">成功下载：{syncResult.downloaded.length} 本</p>
              {syncResult.failed.length > 0 && (
                <div>
                  <p className="text-red-600 mb-2">失败：{syncResult.failed.length} 本</p>
                  <ul className="text-sm text-gray-500 max-h-32 overflow-y-auto">
                    {syncResult.failed.map(f => (
                      <li key={f.name}>{f.name}: {f.error}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            <div className="mt-4 text-right">
              <Button onClick={handleCloseResult}>完成</Button>
            </div>
          </div>
        </div>
      )}
    </DropZone>
  )
}

interface BookProps {
  book: BookRecord
  covers?: CoverRecord[]
  select?: boolean
  selected?: boolean
  loading?: boolean
  toggle: (id: string) => void
}
const Book: React.FC<BookProps> = ({
  book,
  covers,
  select,
  selected,
  loading,
  toggle,
}) => {
  const remoteFiles = useRemoteFiles()

  const router = useRouter()
  const mobile = useMobile()

  const cover = covers?.find((c) => c.id === book.id)?.cover
  const remoteFile = remoteFiles.data?.find((f: any) => f.name === book.name)

  const Icon = selected ? MdCheckBox : MdCheckBoxOutlineBlank

  return (
    <div className="relative flex flex-col">
      <div
        role="button"
        className="border-inverse-on-surface relative border"
        onClick={async () => {
          if (select) {
            toggle(book.id)
          } else {
            if (mobile) await router.push('/_')
            reader.addTab(book)
          }
        }}
      >
        <div
          className={clsx(
            'absolute bottom-0 h-1 bg-blue-500',
            loading && 'progress-bit w-[5%]',
          )}
        />
        {book.percentage !== undefined && (
          <div className="typescale-body-large absolute right-0 bg-gray-500/60 px-2 text-gray-100">
            {(book.percentage * 100).toFixed()}%
          </div>
        )}
        <img
          src={cover ?? placeholder}
          alt="Cover"
          className="mx-auto aspect-[9/12] object-cover"
          draggable={false}
        />
        {select && (
          <div className="absolute bottom-1 right-1">
            <Icon
              size={24}
              className={clsx(
                '-m-1',
                selected ? 'text-tertiary' : 'text-outline',
              )}
            />
          </div>
        )}
      </div>

      <div
        className="line-clamp-2 text-on-surface-variant typescale-body-small lg:typescale-body-medium mt-2 w-full"
        title={book.name}
      >
        <MdCheckCircle
          className={clsx(
            'mr-1 mb-0.5 inline',
            remoteFile ? 'text-tertiary' : 'text-surface-variant',
          )}
          size={16}
        />
        {book.name}
      </div>
    </div>
  )
}
