import React, { useState, useEffect, useRef } from 'react'
import { Annotation } from '../annotation'
import { useTranslation } from '../hooks/useTranslation'
import { Button } from './Button'

interface FreeNoteDialogProps {
  isOpen: boolean
  onClose: () => void
  onSave: (annotation: Partial<Annotation>) => void
  annotation?: Annotation
  chapterTitle?: string
  chapterHref?: string
}

export const FreeNoteDialog: React.FC<FreeNoteDialogProps> = ({
  isOpen,
  onClose,
  onSave,
  annotation,
  chapterTitle,
  chapterHref,
}) => {
  const t = useTranslation()
  const [content, setContent] = useState('')
  const contentInputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (isOpen) {
      if (annotation) {
        // 编辑现有笔记
        setContent(annotation.text || '')
      } else {
        // 创建新笔记，不预填充任何内容
        setContent('')
      }
      // 自动聚焦内容输入框
      setTimeout(() => {
        contentInputRef.current?.focus()
      }, 100)
    }
  }, [isOpen, annotation, chapterTitle])

  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose()
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      // 阻止事件冒泡到父组件
      e.stopPropagation()
    }
    
    document.addEventListener('keydown', handleEscape)
    document.addEventListener('keydown', handleKeyDown)
    
    return () => {
      document.removeEventListener('keydown', handleEscape)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, onClose])

  const handleSave = () => {
    const now = Date.now()
    const annotationData: Partial<Annotation> = {
      text: content.trim() || '未标题笔记', // 用户输入的内容作为标题
      notes: '', // 内容字段置空
      type: 'free-note',
      color: 'gray',
      updatedAt: now,
    }

    if (annotation) {
      // 编辑现有笔记
      annotationData.id = annotation.id
      annotationData.bookId = annotation.bookId
      annotationData.createAt = annotation.createAt
      annotationData.spine = annotation.spine
      annotationData.href = annotation.href
    } else {
      // 创建新笔记
      annotationData.id = `free-note-${now}`
      annotationData.createAt = now
      annotationData.href = chapterHref
    }

    onSave(annotationData)
    onClose()
  }

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 transition-opacity duration-200 ease-in-out">
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full max-w-2xl mx-4 transform transition-all duration-200 ease-in-out scale-100">
        <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-700">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
            {annotation ? t('annotation.edit_free_note') : t('annotation.add_free_note')}
          </h2>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
          >
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="p-6">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              {t('annotation.content')}
            </label>
            <textarea
              ref={contentInputRef}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              onKeyDown={(e) => {
                // 阻止事件冒泡，防止触发父组件的键盘事件
                e.stopPropagation()
              }}
              rows={10}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white resize-none"
              placeholder={t('annotation.content_placeholder')}
            />
          </div>
        </div>

        <div className="flex justify-end space-x-3 p-4 border-t border-gray-200 dark:border-gray-700">
          <Button
            variant="secondary"
            onClick={onClose}
          >
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            onClick={handleSave}
            disabled={!content.trim()}
          >
            {t('common.save')}
          </Button>
        </div>
      </div>
    </div>
  )
}