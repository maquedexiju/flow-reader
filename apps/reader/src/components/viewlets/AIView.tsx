import React, { useState, useRef, useEffect } from 'react'
import { VscCopy, VscRefresh, VscAdd, VscComment, VscQuote } from 'react-icons/vsc'
import { MdSend } from 'react-icons/md'

import { useTranslation, useMobile, useAction } from '@flow/reader/hooks'
import { reader, useReaderSnapshot, BookTab } from '@flow/reader/models'


import { chat, Message as AIMessage } from '@flow/reader/ai'
import { prompts, fillPrompt } from '@flow/reader/ai/prompts'

import { PaneViewProps, PaneView, Pane } from '../base'
import { Row } from '../Row'
import { IconButton } from '../Button'

// AI 对话消息类型
interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  timestamp: number
  source?: {
    cfi?: string
    href?: string
    title?: string
  }
}

// 对话会话
interface Conversation {
  id: string
  title: string
  messages: Message[]
  createdAt: number
  updatedAt: number
  bookId?: string
}

// 快捷指令
type QuickAction = 'summarize' | 'quotes' | 'read-section'

export const AIView: React.FC<PaneViewProps> = (props) => {
  const t = useTranslation('ai')
  const mobile = useMobile()
  const [action] = useAction()
  const r = useReaderSnapshot()
  const focusedBookTab = r.focusedBookTab

  // 对话历史
  const [conversations, setConversations] = useState<Conversation[]>(() => {
    const saved = localStorage.getItem('ai-conversations')
    return saved ? JSON.parse(saved) : []
  })

  // 当前对话 ID
  const [currentConversationId, setCurrentConversationId] = useState<string | undefined>(() => {
    const saved = localStorage.getItem('ai-current-conversation')
    return saved || undefined
  })

  // 输入内容
  const [input, setInput] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [isSelectedContent, setIsSelectedContent] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  // 获取当前对话
  const currentConversation = conversations.find(c => c.id === currentConversationId)
  const messages = currentConversation?.messages || []

  // 保存对话到 localStorage
  useEffect(() => {
    localStorage.setItem('ai-conversations', JSON.stringify(conversations))
  }, [conversations])

  // 保存当前对话 ID
  useEffect(() => {
    if (currentConversationId) {
      localStorage.setItem('ai-current-conversation', currentConversationId)
    }
  }, [currentConversationId])

  // 滚动到底部
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  // 处理从文本选择菜单传递过来的AI分析请求
  useEffect(() => {
    const checkPendingAction = () => {
      const pending = localStorage.getItem('ai-pending-action')
      if (!pending) return

      try {
        const actionData = JSON.parse(pending)
        if (actionData.type === 'analyze-selected' && actionData.text) {
          // 清除待处理动作，避免重复执行
          localStorage.removeItem('ai-pending-action')
          // 创建新对话
          const newConversation: Conversation = {
            id: Date.now().toString(),
            title: actionData.text.slice(0, 20) || '选中内容分析',
            messages: [],
            createdAt: Date.now(),
            updatedAt: Date.now(),
            bookId: focusedBookTab?.book.id,
          }
          setConversations(prev => [newConversation, ...prev])
          setCurrentConversationId(newConversation.id)
          // 将选中的文字显示在输入框中
          setInput(actionData.text)
          // 标记为选中内容，以便发送时使用正确的 prompt
          setIsSelectedContent(true)
          // 聚焦输入框
          setTimeout(() => inputRef.current?.focus(), 0)
        }
      } catch (error) {
        console.error('Failed to parse pending AI action:', error)
        localStorage.removeItem('ai-pending-action')
      }
    }

    // 立即检查一次
    checkPendingAction()

    // 监听 storage 变化（处理跨标签页的情况）
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'ai-pending-action') {
        checkPendingAction()
      }
    }
    // 监听自定义事件（处理同一标签页）
    const handleCustomEvent = () => {
      checkPendingAction()
    }
    window.addEventListener('storage', handleStorageChange)
    window.addEventListener('ai-pending-action', handleCustomEvent)
    return () => {
      window.removeEventListener('storage', handleStorageChange)
      window.removeEventListener('ai-pending-action', handleCustomEvent)
    }
  }, [currentConversationId, conversations, action])

  // 创建新对话
  const createConversation = () => {
    const newConversation: Conversation = {
      id: Date.now().toString(),
      title: '新对话',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      bookId: focusedBookTab?.book.id,
    }
    setConversations(prev => [newConversation, ...prev])
    setCurrentConversationId(newConversation.id)
    return newConversation
  }

  // 更新对话
  const updateConversation = (id: string, updates: Partial<Conversation>) => {
    setConversations(prev => prev.map(c =>
      c.id === id ? { ...c, ...updates, updatedAt: Date.now() } : c
    ))
  }

  // 删除对话
  const deleteConversation = (id: string) => {
    setConversations(prev => prev.filter(c => c.id !== id))
    if (currentConversationId === id) {
      setCurrentConversationId(undefined)
    }
  }

  // 获取当前章节内容
  const getCurrentSectionContent = async (): Promise<string | null> => {
    if (!reader.focusedBookTab) {
      console.log('focusedBookTab 不存在')
      return null
    }

    try {
      const tab = reader.focusedBookTab
      const location = tab.location
      if (!location) {
        console.log('location 不存在')
        return null
      }

      // 获取章节标题
      const navItem = tab.currentNavItem
      const title = navItem?.label || '当前章节'

      // 尝试从多个来源获取内容
      // 1. 从 container 获取
      const container = tab.container as HTMLDivElement | null
      if (container && container.textContent) {
        const text = container.textContent.replace(/\s+/g, ' ').trim()
        if (text) {
          console.log('从 container 获取到文本长度:', text.length)
          return `${title}\n\n${text}`
        }
      }

      // 2. 从 iframe 获取
      const iframeWindow = tab.iframe as unknown as Window | null
      if (iframeWindow) {
        const doc = iframeWindow.document
        const bodyText = doc?.body?.textContent?.replace(/\s+/g, ' ').trim()
        if (bodyText) {
          console.log('从 iframe 获取到文本长度:', bodyText.length)
          return `${title}\n\n${bodyText}`
        }
      }

      console.log('无法从任何来源获取内容')
      return null
    } catch (error) {
      console.error('获取章节内容失败:', error)
      return null
    }
  }

  // 发送消息
  const sendMessage = async (
    content: string,
    quickAction?: QuickAction,
    sourceCfi?: string,
    hideUserMessage?: boolean,
    selectedText?: string
  ) => {
    if (!content.trim() && !quickAction) return

    let conversation = currentConversation
    if (!conversation) {
      conversation = createConversation()
    }

    // 如果是隐藏用户消息的模式（快捷操作），显示简短提示而非完整内容
    const displayContent = hideUserMessage
      ? quickAction === 'read-section'
        ? '阅读本节内容'
        : quickAction === 'summarize'
        ? '总结章节内容'
        : quickAction === 'quotes'
        ? '提取金句'
        : selectedText
        ? '分析选中内容'
        : content
      : content

    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: displayContent,
      timestamp: Date.now(),
      source: selectedText ? {
        cfi: sourceCfi || focusedBookTab?.location?.start.cfi,
        href: focusedBookTab?.location?.start.href,
        title: focusedBookTab?.currentNavItem?.label,
      } : undefined,
    }

    // 如果是快捷指令，添加来源信息
    if (sourceCfi || quickAction) {
      const location = focusedBookTab?.location
      userMessage.source = {
        cfi: sourceCfi || location?.start.cfi,
        href: location?.start.href,
        title: focusedBookTab?.currentNavItem?.label,
      }
    }

    updateConversation(conversation.id, {
      messages: [...conversation.messages, userMessage],
      title: conversation.messages.length === 0 ? (displayContent.slice(0, 20) || quickAction) : conversation.title,
    })

    setInput('')
    setIsSelectedContent(false)
    setIsLoading(true)

    try {
      // 生成 AI 响应（传入完整内容，但用户看不到）
      const response = await generateAIResponse(content, quickAction, conversation.messages, selectedText, isSelectedContent)

      const assistantMessage: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: response,
        timestamp: Date.now(),
        source: userMessage.source,
      }

      updateConversation(conversation!.id, {
        messages: [...conversation.messages, userMessage, assistantMessage],
      })
    } catch (error) {
      console.error('AI 响应失败:', error)
      const errorMessage = error instanceof Error ? error.message : '未知错误'

      // 解析错误信息，提供更友好的提示
      let userFriendlyError = '请求失败'
      let errorDetail = errorMessage

      if (errorMessage.includes('API Key') || errorMessage.includes('apiKey') || errorMessage.includes('api-key')) {
        userFriendlyError = 'API Key 配置错误'
        errorDetail = '请检查 AI 设置中的 API Key 是否正确配置'
      } else if (errorMessage.includes('401')) {
        userFriendlyError = '认证失败 (401)'
        errorDetail = 'API Key 无效或已过期，请检查设置'
      } else if (errorMessage.includes('403')) {
        userFriendlyError = '访问被拒绝 (403)'
        errorDetail = '没有权限访问该 API，请检查 API Key 或账户权限'
      } else if (errorMessage.includes('429')) {
        userFriendlyError = '请求过于频繁 (429)'
        errorDetail = '已达到速率限制，请稍后再试'
      } else if (errorMessage.includes('500') || errorMessage.includes('502') || errorMessage.includes('503')) {
        userFriendlyError = '服务器错误'
        errorDetail = 'AI 服务暂时不可用，请稍后再试'
      } else if (errorMessage.includes('Network') || errorMessage.includes('network') || errorMessage.includes('fetch')) {
        userFriendlyError = '网络连接错误'
        errorDetail = '请检查网络连接，或 API 地址是否正确'
      } else if (errorMessage.includes('Timeout') || errorMessage.includes('timeout')) {
        userFriendlyError = '请求超时'
        errorDetail = 'AI 服务响应时间过长，请稍后再试'
      } else if (errorMessage.includes('请先配置')) {
        userFriendlyError = '未配置 AI'
        errorDetail = '请先点击侧边栏的设置图标，配置 AI API Key'
      }

      updateConversation(conversation!.id, {
        messages: [
          ...conversation.messages,
          userMessage,
          {
            id: (Date.now() + 1).toString(),
            role: 'assistant',
            content: `**${userFriendlyError}**\n\n${errorDetail}\n\n<small>原始错误: ${errorMessage}</small>`,
            timestamp: Date.now(),
          },
        ],
      })
    } finally {
      setIsLoading(false)
    }
  }

  // 生成 AI 响应
  const generateAIResponse = async (
    content: string,
    quickAction?: QuickAction,
    history?: Message[],
    selectedText?: string,
    isSelectedContent?: boolean
  ): Promise<string> => {
    // 构建用户提示
    let userPrompt = content
    if (quickAction === 'summarize') {
      userPrompt = fillPrompt(prompts.summarize, content)
    } else if (quickAction === 'quotes') {
      userPrompt = fillPrompt(prompts.quotes, content)
    } else if (quickAction === 'read-section') {
      userPrompt = fillPrompt(prompts.readSection, content)
    } else if (selectedText || isSelectedContent) {
      // 使用选中内容分析 prompt
      userPrompt = fillPrompt(prompts.analyzeSelected, selectedText || content)
    }

    // 构建消息历史，携带最近 10 条
    const messages: AIMessage[] = [
      { role: 'system', content: prompts.system },
      ...history?.slice(-10).map(m => ({
        role: m.role as 'user' | 'assistant',
        content: m.content,
      })) || [],
      { role: 'user', content: userPrompt },
    ]

    try {
      const response = await chat(messages)
      return response || '抱歉，我无法生成回复。'
    } catch (error) {
      console.error('AI 调用失败:', error)
      throw error
    }
  }

  // 获取选中的文字
  const getSelectedText = (): string | null => {
    const selection = window.getSelection()
    const text = selection?.toString().trim()
    if (!text) return null
    return text
  }

  // 处理选中文字
  const handleSelectedText = async () => {
    if (!reader.focusedBookTab) {
      alert('请先打开一本书')
      return
    }

    const selectedText = getSelectedText()
    if (!selectedText) {
      alert('请先选择一段文字')
      return
    }

    // 获取选中位置的 CFI - 使用当前位置作为参考
    const cfi = focusedBookTab?.location?.start.cfi

    sendMessage(selectedText, undefined, cfi, false, selectedText)
  }

  // 处理快捷操作
  const handleQuickAction = async (action: QuickAction) => {
    if (!reader.focusedBookTab) {
      alert('请先打开一本书')
      return
    }

    const tab = reader.focusedBookTab
    console.log('handleQuickAction:', action)
    console.log('location:', tab.location)
    console.log('container:', tab.container)

    switch (action) {
      case 'read-section':
        const sectionContent = await getCurrentSectionContent()
        console.log('sectionContent:', sectionContent ? '获取成功' : '获取失败')
        if (sectionContent) {
          sendMessage(sectionContent, 'read-section', undefined, true)
        } else {
          alert('无法获取当前章节内容，请确保已经打开书籍并定位到某个章节')
        }
        break
      case 'summarize':
        const summarizeContent = await getCurrentSectionContent()
        if (summarizeContent) {
          sendMessage(summarizeContent, 'summarize', undefined, true)
        }
        break
      case 'quotes':
        const quotesContent = await getCurrentSectionContent()
        if (quotesContent) {
          sendMessage(quotesContent, 'quotes', undefined, true)
        }
        break
    }
  }



  // 复制内容
  const copyContent = (content: string) => {
    navigator.clipboard.writeText(content)
    alert('已复制到剪贴板')
  }

  return (
    <PaneView {...props}>
      <ConversationPane
        conversations={conversations}
        currentConversationId={currentConversationId}
        onSelectConversation={setCurrentConversationId}
        onCreateConversation={createConversation}
        onDeleteConversation={deleteConversation}
      />

      <MessagesPane>
        {messages.length === 0 && !input ? (
          <EmptyState onQuickAction={handleQuickAction} onSelectedText={handleSelectedText} />
        ) : (
          <div className="flex-1 overflow-y-auto p-4">
            {messages.map((message) => (
            <MessageBubble
              key={message.id}
              message={message}
              onCopy={() => copyContent(message.content)}
              onNavigate={() => {
                if (message.source?.cfi && focusedBookTab) {
                  focusedBookTab.display(message.source.cfi)
                }
              }}
            />
            ))}
            {isLoading && (
              <div className="flex items-center gap-2 text-outline">
                <VscRefresh className="animate-spin" />
                <span>AI 正在思考...</span>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>
        )}

        <InputArea
          input={input}
          setInput={setInput}
          onSend={() => sendMessage(input)}
          onQuickAction={handleQuickAction}
          onSelectedText={handleSelectedText}
          disabled={isLoading}
          inputRef={inputRef}
          setIsSelectedContent={setIsSelectedContent}
          showQuickActions={messages.length === 0 && !input}
        />
      </MessagesPane>
    </PaneView>
  )
}

// 对话列表面板
interface ConversationPaneProps {
  conversations: Conversation[]
  currentConversationId?: string
  onSelectConversation: (id: string) => void
  onCreateConversation: () => void
  onDeleteConversation: (id: string) => void
}

const ConversationPane: React.FC<ConversationPaneProps> = ({
  conversations,
  currentConversationId,
  onSelectConversation,
  onCreateConversation,
  onDeleteConversation,
}) => {
  const t = useTranslation('ai')

  return (
    <Pane headline={t('conversations')} preferredSize={150}>
      <button
        className="flex w-full items-center justify-center gap-2 border-b border-surface-variant bg-primary/10 py-2 text-primary"
        onClick={onCreateConversation}
      >
        <VscAdd size={16} />
        <span className="text-sm">{t('new_conversation')}</span>
      </button>

      <div className="overflow-y-auto">
        {conversations.map((conv) => (
          <div
            key={conv.id}
            className={`group relative flex cursor-pointer items-center border-b border-surface-variant px-3 py-2 transition-colors hover:bg-outline/10 ${
              currentConversationId === conv.id ? 'bg-outline/20' : ''
            }`}
            onClick={() => onSelectConversation(conv.id)}
          >
            <VscComment className="mr-2 text-outline" size={16} />
            <span className="flex-1 truncate text-sm">{conv.title}</span>
            <button
              className="invisible p-1 text-outline hover:text-on-surface-variant group-hover:visible"
              onClick={(e) => {
                e.stopPropagation()
                onDeleteConversation(conv.id)
              }}
            >
              <VscAdd className="rotate-45" size={14} />
            </button>
          </div>
        ))}

        {conversations.length === 0 && (
          <div className="p-4 text-center text-outline text-sm">
            {t('empty_state')}
          </div>
        )}
      </div>
    </Pane>
  )
}

// 消息列表面板
const MessagesPane: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      {children}
    </div>
  )
}

