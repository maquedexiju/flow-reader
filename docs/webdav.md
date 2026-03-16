# WebDAV 同步支持设计方案

## 概述

本设计文档详细说明如何在 Flow 阅读器中添加 WebDAV 同步支持。当前系统已支持 Dropbox 同步，我们将在此基础上扩展 WebDAV 协议的支持。

## 1. 需求分析

### 1.1 功能需求
- ✅ 支持用户配置 WebDAV 服务器地址
- ✅ 支持 Basic Authentication 认证方式
- ✅ 支持 OAuth 2.0 认证方式（可选）
- ✅ 支持文件上传、下载、列表操作
- ✅ 支持与 Dropbox 并行的多同步提供者选择
- ✅ 支持断点续传（可选）
- ✅ 支持冲突检测和解决

### 1.2 非功能需求
- 保持与现有 Dropbox 同步代码结构一致
- 确保向后兼容性
- 代码可维护性和可扩展性
- 安全性：敏感信息加密存储
- 性能：避免阻塞主线程

## 2. 架构设计

### 2.1 设计原则

1. **抽象同步接口**：创建统一的同步接口，支持多种云存储提供者
2. **代码复用**：最小化重复代码，共享数据序列化/反序列化逻辑
3. **可扩展性**：便于未来添加其他同步提供者（如 OneDrive, Google Drive）
4. **渐进增强**：不影响现有 Dropbox 用户

### 2.2 模块划分

```
src/
├── sync.ts                    # 同步核心逻辑（修改）
├── sync-providers/            # 新建：同步提供者目录
│   ├── index.ts               # 提供者注册和选择
│   ├── dropbox.ts             # Dropbox 提供者实现（重构）
│   └── webdav.ts              # WebDAV 提供者实现（新建）
├── hooks/remote/
│   ├── useRemote.ts           # 远程文件获取（修改）
│   └── useSync.ts             # 保持不变
├── components/pages/
│   └── settings.tsx           # 设置界面（修改）
└── pages/api/
    ├── callback/              # OAuth 回调（复用）
    ├── refresh.ts             # Token 刷新（扩展）
    └── utils.ts               # 工具函数（扩展）
```

## 3. 实现方案

### 3.1 创建同步提供者抽象

**文件：`src/sync-providers/index.ts`**

```typescript
export type SyncProviderType = 'dropbox' | 'webdav'

export interface SyncProvider {
  type: SyncProviderType

  // 文件列表获取
  listFiles(path: string): Promise<any[]>

  // 文件下载
  downloadFile(path: string): Promise<Blob>

  // 文件上传
  uploadFile(path: string, content: string | Blob, options?: UploadOptions): Promise<void>

  // 认证检查
  isAuthenticated(): boolean

  // 初始化认证
  initAuth(): Promise<void>

  // 注销
  logout(): Promise<void>
}

export interface UploadOptions {
  overwrite?: boolean
}

// 提供者注册表
export const providers: Record<SyncProviderType, () => Promise<SyncProvider>> = {
  dropbox: () => import('./dropbox').then(m => m.createDropboxProvider()),
  webdav: () => import('./webdav').then(m => m.createWebdavProvider()),
}
```

### 3.2 WebDAV 提供者实现

**文件：`src/sync-providers/webdav.ts`**

