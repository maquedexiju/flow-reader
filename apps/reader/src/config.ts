// AI 配置文件
export interface AIConfig {
  // AI 服务提供商：'openai' | 'anthropic' | 'azure' | 'custom'
  provider: 'openai' | 'anthropic' | 'azure' | 'custom'

  // API Key
  apiKey: string

  // API Endpoint (可选，使用自定义 endpoint 时填写)
  apiEndpoint?: string

  // 模型名称
  model?: string

  // 最大 token 数
  maxTokens?: number

  // 温度 (0-2)
  temperature?: number
}

// 从环境变量读取配置
export const aiConfig: AIConfig = {
  provider: (process.env.NEXT_PUBLIC_AI_PROVIDER as AIConfig['provider']) || 'openai',
  apiKey: process.env.NEXT_PUBLIC_AI_API_KEY || '',
  apiEndpoint: process.env.NEXT_PUBLIC_AI_API_ENDPOINT,
  model: process.env.NEXT_PUBLIC_AI_MODEL,
  maxTokens: Number(process.env.NEXT_PUBLIC_AI_MAX_TOKENS) || 2000,
  temperature: Number(process.env.NEXT_PUBLIC_AI_TEMPERATURE) || 0.7,
}

// 默认配置（当环境变量未设置时使用）
export const defaultAIConfig: AIConfig = {
  provider: 'custom',
  apiEndpoint: 'https://www.xxtathome.xyz:8234/Sd8hm@2Xu/v1/chat/completions',
  apiKey: 'ollama',
  model: 'gpt-oss:20b',
  maxTokens: 2000,
  temperature: 0.7,
}