// 空状态
const EmptyState: React.FC<{
  onQuickAction: (action: QuickAction) => void
  onSelectedText: () => void
}> = ({ onQuickAction, onSelectedText }) => {
  const t = useTranslation('ai')

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <VscComment size={48} className="text-outline/50" />
      <div className="text-on-surface-variant">
        <p className="mb-1 font-medium">{t('assistant')}</p>
        <p className="text-sm text-outline">{t('empty_state')}</p>
      </div>
    </div>
  )
}

// 快捷按钮
interface QuickButtonProps {
  icon: React.ComponentType<{ size?: number }>
  label: string
  onClick: () => void
}

const QuickButton: React.FC<QuickButtonProps> = ({ icon: Icon, label, onClick }) => {
  return (
    <button
      className="flex items-center gap-1 rounded-lg border border-surface-variant bg-surface px-3 py-2 text-sm text-on-surface-variant transition-colors hover:bg-outline/10"
      onClick={onClick}
    >
      <Icon size={14} />
      {label}
    </button>
  )
}

// 消息气泡
interface MessageBubbleProps {
  message: Message
  onCopy: () => void
  onNavigate: () => void
}

const MessageBubble: React.FC<MessageBubbleProps> = ({
  message,
  onCopy,
  onNavigate,
}) => {
  const t = useTranslation('ai')
  const isUser = message.role === 'user'

  return (
    <div className={`mb-4 group ${isUser ? 'ml-auto max-w-[80%]' : 'mr-auto max-w-[90%]'}`}>
      <div
        className={`relative rounded-lg px-3 py-2 ${
          isUser
            ? 'bg-primary text-on-primary'
            : 'bg-surface-variant text-on-surface-variant'
        }`}
      >
        <div className="whitespace-pre-wrap text-sm select-text">{message.content}</div>

        {!isUser && (
          <div className="mt-2 flex gap-1">
            <IconButton
              Icon={VscCopy}
              size={14}
              onClick={onCopy}
              className="!p-1 hover:bg-outline/20 rounded"
              title={t('copy')}
            />
            {message.source?.cfi && (
              <IconButton
                Icon={VscRefresh}
                size={14}
                onClick={onNavigate}
                className="!p-1 hover:bg-outline/20 rounded"
                title={t('navigate_to_source')}
              />
            )}
          </div>
        )}
      </div>

      {message.source?.title && (
        <div className="mt-1 text-xs text-outline">
          {t('from')}: {message.source.title}
        </div>
      )}
    </div>
  )
}