```typescript
import { parseCookies, destroyCookie, setCookie } from 'nookies'

export interface WebdavConfig {
  serverUrl: string
  username?: string
  password?: string
  token?: string
}

const WEBDAV_CONFIG_KEY = 'webdav-config'

export function createWebdavProvider(): SyncProvider {
  let config: WebdavConfig | null = null

  function loadConfig(): WebdavConfig | null {
    if (typeof window === 'undefined') return null
    const stored = localStorage.getItem(WEBDAV_CONFIG_KEY)
    return stored ? JSON.parse(stored) : null
  }

  function saveConfig(cfg: WebdavConfig): void {
    localStorage.setItem(WEBDAV_CONFIG_KEY, JSON.stringify(cfg))
  }

  async function request(endpoint: string, options: RequestInit = {}): Promise<Response> {
    const cfg = loadConfig()
    if (!cfg) throw new Error('WebDAV not configured')

    const url = new URL(endpoint, cfg.serverUrl).href

    const headers = new Headers(options.headers)
    if (cfg.token) {
      headers.set('Authorization', `Bearer ${cfg.token}`)
    } else if (cfg.username && cfg.password) {
      const auth = btoa(`${cfg.username}:${cfg.password}`)
      headers.set('Authorization', `Basic ${auth}`)
    }

    return fetch(url, {
      ...options,
      headers,
    })
  }

  return {
    type: 'webdav',

    isAuthenticated(): boolean {
      const cfg = loadConfig()
      return !!cfg && !!cfg.serverUrl && (!!cfg.token || (!!cfg.username && !!cfg.password))
    },

    async listFiles(path: string): Promise<any[]> {
      const response = await request(path, {
        method: 'PROPFIND',
        headers: {
          'Depth': '1',
        },
      })

      if (!response.ok) {
        throw new Error(`WebDAV PROPFIND failed: ${response.status}`)
      }

      // Parse WebDAV XML response
      const xml = await response.text()
      // TODO: Parse XML and extract file list
      return []
    },

    async downloadFile(path: string): Promise<Blob> {
      const response = await request(path, { method: 'GET' })

      if (!response.ok) {
        throw new Error(`WebDAV GET failed: ${response.status}`)
      }

      return await response.blob()
    },

    async uploadFile(path: string, content: string | Blob, options: UploadOptions = {}): Promise<void> {
      const method = options.overwrite ? 'PUT' : 'PUT' // WebDAV uses PUT for both
      const response = await request(path, {
        method,
        body: content,
      })

      if (!response.ok) {
        throw new Error(`WebDAV PUT failed: ${response.status}`)
      }
    },

    async initAuth(): Promise<void> {
      // WebDAV typically uses Basic Auth or token
      // Show a dialog to collect server URL, username/password or token
      // For now, we'll handle this in the settings UI
    },

    async logout(): Promise<void> {
      localStorage.removeItem(WEBDAV_CONFIG_KEY)
    },
  }
}
```

### 3.3 重构 Dropbox 提供者

**文件：`src/sync-providers/dropbox.ts`**

```typescript
import { Dropbox } from 'dropbox'
import { parseCookies, destroyCookie } from 'nookies'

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
      destroyCookie(null, DROPBOX_REFRESH_TOKEN_KEY)
    },
  }
}
```

### 3.4 修改核心同步逻辑

**文件：`src/sync.ts`**

```typescript
import { BookRecord } from './db'
import { providers, SyncProvider } from './sync-providers'

let currentProvider: SyncProvider | null = null
let providerType: 'dropbox' | 'webdav' = 'dropbox'

export const DATA_FILENAME = 'data.json'
const VERSION = 1

// 序列化/反序列化共享逻辑
function serializeData(books?: BookRecord[]) {
  return JSON.stringify({
    version: VERSION,
    dbVersion: db?.verno, // 需要从 db.ts 导入
    books,
  })
}

function deserializeData(text: string) {
  const { version, dbVersion, books } = JSON.parse(text)

  if (version < VERSION) {
    // migrate data.json
  }
  if (db && dbVersion < db.verno) {
    // migrate BookRecord
  }

  return books
}

// 初始化提供者
export async function initSyncProvider(type: 'dropbox' | 'webdav'): Promise<void> {
  providerType = type
  currentProvider = await providers[type]()
}

// 获取当前提供者
export function getSyncProvider(): SyncProvider {
  if (!currentProvider) {
    throw new Error('Sync provider not initialized')
  }
  return currentProvider
}

// 上传数据
export async function uploadData(books: BookRecord[]): Promise<void> {
  const provider = getSyncProvider()
  await provider.uploadFile(
    `/${DATA_FILENAME}`,
    serializeData(books),
    { overwrite: true }
  )
}

// 获取远程文件列表
export async function listFiles(path: string): Promise<any[]> {
  const provider = getSyncProvider()
  return await provider.listFiles(path)
}

// 下载书籍数据
export async function downloadBooks(path: string): Promise<BookRecord[]> {
  const provider = getSyncProvider()
  const blob = await provider.downloadFile(path)

  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const text = reader.result as string
        resolve(deserializeData(text))
      } catch (e) {
        reject(e)
      }
    }
    reader.onerror = reject
    reader.readAsText(blob)
  })
}

// 兼容旧的 fetcher API
export const dropboxFilesFetcher = (path: string) => listFiles(path)
export const dropboxBooksFetcher = (path: string) => {
  return downloadBooks(path).then(books => books)
}
```

