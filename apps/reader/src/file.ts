import { v4 as uuidv4 } from 'uuid'
import SparkMD5 from 'spark-md5'

import ePub, { Book } from '@flow/epubjs'

import { BookRecord, db } from './db'
import { mapExtToMimes } from './mime'
import { unpack, uploadEpub, uploadData, isSyncAuthorized } from './sync'

/**
 * 计算文件哈希值，用作书籍 ID
 */
async function hashFile(file: File): Promise<string> {
  const buffer = await file.arrayBuffer()
  const hash = SparkMD5.ArrayBuffer.hash(buffer)
  return hash
}

export async function fileToEpub(file: File) {
  const data = await file.arrayBuffer()
  return ePub(data)
}

/**
 * 检查 zip 文件是否是 Flow 的备份包
 * Flow 备份包必须包含 data.json 和 covers.json
 */
async function isFlowBackupZip(file: File): Promise<boolean> {
  try {
    const JSZip = (await import('jszip')).default
    const zip = await JSZip.loadAsync(file)
    return !!(zip.file('data.json') && zip.file('covers.json'))
  } catch {
    return false
  }
}

export async function handleFiles(files: Iterable<File>) {
  const books = await db?.books.toArray()
  const newBooks: BookRecord[] = []

  for (const file of files) {
    console.log(file)

    // 检查是否是 zip 文件
    const isZip = mapExtToMimes['.zip'].includes(file.type)
    const isEpub = mapExtToMimes['.epub'].includes(file.type)

    // 如果是 zip 类型，先判断是否是 Flow 备份包
    if (isZip) {
      const isBackup = await isFlowBackupZip(file)
      if (isBackup) {
        const unpackedBooks = await unpack(file)
        newBooks.push(...unpackedBooks)
        continue
      }
      // 如果不是备份包，尝试作为 epub 处理（epub 本质是 zip）
    }

    // 作为 epub 处理
    if (isEpub || isZip) {
      try {
        let book = books?.find((b) => b.name === file.name)

        if (!book) {
          book = await addBook(file)
        }

        newBooks.push(book)
      } catch (error) {
        console.error(`Failed to process file: ${(error as Error).message}`)
      }
      continue
    }

    console.error(`Unsupported file type: ${file.type}`)
  }

  return newBooks
}

export async function addBook(file: File) {
  console.log('[addBook] Starting to add book:', file.name, file.size, file.type)

  // 1. 计算文件哈希作为 ID
  const fileHash = await hashFile(file)
  console.log('[addBook] File hash:', fileHash)

  // 2. 检查本地是否已存在（去重）
  const existingBook = await db?.books.get(fileHash)

  // 检查是否已有实际文件
  const existingFile = await db?.files.get(fileHash)

  if (existingBook && existingFile) {
    // 书籍和文件都存在，直接返回
    console.log('[addBook] Book already exists with file:', existingBook.name)
    return existingBook
  }

  // 书籍存在但文件不存在，需要补充文件
  if (existingBook && !existingFile) {
    console.log('[addBook] Book exists but file missing, adding file only:', existingBook.name)
    const epub = await fileToEpub(file)
    await addFile(fileHash, file, epub)
    return existingBook
  }

  const epub = await fileToEpub(file)
  console.log('[addBook] EPUB loaded')

  // 3. 使用 Promise.race 添加超时，防止 metadata 加载卡住
  let metadata: any
  try {
    metadata = await Promise.race([
      epub.loaded.metadata,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Metadata loading timeout')), 5000)
      )
    ])
    console.log('[addBook] Metadata loaded:', metadata.title)
  } catch (error) {
    console.warn('[addBook] Failed to load metadata, using fallback:', error)
    // 降级：使用文件名作为标题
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
    id: fileHash,
    name: file.name || `${metadata.title}.epub`,
    size: file.size,
    metadata,
    createdAt: Date.now(),
    updatedAt: 0, // 新书籍初始为 0，确保云端数据优先（如果云端有阅读数据）
    _syncVersion: 1,
    definitions: [],
    annotations: [],
  }
  console.log('[addBook] Adding book to DB:', book.name)
  await db?.books.add(book)
  console.log('[addBook] Book added to DB, now adding file and cover')
  await addFile(book.id, file, epub)
  console.log('[addBook] File and cover added')

  // 5. 如果已授权同步，自动上传到云端
  if (await isSyncAuthorized()) {
    console.log('[addBook] Sync authorized, uploading to cloud...')
    try {
      await uploadEpub(book)
      console.log('[addBook] EPUB uploaded to cloud')
      // 更新 data.json
      await uploadData()
      console.log('[addBook] data.json updated')
    } catch (error) {
      console.error('[addBook] Failed to upload to cloud:', error)
      // 上传失败不影响本地操作
    }
  }

  console.log('[addBook] Returning book')
  return book
}