// 输入区域
interface InputAreaProps {
  input: string
  setInput: (value: string) => void
  onSend: () => void
  onQuickAction: (action: QuickAction) => void
  onSelectedText: () => void
  disabled: boolean
  inputRef: React.RefObject<HTMLTextAreaElement>
  setIsSelectedContent: (value: boolean) => void
  showQuickActions?: boolean
}

const InputArea: React.FC<InputAreaProps> = ({
  input,
  setInput,
  onSend,
  onQuickAction,
  onSelectedText,
  disabled,
  inputRef,
  setIsSelectedContent,
  showQuickActions = false,
}) => {
  const t = useTranslation('ai')
  const mobile = useMobile()

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // 移动端：Enter 键默认换行，不触发发送
    // 桌面端：Enter 发送，Shift+Enter 换行
    if (e.key === 'Enter' && !e.shiftKey && !mobile) {
      e.preventDefault()
      onSend()
    }
  }

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value)
    // 用户手动修改输入框内容时，重置选中内容标记
    setIsSelectedContent(false)
  }

  return (
    <div className="border-t border-surface-variant p-3">
      {showQuickActions && (
        <div className="mb-2 flex flex-wrap gap-2">
          <QuickButton
            icon={VscComment}
            label={t('read_section')}
            onClick={() => onQuickAction('read-section')}
          />
          <QuickButton
            icon={VscCopy}
            label={t('summarize')}
            onClick={() => onQuickAction('summarize')}
          />
          <QuickButton
            icon={VscQuote}
            label={t('quotes')}
            onClick={() => onQuickAction('quotes')}
          />
        </div>
      )}

      <div className="flex items-end gap-2">
        <textarea
          ref={inputRef}
          className="flex-1 resize-none rounded-lg border border-surface-variant bg-surface p-2 text-sm text-on-surface-variant placeholder-outline focus:outline-none focus:ring-1 focus:ring-primary"
          rows={mobile ? 1 : 2}
          placeholder={t('placeholder')}
          value={input}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          disabled={disabled}
        />
        <button
          className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-on-primary transition-colors hover:bg-primary/90 disabled:opacity-50"
          onClick={onSend}
          disabled={disabled || !input.trim()}
        >
          <MdSend size={20} />
        </button>
      </div>
    </div>
  )
}
