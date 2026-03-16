import { useLiveQuery } from 'dexie-react-hooks'

import { db } from '../db'

export function useLibrary() {
  return useLiveQuery(async () => {
    const books = await db?.books.toArray() ?? []
    const fileIds = new Set((await db?.files.toArray() ?? []).map(f => f.id))
    // 仅显示本地有实际文件的书籍
    return books.filter(book => fileIds.has(book.id))
  })
}
