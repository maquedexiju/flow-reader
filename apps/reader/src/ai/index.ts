import { AIConfig, aiConfig, defaultAIConfig } from '../config'

export interface Message {
  role: 'user' | 'assistant' | 'system'
  content: string
}

export interface AIProvider {
  name: string
  chat: (messages: Message[], config: AIConfig) => Promise<string>
}

// OpenAI Provider
const openAIProvider: AIProvider = {
  name: 'openai',
  chat: async (messages, config) => {
    const endpoint = config.apiEndpoint || 'https://api.openai.com/v1/chat/completions'

    // 构建请求体，过滤掉 undefined 值
    const body: Record<string, unknown> = {
      model: config.model || 'gpt-4o-mini',
      messages,
    }
    if (config.maxTokens !== undefined) body.max_tokens = config.maxTokens
    if (config.temperature !== undefined) body.temperature = config.temperature

    console.log('[AI OpenAI] Request to:', endpoint)
    console.log('[AI OpenAI] Model:', body.model)
    console.log('[AI OpenAI] API Key prefix:', config.apiKey.substring(0, 10) + '...')

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify(body),
    })

    console.log('[AI OpenAI] Response status:', response.status, response.statusText)

    if (!response.ok) {
      let errorMessage = `HTTP ${response.status}`
      try {
        const errorText = await response.text()
        console.error('[AI OpenAI] Error response:', errorText)
        try {
          const errorData = JSON.parse(errorText)
          errorMessage = errorData.error?.message || errorData.error?.code || errorText
        } catch {
          errorMessage = errorText
        }
      } catch {
        errorMessage = 'Unknown error'
      }
      throw new Error(`OpenAI API Error: ${errorMessage}`)
    }

    const data = await response.json()
    return data.choices[0]?.message?.content || ''
  },
}

// Anthropic Provider
const anthropicProvider: AIProvider = {
  name: 'anthropic',
  chat: async (messages, config) => {
    const endpoint = config.apiEndpoint || 'https://api.anthropic.com/v1/messages'

    // 转换消息格式为 Anthropic 格式
    const systemMessage = messages.find(m => m.role === 'system')
    const conversationMessages = messages.filter(m => m.role !== 'system')

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': config.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: config.model || 'claude-3-sonnet-20240229',
        max_tokens: config.maxTokens || 2000,
        system: systemMessage?.content,
        messages: conversationMessages.map(m => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: m.content,
        })),
      }),
    })

    if (!response.ok) {
      const error = await response.text()
      throw new Error(`Anthropic API Error: ${error}`)
    }

    const data = await response.json()
    return data.content[0]?.text || ''
  },
}

// Azure OpenAI Provider
const azureProvider: AIProvider = {
  name: 'azure',
  chat: async (messages, config) => {
    if (!config.apiEndpoint) {
      throw new Error('Azure requires apiEndpoint')
    }

    const response = await fetch(config.apiEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'api-key': config.apiKey,
      },
      body: JSON.stringify({
        messages,
        max_tokens: config.maxTokens,
        temperature: config.temperature,
      }),
    })

    if (!response.ok) {
      let errorMessage = `HTTP ${response.status}`
      try {
        const errorText = await response.text()
        try {
          const errorData = JSON.parse(errorText)
          errorMessage = errorData.error?.message || errorData.error?.code || errorText
        } catch {
          errorMessage = errorText
        }
      } catch {
        errorMessage = 'Unknown error'
      }
      throw new Error(`Azure API Error: ${errorMessage}`)
    }

    const data = await response.json()
    return data.choices[0]?.message?.content || ''
  },
}

// Custom Provider (兼容 Ollama 和任意 OpenAI 格式 API)
const customProvider: AIProvider = {
  name: 'custom',
  chat: async (messages, config) => {
    const endpoint = config.apiEndpoint

    if (!endpoint) {
      throw new Error('Custom provider requires apiEndpoint')
    }

    console.log('[AI Custom] Request to:', endpoint)
    console.log('[AI Custom] Model:', config.model)
    console.log('[AI Custom] API Key exists:', !!config.apiKey)

    // 构建 headers，只在有 apiKey 时添加 Authorization
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    }
    if (config.apiKey && config.apiKey.trim() !== '') {
      headers['Authorization'] = `Bearer ${config.apiKey}`
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: config.model || '',
        messages,
        max_tokens: config.maxTokens,
        temperature: config.temperature,
        stream: false,
      }),
    })

    console.log('[AI Custom] Response status:', response.status, response.statusText)

    if (!response.ok) {
      let errorMessage = `HTTP ${response.status}`
      try {
        const errorText = await response.text()
        console.error('[AI Custom] Error response:', errorText)
        try {
          const errorData = JSON.parse(errorText)
          errorMessage = errorData.error?.message || errorData.error?.code || errorText
        } catch {
          errorMessage = errorText
        }
      } catch {
        errorMessage = 'Unknown error'
      }
      throw new Error(`Custom API Error (${response.status}): ${errorMessage}`)
    }

    const data = await response.json()
    console.log('[AI Custom] Response data:', data)
    return data.choices[0]?.message?.content || ''
  },
}

// Provider Registry
const providers: Record<string, AIProvider> = {
  openai: openAIProvider,
  anthropic: anthropicProvider,
  azure: azureProvider,
  custom: customProvider,
}

// 从 localStorage 获取配置
function getConfigFromLocalStorage(): AIConfig | null {
  if (typeof window === 'undefined') return null
  const saved = localStorage.getItem('ai-config')
  if (!saved) return null
  try {
    const config = JSON.parse(saved)
    // 确保返回的配置有必要的字段
    if (!config.apiKey || config.apiKey.trim() === '') {
      console.log('[AI] localStorage config found but no apiKey')
      return null
    }
    console.log('[AI] Using config from localStorage, provider:', config.provider)
    return config
  } catch {
    return null
  }
}

// Main Chat Function
export async function chat(
  messages: Message[],
  config?: AIConfig
): Promise<string> {
  // 优先使用传入的配置，其次从 localStorage 读取，最后使用环境变量
  const localConfig = getConfigFromLocalStorage()
  const finalConfig = config || localConfig || aiConfig

  console.log('[AI] Chat called, provider:', finalConfig.provider)
  console.log('[AI] API Key exists:', !!finalConfig.apiKey)
  console.log('[AI] API Key prefix:', finalConfig.apiKey ? finalConfig.apiKey.substring(0, 10) + '...' : 'none')
  console.log('[AI] Using endpoint:', finalConfig.apiEndpoint || 'default')

  // 如果没有配置 API Key，返回错误提示
  if (!finalConfig.apiKey || finalConfig.apiKey.trim() === '') {
    throw new Error('请先配置 AI API Key。点击侧边栏设置图标进行配置。')
  }

  const provider = providers[finalConfig.provider] || openAIProvider
  return provider.chat(messages, finalConfig)
}

// Get Available Providers
export function getAvailableProviders(): string[] {
  return Object.keys(providers)
}
