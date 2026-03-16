import React, { useState, useEffect } from 'react'
import { VscCheck, VscCopy, VscDebugDisconnect } from 'react-icons/vsc'

import { useTranslation } from '../hooks'
import { Button } from './Button'
import { chat } from '../ai'

interface AIConfig {
  provider: 'openai' | 'anthropic' | 'azure' | 'custom'
  apiKey: string
  apiEndpoint?: string
  model?: string
  maxTokens?: number
  temperature?: number
}

const defaultConfig: AIConfig = {
  provider: 'openai',
  apiKey: '',
  apiEndpoint: '',
  model: '',
  maxTokens: 2000,
  temperature: 0.7,
}

const providerInfo = {
  openai: {
    name: 'OpenAI',
    defaultModel: 'gpt-4o-mini',
    defaultEndpoint: 'https://api.openai.com/v1/chat/completions',
  },
  anthropic: {
    name: 'Anthropic',
    defaultModel: 'claude-3-sonnet-20240229',
    defaultEndpoint: 'https://api.anthropic.com/v1/messages',
  },
  azure: {
    name: 'Azure OpenAI',
    defaultModel: '',
    defaultEndpoint: 'https://your-resource.openai.azure.com/openai/deployments/your-deployment/chat/completions?api-version=2023-05-15',
  },
  custom: {
    name: '自定义',
    defaultModel: '',
    defaultEndpoint: '',
  },
}

