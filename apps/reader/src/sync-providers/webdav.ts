import { SyncProvider, UploadOptions, RemoteEpub } from './index'

export interface WebdavConfig {
  serverUrl: string
  username?: string
  password?: string
  token?: string
}

const WEBDAV_CONFIG_KEY = 'webdav-config'

function isDebugMode(): boolean {
  return typeof window !== 'undefined' && (
    (window as any).__WEBDAV_DEBUG === true
  )
}

function loadConfig(): WebdavConfig | null {
  if (typeof window === 'undefined') return null
  const stored = localStorage.getItem(WEBDAV_CONFIG_KEY)
  if (stored) {
    try {
      const config = JSON.parse(stored)
      return config
    } catch (e) {
      console.error('[WebDAV] Failed to parse config:', e)
      return null
    }
  }
  return null
}

function saveConfig(cfg: WebdavConfig): void {
  localStorage.setItem(WEBDAV_CONFIG_KEY, JSON.stringify(cfg))
}

/**
 * 直接向 WebDAV 服务器发送请求（不使用代理）
 * 需要服务器配置 CORS 允许跨域请求
 */
async function request(endpoint: string, options: RequestInit = {}): Promise<Response> {
  const cfg = loadConfig()
  if (!cfg) throw new Error('WebDAV not configured')
  if (!cfg.serverUrl) throw new Error('WebDAV server URL not configured')

  // 确保 URL 末尾有斜杠，避免 301 重定向导致 CORS 预检失败
  let baseUrl = cfg.serverUrl
  if (!baseUrl.endsWith('/')) {
    baseUrl = baseUrl + '/'
  }

  // 构建完整的 WebDAV URL
  const path = endpoint.startsWith('/') ? endpoint.slice(1) : endpoint
  const url = `${baseUrl}${path}`

  // 构建认证头
  const headers = new Headers(options.headers || {})

  if (cfg.token) {
    headers.set('Authorization', `Bearer ${cfg.token}`)
  } else if (cfg.username && cfg.password) {
    // 使用 UTF-8 编码处理用户名密码，避免非 ASCII 字符问题
    const credentials = `${cfg.username}:${cfg.password}`
    const encoded = btoa(unescape(encodeURIComponent(credentials)))
    headers.set('Authorization', `Basic ${encoded}`)
  } else {
    throw new Error('No authentication credentials provided')
  }

  // 使用 same-origin 而非 include，避免 CORS credentials 与 * 冲突
  // WebDAV 使用 Authorization 头认证，不需要 cookies
  const response = await fetch(url, {
    ...options,
    headers,
    credentials: 'same-origin',
  })

  return response
}

async function parsePropfindResponse(xmlText: string): Promise<any[]> {
  const parser = new DOMParser()
  const xmlDoc = parser.parseFromString(xmlText, 'text/xml')

  const entries: any[] = []
  // Nextcloud 使用小写 d: 命名空间
  const responses = xmlDoc.getElementsByTagName('d:response')

  for (let i = 0; i < responses.length; i++) {
    const response = responses[i] as any
    const href = response.getElementsByTagName('d:href')[0]?.textContent?.trim()
    if (!href) continue

    // 获取资源类型
    const resourceTypeEl = response.getElementsByTagName('d:resourcetype')[0]
    const isCollection = resourceTypeEl?.getElementsByTagName('d:collection').length > 0

    // 获取文件大小
    const sizeStr = response.getElementsByTagName('d:getcontentlength')[0]?.textContent?.trim()

    // 获取最后修改时间
    const lastModifiedStr = response.getElementsByTagName('d:getlastmodified')[0]?.textContent?.trim()

    const entry = {
      '.tag': isCollection ? 'folder' : 'file',
      name: decodeURIComponent(href.split('/').filter(Boolean).pop() || ''),
      path_display: href,
      size: sizeStr ? parseInt(sizeStr, 10) : undefined,
      server_modified: lastModifiedStr || undefined,
    }

    entries.push(entry)
  }

  return entries
}