### 3.5 修改设置界面

**文件：`src/components/pages/settings.tsx`（部分修改）**

```typescript
// 在 Synchronization 组件中添加提供者选择

const Synchronization: React.FC = () => {
  const [selectedProvider, setSelectedProvider] = useState<'dropbox' | 'webdav'>('dropbox')
  const cookies = parseCookies()
  const dropboxToken = cookies[mapToToken['dropbox']]

  // WebDAV 配置
  const webdavConfig = typeof window !== 'undefined'
    ? JSON.parse(localStorage.getItem('webdav-config') || 'null')
    : null

  const isAuthorized = selectedProvider === 'dropbox'
    ? !!dropboxToken
    : !!webdavConfig?.serverUrl

  const handleAuthorize = async () => {
    const provider = await providers[selectedProvider]()
    await provider.initAuth()
  }

  const handleUnauthorize = async () => {
    const provider = await providers[selectedProvider]()
    await provider.logout()
    // 重载页面或触发重新渲染
    window.location.reload()
  }

  return (
    <Item title={t('title')}>
      <Select
        value={selectedProvider}
        onChange={(e) => setSelectedProvider(e.target.value as 'dropbox' | 'webdav')}
      >
        <option value="dropbox">Dropbox</option>
        <option value="webdav">WebDAV</option>
      </Select>

      {selectedProvider === 'webdav' && (
        <div className="mt-4 space-y-4">
          <div>
            <label className="block text-sm font-medium mb-2">
              WebDAV 服务器地址
            </label>
            <input
              type="url"
              defaultValue={webdavConfig?.serverUrl || ''}
              className="w-full px-3 py-2 border rounded-md"
              placeholder="https://example.com/remote.php/dav/files/username/"
            />
          </div>

          <div>
            <label className="block text-sm font-medium mb-2">
              用户名
            </label>
            <input
              type="text"
              defaultValue={webdavConfig?.username || ''}
              className="w-full px-3 py-2 border rounded-md"
            />
          </div>

          <div>
            <label className="block text-sm font-medium mb-2">
              密码/Token
            </label>
            <input
              type="password"
              defaultValue={webdavConfig?.password || webdavConfig?.token || ''}
              className="w-full px-3 py-2 border rounded-md"
            />
          </div>

          <Button onClick={() => {
            // 保存配置
            const serverUrl = (document.querySelector('input[placeholder*="example.com"]') as HTMLInputElement)?.value
            const username = (document.querySelector('input[type="text"]') as HTMLInputElement)?.value
            const password = (document.querySelector('input[type="password"]') as HTMLInputElement)?.value

            localStorage.setItem('webdav-config', JSON.stringify({
              serverUrl,
              username,
              password,
            }))

            // 测试连接
            // ...
          }}>
            保存并测试连接
          </Button>
        </div>
      )}

      <div className="mt-2">
        {isAuthorized ? (
          <Button
            variant="secondary"
            onClick={handleUnauthorize}
          >
            {t('unauthorize')}
          </Button>
        ) : (
          <Button onClick={handleAuthorize}>
            {t('authorize')}
          </Button>
        )}
      </div>
    </Item>
  )
}
```

### 3.6 修改 API 路由（如果需要）

**文件：`src/pages/api/refresh.ts`（扩展）**

```typescript
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  // 检测是哪种提供者
  const provider = req.query.provider || 'dropbox'

  if (provider === 'dropbox') {
    // 原有 Dropbox 逻辑
    const token = req.cookies[mapToToken['dropbox']]
    if (typeof token !== 'string') {
      return res.status(401).end()
    }

    dbx.auth.setRefreshToken(token)
    await dbx.auth.refreshAccessToken()

    res.json({
      accessToken: dbx.auth.getAccessToken(),
      accessTokenExpiresAt: dbx.auth.getAccessTokenExpiresAt(),
    })
  } else if (provider === 'webdav') {
    // WebDAV 可能不需要刷新，直接返回 200
    res.status(200).end()
  }
}
```