export const AISettings: React.FC = () => {
  const t = useTranslation('settings')
  const [config, setConfig] = useState<AIConfig>(defaultConfig)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    // 从 localStorage 读取配置
    const saved = localStorage.getItem('ai-config')
    if (saved) {
      setConfig(JSON.parse(saved))
    }
  }, [])

  const handleSave = () => {
    localStorage.setItem('ai-config', JSON.stringify(config))
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  const handleClear = () => {
    localStorage.removeItem('ai-config')
    setConfig(defaultConfig)
  }

  const [testStatus, setTestStatus] = useState<'idle' | 'testing' | 'success' | 'error'>('idle')
  const [testError, setTestError] = useState('')

  const handleTest = async () => {
    if (!config.apiKey) {
      alert('请先填写 API Key')
      return
    }

    setTestStatus('testing')
    setTestError('')

    try {
      await chat(
        [{ role: 'user', content: 'Hi' }],
        config
      )
      setTestStatus('success')
      setTimeout(() => setTestStatus('idle'), 3000)
    } catch (error) {
      setTestStatus('error')
      setTestError(error instanceof Error ? error.message : '测试失败')
    }
  }

  const copyEnv = () => {
    const env = `
NEXT_PUBLIC_AI_PROVIDER=${config.provider}
NEXT_PUBLIC_AI_API_KEY=${config.apiKey}
NEXT_PUBLIC_AI_API_ENDPOINT=${config.apiEndpoint}
NEXT_PUBLIC_AI_MODEL=${config.model}
NEXT_PUBLIC_AI_MAX_TOKENS=${config.maxTokens}
NEXT_PUBLIC_AI_TEMPERATURE=${config.temperature}
    `.trim()
    navigator.clipboard.writeText(env)
  }

  return (
    <div className="p-4">
      <h2 className="mb-4 text-lg font-medium text-on-surface">AI 配置</h2>

      {/* 服务提供商 */}
      <div className="mb-4">
        <label className="mb-1 block text-sm text-on-surface-variant">服务提供商</label>
        <select
          className="w-full rounded border border-surface-variant bg-surface p-2 text-on-surface"
          value={config.provider}
          onChange={(e) => {
            const provider = e.target.value as AIConfig['provider']
            setConfig({
              ...config,
              provider,
              apiEndpoint: providerInfo[provider].defaultEndpoint,
            })
          }}
        >
          <option value="openai">OpenAI</option>
          <option value="anthropic">Anthropic (Claude)</option>
          <option value="azure">Azure OpenAI</option>
          <option value="custom">自定义</option>
        </select>
      </div>

      {/* API Key */}
      <div className="mb-4">
        <label className="mb-1 block text-sm text-on-surface-variant">API Key</label>
        <input
          type="password"
          className="w-full rounded border border-surface-variant bg-surface p-2 text-on-surface"
          value={config.apiKey}
          onChange={(e) => setConfig({ ...config, apiKey: e.target.value })}
          placeholder="sk-..."
        />
      </div>

      {/* API Endpoint */}
      <div className="mb-4">
        <label className="mb-1 block text-sm text-on-surface-variant">
          API Endpoint {config.provider !== 'openai' && '(可选)'}
        </label>
        <input
          type="text"
          className="w-full rounded border border-surface-variant bg-surface p-2 text-on-surface"
          value={config.apiEndpoint}
          onChange={(e) => setConfig({ ...config, apiEndpoint: e.target.value })}
          placeholder={providerInfo[config.provider].defaultEndpoint}
        />
      </div>

      {/* 模型 */}
      <div className="mb-4">
        <label className="mb-1 block text-sm text-on-surface-variant">模型名称</label>
        <input
          type="text"
          className="w-full rounded border border-surface-variant bg-surface p-2 text-on-surface"
          value={config.model}
          onChange={(e) => setConfig({ ...config, model: e.target.value })}
          placeholder="例如：gpt-4o-mini, claude-3-sonnet-20240229"
        />
      </div>

      {/* Max Tokens */}
      <div className="mb-4">
        <label className="mb-1 block text-sm text-on-surface-variant">最大 Token 数</label>
        <input
          type="number"
          className="w-full rounded border border-surface-variant bg-surface p-2 text-on-surface"
          value={config.maxTokens}
          onChange={(e) => setConfig({ ...config, maxTokens: Number(e.target.value) })}
          placeholder="例如：2000"
        />
      </div>

      {/* Temperature */}
      <div className="mb-4">
        <label className="mb-1 block text-sm text-on-surface-variant">温度（Temperature）</label>
        <input
          type="number"
          step="0.1"
          min="0"
          max="2"
          className="w-full rounded border border-surface-variant bg-surface p-2 text-on-surface"
          value={config.temperature}
          onChange={(e) => setConfig({ ...config, temperature: Number(e.target.value) })}
          placeholder="例如：0.7（范围 0-2，越高越随机）"
        />
      </div>

      {/* 保存按钮 */}
      <div className="mb-4 flex flex-wrap gap-2">
        <Button
          variant="primary"
          onClick={handleSave}
          className="flex items-center gap-1"
        >
          {saved && <VscCheck size={16} />}
          保存
        </Button>
        <Button
          variant="secondary"
          onClick={handleTest}
          disabled={testStatus === 'testing'}
          className="flex items-center gap-1"
        >
          {testStatus === 'testing' ? (
            '测试中...'
          ) : testStatus === 'success' ? (
            <>
              <VscCheck size={16} />
              连接成功
            </>
          ) : (
            <>
              <VscDebugDisconnect size={16} />
              测试连接
            </>
          )}
        </Button>
        <Button variant="secondary" onClick={handleClear}>
          清除配置
        </Button>
      </div>

      {testStatus === 'error' && testError && (
        <div className="mb-4 rounded bg-red-100 p-3 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-300">
          <div className="font-medium">测试失败</div>
          <div className="mt-1 break-all">{testError}</div>
        </div>
      )}

      {/* 复制环境变量 */}
      <div className="rounded-lg border border-surface-variant bg-surface p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-sm text-on-surface-variant">或者复制为环境变量</span>
          <button
            className="flex items-center gap-1 text-sm text-primary"
            onClick={copyEnv}
          >
            <VscCopy size={14} />
            复制
          </button>
        </div>
        <pre className="overflow-x-auto bg-surface-variant p-2 text-xs text-on-surface-variant">
          {`NEXT_PUBLIC_AI_PROVIDER=${config.provider}
NEXT_PUBLIC_AI_API_KEY=***
NEXT_PUBLIC_AI_MODEL=${config.model}`}
        </pre>
      </div>
    </div>
  )
}