export function createWebdavProvider(): SyncProvider {
  return {
    type: 'webdav',

    isAuthenticated(): boolean {
      const cfg = loadConfig()
      if (!cfg) return false
      return !!cfg.serverUrl && (
        !!cfg.token || (!!cfg.username && !!cfg.password)
      )
    },

    async listFiles(path: string): Promise<any[]> {
      // WebDAV PROPFIND 需要路径
      const normalizedPath = path === '/' ? '' : path

      const response = await request(normalizedPath, {
        method: 'PROPFIND',
        headers: {
          'Depth': '1',  // Depth: 1 获取目录本身和直接子文件
        },
      })

      if (!response.ok) {
        // 如果是 404，返回空数组（目录不存在）
        if (response.status === 404) {
          return []
        }
        const errorText = await response.text().catch(() => 'unknown error')
        const error = `WebDAV PROPFIND failed: ${response.status} ${response.statusText} - ${errorText}`
        console.error('[WebDAV] listFiles error:', error)
        throw new Error(error)
      }

      const xml = await response.text()
      const entries = await parsePropfindResponse(xml)

      // 过滤掉目录本身（路径以 / 结尾的是目录）
      const files = entries.filter(e => !e.path_display.endsWith('/'))
      return files
    },

    async downloadFile(path: string): Promise<Blob> {
      const response = await request(path, { method: 'GET' })

      if (!response.ok) {
        // 如果是 404，返回空 blob（文件不存在）
        if (response.status === 404) {
          return new Blob(['{"version":1,"dbVersion":5,"books":[]}'], { type: 'application/json' })
        }
        const errorText = await response.text().catch(() => 'unknown error')
        const error = `WebDAV GET failed: ${response.status} ${response.statusText} - ${errorText}`
        console.error('[WebDAV] Download error:', error)
        throw new Error(error)
      }

      const blob = await response.blob()
      return blob
    },

    async uploadFile(path: string, content: string | Blob, options?: UploadOptions): Promise<void> {
      // WebDAV 使用 PUT 方法
      // 423 Locked 时重试，最多 3 次
      let lastError: Error | undefined
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const response = await request(path, {
            method: 'PUT',
            body: content,
            headers: {
              'Content-Type': typeof content === 'string' ? 'application/json' : 'application/octet-stream',
              'Depth': '0',
            },
          })

          if (!response.ok) {
            const errorText = await response.text().catch(() => 'unknown error')
            const error = `WebDAV PUT failed: ${response.status} ${response.statusText} - ${errorText}`
            console.error('[WebDAV] Upload error:', error)

            // 423 Locked 时重试
            if (response.status === 423) {
              await new Promise(resolve => setTimeout(resolve, 1000 * attempt))
              continue
            }

            throw new Error(error)
          }

          return
        } catch (error) {
          lastError = error as Error
          if (attempt >= 3) {
            throw lastError
          }
        }
      }

      throw lastError
    },

    async initAuth(): Promise<void> {
      // WebDAV 的认证在设置页面直接配置
      // 这里不做任何操作
      throw new Error('WebDAV authentication should be configured in settings')
    },

    async logout(): Promise<void> {
      localStorage.removeItem(WEBDAV_CONFIG_KEY)
    },

    async deleteFile(path: string): Promise<void> {
      const response = await request(path, {
        method: 'DELETE',
      })

      if (!response.ok) {
        const errorText = await response.text().catch(() => 'unknown error')
        throw new Error(`WebDAV deleteFile failed: ${response.status} ${response.statusText} - ${errorText}`)
      }
    },

    async uploadEpub(path: string, file: File): Promise<void> {
      const response = await request(path, {
        method: 'PUT',
        body: file,
        headers: { 'Content-Type': 'application/epub+zip' },
      })

      if (!response.ok) {
        const errorText = await response.text().catch(() => 'unknown error')
        throw new Error(`WebDAV uploadEpub failed: ${response.status} ${response.statusText} - ${errorText}`)
      }
    },

    async listEpubs(): Promise<RemoteEpub[]> {
      // 确保 /epubs 目录存在
      try {
        await request('/epubs', { method: 'MKCOL' }).catch(() => {
          // 目录可能已存在，忽略错误
        })
      } catch {
        // 忽略错误
      }

      const entries = await this.listFiles('/epubs')
      const epubEntries = entries
        .filter(e => e['.tag'] === 'file' && e.name.endsWith('.epub'))
        .map(e => ({
          name: e.name,
          bookName: e.name.replace(/\.epub$/i, ''),
          size: e.size || 0,
          modifiedAt: e.server_modified || new Date().toISOString(),
        }))

      return epubEntries
    },

    async moveFile(from: string, to: string): Promise<void> {
      // WebDAV MOVE 操作
      const cfg = loadConfig()
      if (!cfg) throw new Error('WebDAV not configured')
      if (!cfg.serverUrl) throw new Error('WebDAV server URL not configured')

      let baseUrl = cfg.serverUrl
      if (!baseUrl.endsWith('/')) {
        baseUrl = baseUrl + '/'
      }

      const fromUrl = `${baseUrl}${from.startsWith('/') ? from.slice(1) : from}`
      const toUrl = `${baseUrl}${to.startsWith('/') ? to.slice(1) : to}`

      const headers = new Headers()
      if (cfg.token) {
        headers.set('Authorization', `Bearer ${cfg.token}`)
      } else if (cfg.username && cfg.password) {
        const credentials = `${cfg.username}:${cfg.password}`
        const encoded = btoa(unescape(encodeURIComponent(credentials)))
        headers.set('Authorization', `Basic ${encoded}`)
      } else {
        throw new Error('No authentication credentials provided')
      }

      headers.set('Destination', toUrl)

      const response = await fetch(fromUrl, {
        method: 'MOVE',
        headers,
        credentials: 'same-origin',
      })

      if (!response.ok) {
        const errorText = await response.text().catch(() => 'unknown error')
        throw new Error(`WebDAV MOVE failed: ${response.status} ${response.statusText} - ${errorText}`)
      }
    },

    async copyFile(from: string, to: string): Promise<void> {
      // WebDAV COPY 操作
      const cfg = loadConfig()
      if (!cfg) throw new Error('WebDAV not configured')
      if (!cfg.serverUrl) throw new Error('WebDAV server URL not configured')

      let baseUrl = cfg.serverUrl
      if (!baseUrl.endsWith('/')) {
        baseUrl = baseUrl + '/'
      }

      const fromUrl = `${baseUrl}${from.startsWith('/') ? from.slice(1) : from}`
      const toUrl = `${baseUrl}${to.startsWith('/') ? to.slice(1) : to}`

      const headers = new Headers()
      if (cfg.token) {
        headers.set('Authorization', `Bearer ${cfg.token}`)
      } else if (cfg.username && cfg.password) {
        const credentials = `${cfg.username}:${cfg.password}`
        const encoded = btoa(unescape(encodeURIComponent(credentials)))
        headers.set('Authorization', `Basic ${encoded}`)
      } else {
        throw new Error('No authentication credentials provided')
      }

      headers.set('Destination', toUrl)

      const response = await fetch(fromUrl, {
        method: 'COPY',
        headers,
        credentials: 'same-origin',
      })

      if (!response.ok) {
        const errorText = await response.text().catch(() => 'unknown error')
        throw new Error(`WebDAV COPY failed: ${response.status} ${response.statusText} - ${errorText}`)
      }
    },
  }
}

// 配置 WebDAV 提供者
export async function configureWebdav(
  serverUrl: string,
  username?: string,
  password?: string,
  token?: string
): Promise<boolean> {
  // 验证 URL
  try {
    new URL(serverUrl)
  } catch {
    throw new Error('Invalid server URL')
  }

  // 保存配置
  const config: WebdavConfig = { serverUrl }
  if (token) {
    config.token = token
  } else if (username && password) {
    config.username = username
    config.password = password
  } else {
    throw new Error('Either token or username/password must be provided')
  }

  saveConfig(config)

  // 测试连接
  try {
    const provider = createWebdavProvider()
    await provider.listFiles('/')
    return true
  } catch (error) {
    localStorage.removeItem(WEBDAV_CONFIG_KEY)
    throw error
  }
}
