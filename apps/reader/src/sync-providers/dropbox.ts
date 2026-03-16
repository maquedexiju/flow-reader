import { Dropbox } from 'dropbox'
import { parseCookies, destroyCookie } from 'nookies'

import { SyncProvider, RemoteEpub } from './index'

const DROPBOX_REFRESH_TOKEN_KEY = 'dropbox-refresh-token'

export function createDropboxProvider(): SyncProvider {
  const dbx = new Dropbox({
    clientId: process.env.NEXT_PUBLIC_DROPBOX_CLIENT_ID,
    refreshToken: '__fake_token__',
  })

  let _refreshPromise: Promise<void> | undefined

  // Override refreshAccessToken to use our API
  dbx.auth.refreshAccessToken = () => {
    const cookies = parseCookies()
    const refreshToken = cookies[DROPBOX_REFRESH_TOKEN_KEY]

    if (!refreshToken) {
      return Promise.reject(new Error('No refresh token'))
    }

    _refreshPromise ??= fetch('/api/refresh')
      .then((res) => res.json())
      .then((data) => {
        dbx.auth.setAccessToken(data.accessToken)
        dbx.auth.setAccessTokenExpiresAt(data.accessTokenExpiresAt)
      })
      .finally(() => {
        _refreshPromise = undefined
      })

    return _refreshPromise
  }

  return {
    type: 'dropbox',

    isAuthenticated(): boolean {
      return !!parseCookies()[DROPBOX_REFRESH_TOKEN_KEY]
    },

    async listFiles(path: string): Promise<any[]> {
      const result = await dbx.filesListFolder({ path })
      return result.result.entries
    },

    async downloadFile(path: string): Promise<Blob> {
      const result = await dbx.filesDownload({ path })
      return (result.result as any).fileBlob
    },

    async uploadFile(path: string, content: string | Blob): Promise<void> {
      await dbx.filesUpload({
        path,
        mode: { '.tag': 'overwrite' },
        contents: content,
      })
    },

    async initAuth(): Promise<void> {
      const redirectUri = window.location.origin + '/api/callback/dropbox'

      const authUrl = await dbx.auth.getAuthenticationUrl(
        redirectUri,
        JSON.stringify({ redirectUri }),
        'code',
        'offline',
      )

      window.open(authUrl as string, '_blank')
    },

    async logout(): Promise<void> {
      destroyCookie(null, DROPBOX_REFRESH_TOKEN_KEY, { path: '/' })
    },

    uploadEpub(_path: string, _file: File): Promise<void> {
      return Promise.reject(new Error('Dropbox uploadEpub not implemented'))
    },

    listEpubs(): Promise<RemoteEpub[]> {
      return Promise.reject(new Error('Dropbox listEpubs not implemented'))
    },

    async deleteFile(path: string): Promise<void> {
      await dbx.filesDeleteV2({ path })
    },

    async moveFile(from: string, to: string): Promise<void> {
      // Dropbox 使用 copy + delete 实现 move
      await dbx.filesCopyV2({
        from_path: from,
        to_path: to,
      })
      await dbx.filesDeleteV2({ path: from })
    },

    async copyFile(from: string, to: string): Promise<void> {
      await dbx.filesCopyV2({
        from_path: from,
        to_path: to,
      })
    },
  }
}