export async function addFile(id: string, file: File, epub?: Book) {
  console.log('[addFile] Adding file:', id, file.name)
  await db?.files.add({ id, file })
  console.log('[addFile] File added')

  if (!epub) {
    epub = await fileToEpub(file)
  }

  try {
    const url = await epub.coverUrl()
    console.log('[addFile] Cover URL:', url)
    const cover = url && (await toDataUrl(url))
    await db?.covers.add({ id, cover })
    console.log('[addFile] Cover added')
  } catch (error) {
    console.warn('[addFile] Failed to load cover, skipping:', error)
    // 降级：没有封面也继续
    await db?.covers.add({ id, cover: null })
  }
}

export function readBlob(fn: (reader: FileReader) => void) {
  return new Promise<string>((resolve) => {
    const reader = new FileReader()
    reader.addEventListener('load', () => {
      resolve(reader.result as string)
    })
    fn(reader)
  })
}

async function toDataUrl(url: string) {
  const res = await fetch(url)
  const buffer = await res.blob()
  return readBlob((r) => r.readAsDataURL(buffer))
}

export async function fetchBook(url: string) {
  console.log('[fetchBook] Fetching book from URL:', url)
  const filename = decodeURIComponent(/\/([^/]*\.epub)$/i.exec(url)?.[1] ?? '')
  console.log('[fetchBook] Extracted filename:', filename)

  const books = await db?.books.toArray()
  const book = books?.find((b) => b.name === filename)

  // 检查是否已有实际文件
  const existingFile = book ? await db?.files.get(book.id) : undefined

  if (book && existingFile) {
    console.log('[fetchBook] Book already exists with file:', book.name)
    return book
  }

  // 书籍存在但文件不存在，需要下载文件并补充
  if (book && !existingFile) {
    console.log('[fetchBook] Book exists but file missing, downloading file...', book.name)
    return fetch(url)
      .then((res) => {
        if (!res.ok) {
          throw new Error(`HTTP error: ${res.status}`)
        }
        return res.blob()
      })
      .then((blob) => {
        const file = new File([blob], filename, { type: 'application/epub+zip' })
        return addBook(file) // addBook 会补充文件
      })
  }

  console.log('[fetchBook] Book not found locally, fetching from remote...')
  return fetch(url)
    .then((res) => {
      console.log('[fetchBook] Response status:', res.status, res.ok)
      if (!res.ok) {
        throw new Error(`HTTP error: ${res.status}`)
      }
      return res.blob()
    })
    .then((blob) => {
      console.log('[fetchBook] Downloaded blob size:', blob.size, 'bytes')
      const file = new File([blob], filename, { type: 'application/epub+zip' })
      console.log('[fetchBook] Created file:', file.name, file.size, file.type, 'bytes')
      return addBook(file)
    })
    .then((book) => {
      console.log('[fetchBook] Book added successfully:', book.name)
      return book
    })
    .catch((error) => {
      console.error('[fetchBook] Error fetching book:', error)
      throw error
    })
}
