import { useEventListener } from '@literal-ui/hooks'
import Dexie from 'dexie'
import { useRouter } from 'next/router'
import { parseCookies, destroyCookie } from 'nookies'
import React, { useState, useEffect } from 'react'

import {
  ColorScheme,
  useColorScheme,
  useForceRender,
  useTranslation,
} from '@flow/reader/hooks'
import { useSettings } from '@flow/reader/state'
import { dbx, mapToToken, OAUTH_SUCCESS_MESSAGE, pack } from '@flow/reader/sync'

import { Button } from '../Button'
import { Checkbox, Select } from '../Form'
import { Page } from '../Page'
import { AISettings } from '../AISettings'

export const Settings: React.FC = () => {
  const { scheme, setScheme } = useColorScheme()
  const { asPath, push, locale } = useRouter()
  const [settings, setSettings] = useSettings()
  const t = useTranslation('settings')

  return (
    <Page headline={t('title')}>
      <div className="space-y-6">
        <Item title={t('language')}>
          <Select
            value={locale}
            onChange={(e) => {
              push(asPath, undefined, { locale: e.target.value })
            }}
          >
            <option value="en-US">English</option>
            <option value="zh-CN">简体中文</option>
            <option value="ja-JP">日本語</option>
          </Select>
        </Item>
        <Item title={t('color_scheme')}>
          <Select
            value={scheme}
            onChange={(e) => {
              setScheme(e.target.value as ColorScheme)
            }}
          >
            <option value="system">{t('color_scheme.system')}</option>
            <option value="light">{t('color_scheme.light')}</option>
            <option value="dark">{t('color_scheme.dark')}</option>
          </Select>
        </Item>
        <Item title={t('text_selection_menu')}>
          <Checkbox
            name={t('text_selection_menu.enable')}
            checked={settings.enableTextSelectionMenu}
            onChange={(e) => {
              setSettings({
                ...settings,
                enableTextSelectionMenu: e.target.checked,
              })
            }}
          />
        </Item>
        <Synchronization />
        <Item title={t('cache')}>
          <Button
            variant="secondary"
            onClick={() => {
              window.localStorage.clear()
              Dexie.getDatabaseNames().then((names) => {
                names.forEach((n) => Dexie.delete(n))
              })
            }}
          >
            {t('cache.clear')}
          </Button>
        </Item>
        <Item title="AI 配置">
          <Button
            variant="secondary"
            onClick={() => {
              // 打开 AI 配置弹窗或页面
              const modal = document.createElement('div')
              modal.className = 'fixed inset-0 z-50 flex items-center justify-center bg-black/50'
              modal.innerHTML = `
                <div class="bg-surface rounded-lg max-h-[80vh] w-full max-w-md overflow-auto">
                  <div id="ai-settings-container"></div>
                </div>
              `
              modal.onclick = (e) => {
                if (e.target === modal) modal.remove()
              }
              document.body.appendChild(modal)

              // React render AISettings
              import('../AISettings').then(({ AISettings }) => {
                const container = modal.querySelector('#ai-settings-container')
                if (container) {
                  // Simple render using React DOM
                  import('react-dom/client').then(({ createRoot }) => {
                    const root = createRoot(container)
                    root.render(<AISettings />)
                  })
                }
              })
            }}
          >
            配置 AI
          </Button>
        </Item>
        <Item title="导出设置">
          <Button variant="secondary" onClick={pack}>
            导出数据
          </Button>
        </Item>
        <ExportSettings />
      </div>
    </Page>
  )
}

