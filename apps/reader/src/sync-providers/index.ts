export type SyncProviderType = 'dropbox' | 'webdav'

export interface SyncProvider {
  type: SyncProviderType

  // 文件列表获取
  listFiles(path: string): Promise<any[]>

  // 文件下载
  downloadFile(path: string): Promise<Blob>

  // 文件上传
  uploadFile(path: string, content: string | Blob, options?: UploadOptions): Promise<void>

  // EPUB 文件上传
  uploadEpub(path: string, file: File): Promise<void>

  // 列出云端所有 EPUB 文件
  listEpubs(): Promise<RemoteEpub[]>

  // 删除文件
  deleteFile(path: string): Promise<void>

  // 移动/重命名文件（用于原子上传）
  moveFile?(from: string, to: string): Promise<void>

  // 复制文件（用于 Dropbox 原子上传）
  copyFile?(from: string, to: string): Promise<void>

  // 认证检查
  isAuthenticated(): boolean

  // 初始化认证
  initAuth?(): Promise<void>

  // 注销
  logout(): Promise<void>
}

export interface RemoteEpub {
  name: string           // 文件名，如 "百年孤独.epub"
  bookName: string       // 不含后缀，如 "百年孤独"
  size: number           // 文件大小（字节）
  modifiedAt: string     // 最后修改时间（ISO 8601）
}

export interface UploadOptions {
  overwrite?: boolean
}

// 提供者注册表
export const providers: Record<SyncProviderType, () => Promise<SyncProvider>> = {
  dropbox: () => import('./dropbox').then(m => m.createDropboxProvider()),
  webdav: () => import('./webdav').then(m => m.createWebdavProvider()),
}