## 4. 环境变量配置

**文件：`apps/reader/.env.local.example`（新增）**

```bash
# Dropbox 配置
NEXT_PUBLIC_DROPBOX_CLIENT_ID=
DROPBOX_CLIENT_SECRET=

# WebDAV 配置（示例）
# WEBDAV_SERVER_URL=https://example.com/remote.php/dav/files/username/
# WEBDAV_USERNAME=your-username
# WEBDAV_PASSWORD=your-password

NEXT_PUBLIC_WEBSITE_URL=http://localhost:7117
```

## 5. 测试计划

### 5.1 单元测试
- [ ] 测试 WebDAV 提供者的序列化/反序列化
- [ ] 测试 WebDAV API 请求封装
- [ ] 测试文件上传/下载逻辑

### 5.2 集成测试
- [ ] 使用真实的 WebDAV 服务器测试（如 Nextcloud, ownCloud）
- [ ] 测试认证流程
- [ ] 测试文件同步
- [ ] 测试冲突处理

### 5.3 手动测试
- [ ] 测试设置界面的 UI/UX
- [ ] 测试提供者切换
- [ ] 测试授权和取消授权流程
- [ ] 测试离线场景

## 6. 依赖安装

需要安装 WebDAV 客户端库：

```bash
cd apps/reader
pnpm add webdav
```

或者使用原生 Fetch API（推荐，避免额外依赖）。

## 7. 迁移路径

### 7.1 第一阶段：核心功能（1-2天）
1. 创建同步提供者抽象层
2. 实现 WebDAV 提供者基础功能
3. 修改核心同步逻辑以支持多提供者

### 7.2 第二阶段：UI 集成（1天）
1. 更新设置界面以支持提供者选择
2. 添加 WebDAV 配置表单
3. 测试提供者切换

### 7.3 第三阶段：测试和优化（1-2天）
1. 编写测试用例
2. 手动测试各种场景
3. 修复发现的问题
4. 性能优化

### 7.4 第四阶段：文档和发布
1. 更新用户文档
2. 准备发布说明
3. 部署到生产环境

## 8. 风险评估和缓解

| 风险 | 影响 | 缓解措施 |
|------|------|----------|
| WebDAV 服务器兼容性问题 | 高 | 提供详细的服务器配置文档，支持多种认证方式 |
| 数据丢失 | 高 | 实现冲突检测，提供手动解决选项，定期备份 |
| 性能问题 | 中 | 使用流式上传/下载，实现断点续传 |
| 安全问题 | 高 | 加密存储敏感信息，使用 HTTPS 强制要求 |
| 用户混淆 | 低 | 清晰的 UI 提示，提供默认值和示例 |

## 9. 高级功能（可选）

### 9.1 断点续传
使用 WebDAV 的 Range 请求和 Content-Range 响应头实现。

### 9.2 版本控制
利用 WebDAV 的版本控制扩展（如果服务器支持）。

### 9.3 差异同步
只同步变更的部分，而不是整个文件。

### 9.4 加密同步
在上传前对数据进行加密，下载后解密。

## 10. 参考资源

- [WebDAV RFC 4918](https://tools.ietf.org/html/rfc4918)
- [Nextcloud WebDAV API](https://docs.nextcloud.com/server/latest/developer_manual/client_apis/WebDAV/index.html)
- [ownCloud WebDAV](https://doc.owncloud.com/server/developer_manual/core/apis/webdav.html)
- [Existing WebDAV clients for reference](https://www.npmjs.com/package/webdav)

## 11. 结论

本设计提供了一个清晰、可扩展的方案来添加 WebDAV 同步支持。通过抽象同步接口，我们不仅实现了 WebDAV 支持，还为未来添加更多同步提供者奠定了基础。实现过程中应保持代码质量，充分测试，并确保用户体验流畅。