const Synchronization: React.FC = () => {
  const cookies = parseCookies()
  const refreshToken = cookies[mapToToken['dropbox']]
  const render = useForceRender()
  const t = useTranslation('settings.synchronization')

  // WebDAV 配置状态
  const [selectedProvider, setSelectedProvider] = useState<'dropbox' | 'webdav'>('dropbox')
  const [webdavConfig, setWebdavConfig] = useState<{
    serverUrl: string
    username?: string
    password?: string
    token?: string
  } | null>(null)

  // 加载 WebDAV 配置和用户选择的提供者
  useEffect(() => {
    if (typeof window !== 'undefined') {
      // 加载用户选择的提供者类型
      const storedProvider = localStorage.getItem('sync-provider-type') as 'dropbox' | 'webdav' | null
      if (storedProvider === 'dropbox' || storedProvider === 'webdav') {
        setSelectedProvider(storedProvider)
      }

      // 加载 WebDAV 配置
      const stored = localStorage.getItem('webdav-config')
      if (stored) {
        try {
          setWebdavConfig(JSON.parse(stored))
        } catch (e) {
          console.error('Failed to parse WebDAV config:', e)
        }
      }
    }
  }, [])

  useEventListener('message', (e) => {
    if (e.data === OAUTH_SUCCESS_MESSAGE) {
      // init app (generate access token, fetch remote data, etc.)
      window.location.reload()
    }
  })

  const isWebdavAuthorized = !!webdavConfig?.serverUrl && (
    !!webdavConfig.token || (!!webdavConfig.username && !!webdavConfig.password)
  )

  const isAuthorized = selectedProvider === 'dropbox'
    ? !!refreshToken
    : isWebdavAuthorized

  const handleAuthorize = async () => {
    if (selectedProvider === 'dropbox') {
      const redirectUri = window.location.origin + '/api/callback/dropbox'
      // 记录用户选择的提供者类型
      localStorage.setItem('sync-provider-type', 'dropbox')
      const url = await dbx.auth.getAuthenticationUrl(
        redirectUri,
        JSON.stringify({ redirectUri }),
        'code',
        'offline',
      )
      window.open(url as string, '_blank')
    }
    // WebDAV 认证在配置表单中处理
  }

  const handleUnauthorize = async () => {
    if (selectedProvider === 'dropbox') {
      destroyCookie(null, mapToToken['dropbox'])
      render()
    } else {
      localStorage.removeItem('webdav-config')
      setWebdavConfig(null)
      render()
    }
  }

  const handleSaveWebdavConfig = () => {
    const serverUrlInput = document.getElementById('webdav-server-url') as HTMLInputElement
    const usernameInput = document.getElementById('webdav-username') as HTMLInputElement
    const passwordInput = document.getElementById('webdav-password') as HTMLInputElement
    const tokenInput = document.getElementById('webdav-token') as HTMLInputElement

    const serverUrl = serverUrlInput?.value.trim()
    const username = usernameInput?.value.trim()
    const password = passwordInput?.value
    const token = tokenInput?.value.trim()

    if (!serverUrl) {
      alert('请输入 WebDAV 服务器地址')
      return
    }

    try {
      new URL(serverUrl)
    } catch {
      alert('请输入有效的 URL')
      return
    }

    if (!token && !(username && password)) {
      alert('请输入 Token 或用户名密码')
      return
    }

    const config: typeof webdavConfig = { serverUrl }
    if (token) {
      config.token = token
    } else if (username && password) {
      config.username = username
      config.password = password
    }

    // 测试连接
    import('../../sync-providers/webdav').then(({ createWebdavProvider, configureWebdav }) => {
      configureWebdav(serverUrl, username, password, token)
        .then(() => {
          setWebdavConfig(config)
          // 记录用户选择的提供者类型
          localStorage.setItem('sync-provider-type', 'webdav')
          alert('WebDAV 连接成功!')
        })
        .catch((err) => {
          alert(`连接失败：${err.message}`)
        })
    })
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
              id="webdav-server-url"
              type="url"
              defaultValue={webdavConfig?.serverUrl || ''}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white"
              placeholder="https://example.com/remote.php/dav/files/username/"
            />
          </div>

          <div>
            <label className="block text-sm font-medium mb-2">
              使用 Token 认证（可选）
            </label>
            <input
              id="webdav-token"
              type="password"
              defaultValue={webdavConfig?.token || ''}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white"
              placeholder="Bearer Token"
            />
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
              如果服务器支持 Bearer Token 认证，请填写此项
            </p>
          </div>

          <div className="pt-2 border-t border-gray-200 dark:border-gray-700">
            <p className="text-sm font-medium mb-3">或使用用户名/密码认证</p>
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-medium mb-2">
                  用户名
                </label>
                <input
                  id="webdav-username"
                  type="text"
                  defaultValue={webdavConfig?.username || ''}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-2">
                  密码
                </label>
                <input
                  id="webdav-password"
                  type="password"
                  defaultValue={webdavConfig?.password || ''}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white"
                />
              </div>
            </div>
          </div>

          <Button onClick={handleSaveWebdavConfig}>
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

const ExportSettings: React.FC = () => {
  const [settings, setSettings] = useSettings()
  const t = useTranslation('settings')

  return (
    <Item title="导出设置">
      <div className="space-y-4">
        <div>
          <label className="block text-sm font-medium mb-2">
            导出最高级别标题
          </label>
          <select
            value={settings.export?.maxHeadingLevel ?? 6}
            onChange={(e) => {
              const newLevel = parseInt(e.target.value)
              console.log('设置变更: maxHeadingLevel =', newLevel)
              setSettings({
                ...settings,
                export: {
                  ...settings.export,
                  maxHeadingLevel: newLevel,
                },
              })
            }}
            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white"
          >
            <option value={1}>1级标题 (#)</option>
            <option value={2}>2级标题 (##)</option>
            <option value={3}>3级标题 (###)</option>
            <option value={4}>4级标题 (####)</option>
            <option value={5}>5级标题 (#####)</option>
            <option value={6}>6级标题 (######)</option>
          </select>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            设置导出Markdown时允许的最高标题级别，超过此级别的目录将使用此级别
          </p>
        </div>
      </div>
    </Item>
  )
}

interface PartProps {
  title: string
}
const Item: React.FC<PartProps> = ({ title, children }) => {
  return (
    <div>
      <h3 className="typescale-title-small text-on-surface-variant">{title}</h3>
      <div className="mt-2">{children}</div>
    </div>
  )
}

Settings.displayName = 'settings'
