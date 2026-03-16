import { useEventListener } from '@literal-ui/hooks'
import clsx from 'clsx'
import React, {
  ComponentProps,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { MdChevronRight, MdWebAsset, MdNoteAdd, MdNavigateBefore, MdNavigateNext } from 'react-icons/md'
import { RiBookLine } from 'react-icons/ri'
import { PhotoSlider } from 'react-photo-view'
import { useSetRecoilState } from 'recoil'
import useTilg from 'tilg'
import { useSnapshot } from 'valtio'

import { RenditionSpread } from '@flow/epubjs/types/rendition'
import { navbarState } from '@flow/reader/state'

import { db } from '../db'
import { handleFiles } from '../file'
import {
  hasSelection,
  useBackground,
  useColorScheme,
  useDisablePinchZooming,
  useMobile,
  useSync,
  useTranslation,
  useTypography,
  useManualSync,
  isSyncAuthorized,
} from '../hooks'
import { BookTab, reader, useReaderSnapshot } from '../models'
import { Annotation } from '../annotation'
import { updateCustomStyle } from '../styles'

import {
  getClickedAnnotation,
  setClickedAnnotation,
  Annotations,
} from './Annotation'
import { FreeNoteDialog } from './FreeNoteDialog'
import { Tab } from './Tab'
import { TextSelectionMenu } from './TextSelectionMenu'
import { DropZone, SplitView, useDndContext, useSplitViewItem } from './base'
import * as pages from './pages'
import { useMobileMenu } from './Layout'

// 滚动模式下的键盘事件处理
function createScrollKeyHandler(tab?: BookTab) {
  return (e: KeyboardEvent) => {
    if (!tab) return
    const container = tab.container
    if (!container) return

    switch (e.code) {
      case 'ArrowDown':
        e.preventDefault()
        container.scrollBy({ top: 50, behavior: 'smooth' })
        break
      case 'ArrowUp':
        e.preventDefault()
        container.scrollBy({ top: -50, behavior: 'smooth' })
        break
      case 'Space':
        e.preventDefault()
        container.scrollBy({
          top: e.shiftKey ? -container.clientHeight : container.clientHeight,
          behavior: 'smooth',
        })
        break
      case 'Home':
        e.preventDefault()
        container.scrollTo({ top: 0, behavior: 'smooth' })
        break
      case 'End':
        e.preventDefault()
        container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' })
        break
    }
  }
}

export function ReaderGridView() {
  const { groups } = useReaderSnapshot()
  const [freeNoteDialogOpen, setFreeNoteDialogOpen] = useState(false)
  const [editingAnnotation, setEditingAnnotation] = useState<Annotation | undefined>()
  const [currentChapter, setCurrentChapter] = useState<{ title: string; href: string } | undefined>()

  useEventListener('keydown', (e: KeyboardEvent) => {
    // 如果对话框打开，阻止键盘事件
    if (freeNoteDialogOpen) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    createScrollKeyHandler(reader.focusedBookTab)(e)
  })

  const handleFreeNoteClick = () => {
    const tab = reader.focusedBookTab
    if (!tab || !tab.isBook) return

    const currentNavItem = tab.currentNavItem
    if (!currentNavItem) return

    // 查找当前章节是否已有free-note
    const existingNote = tab.book.annotations.find(
      (anno) => anno.type === 'free-note' && anno.href === currentNavItem.href
    )

    if (existingNote) {
      setEditingAnnotation(existingNote)
    } else {
      setEditingAnnotation(undefined)
      setCurrentChapter({
        title: currentNavItem.label,
        href: currentNavItem.href,
      })
    }
    setFreeNoteDialogOpen(true)
  }

  const handleSaveFreeNote = (annotationData: Partial<Annotation>) => {
    const tab = reader.focusedBookTab
    if (!tab || !tab.isBook) return

    try {
      // 创建完全可序列化的数据，确保所有字段都是基本类型
      const now = Date.now()
      
      // 获取当前章节信息，确保是基本类型
      const currentNavItem = tab.currentNavItem
      const currentSection = tab.section
      const currentIndex = currentSection?.index ?? 0
      const currentTitle = String(currentNavItem?.label ?? currentSection?.navitem?.label ?? '')
      const currentHref = String(currentNavItem?.href || currentSection?.href || '')

      // 获取完整的目录路径
      const navPath = tab.getNavPath()
      const pathLabels = navPath.map(item => item.label)
      
      const safeAnnotation: Annotation = {
        id: String(annotationData.id || `free-note-${now}`),
        bookId: String(tab.book.id),
        type: 'free-note',
        color: 'gray',
        text: String(annotationData.text || ''), // 用户输入的内容作为标题
        notes: '', // 内容字段置空
        href: String(annotationData.href || currentHref),
        spine: {
          index: Number(currentIndex),
          title: currentTitle,
          path: pathLabels.length > 0 ? pathLabels : [currentTitle],
        },
        createAt: Number(annotationData.createAt || now),
        updatedAt: Number(annotationData.updatedAt || now),
      }

      // 使用JSON序列化确保数据完全可序列化
      const cleanAnnotation = JSON.parse(JSON.stringify(safeAnnotation))



      if (annotationData.id && tab.book.annotations.find(a => a.id === annotationData.id)) {
        // 更新现有笔记
        const updatedAnnotations = tab.book.annotations.map(a =>
          a.id === annotationData.id ? cleanAnnotation : a
        )


        tab.updateBook({
          annotations: updatedAnnotations,
        })
      } else {
        // 创建新笔记
        const newAnnotations = [...tab.book.annotations, cleanAnnotation]


        tab.updateBook({
          annotations: newAnnotations,
        })
      }
    } catch (error) {
      console.error('Failed to save free note:', error)
      console.error('Annotation data:', annotationData)
    }
  }

  if (!groups.length) return null
  return (
    <>
      <SplitView className={clsx('ReaderGridView')}>
        {groups.map(({ id }, i) => (
          <ReaderGroup key={id} index={i} onFreeNoteClick={handleFreeNoteClick} />
        ))}
      </SplitView>
      <FreeNoteDialog
        isOpen={freeNoteDialogOpen}
        onClose={() => setFreeNoteDialogOpen(false)}
        onSave={handleSaveFreeNote}
        annotation={editingAnnotation}
        chapterTitle={currentChapter?.title}
        chapterHref={currentChapter?.href}
      />
    </>
  )
}

interface ReaderGroupProps {
  index: number
  onFreeNoteClick: () => void
}
function ReaderGroup({ index, onFreeNoteClick }: ReaderGroupProps) {
  const group = reader.groups[index]!
  const { focusedIndex } = useReaderSnapshot()
  const { tabs, selectedIndex } = useSnapshot(group)
  const t = useTranslation()

  const { size } = useSplitViewItem(`${ReaderGroup.name}.${index}`, {
    // to disable sash resize
    visible: false,
    preferredSize: 800,
    minSize: 400,
  })

  const handleMouseDown = useCallback(() => {
    reader.selectGroup(index)
  }, [index])

  return (
    <div
      className="ReaderGroup flex flex-1 flex-col overflow-hidden focus:outline-none"
      onMouseDown={handleMouseDown}
      style={{ width: size }}
    >
      <Tab.List
        className="hidden sm:flex"
        onDelete={() => reader.removeGroup(index)}
      >
        {tabs.map((tab, i) => {
          const selected = i === selectedIndex
          const focused = index === focusedIndex && selected
          return (
            <Tab
              key={tab.id}
              selected={selected}
              focused={focused}
              onClick={() => group.selectTab(i)}
              onDelete={() => reader.removeTab(i, index)}
              Icon={tab instanceof BookTab ? RiBookLine : MdWebAsset}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('text/plain', `${index},${i}`)
              }}
            >
              {tab.isBook ? tab.title : t(`${tab.title}.title`)}
            </Tab>
          )
        })}
      </Tab.List>

      <DropZone
        className="flex-1 h-0"
        split
        onDrop={async (e, position) => {
          // read `e.dataTransfer` first to avoid get empty value after `await`
          const files = e.dataTransfer.files
          let tabs = []

          if (files.length) {
            tabs = await handleFiles(files)
          } else {
            const text = e.dataTransfer.getData('text/plain')
            const fromTab = text.includes(',')

            if (fromTab) {
              const indexes = text.split(',')
              const groupIdx = Number(indexes[0])

              if (index === groupIdx) {
                if (group.tabs.length === 1) return
                if (position === 'universe') return
              }

              const tabIdx = Number(indexes[1])
              const tab = reader.removeTab(tabIdx, groupIdx)
              if (tab) tabs.push(tab)
            } else {
              const id = text
              const tabParam =
                Object.values(pages).find((p) => p.displayName === id) ??
                (await db?.books.get(id))
              if (tabParam) tabs.push(tabParam)
            }
          }

          if (tabs.length) {
            switch (position) {
              case 'left':
                reader.addGroup(tabs, index)
                break
              case 'right':
                reader.addGroup(tabs, index + 1)
                break
              default:
                tabs.forEach((t) => reader.addTab(t, index))
            }
          }
        }}
      >
        {group.tabs.map((tab, i) => (
          <PaneContainer active={i === selectedIndex} scrollable={tab instanceof BookTab ? false : true} key={tab.id}>
            {tab instanceof BookTab ? (
              <BookPane tab={tab} onMouseDown={handleMouseDown} onFreeNoteClick={onFreeNoteClick} />
            ) : (
              <tab.Component />
            )}
          </PaneContainer>
        ))}
      </DropZone>
    </div>
  )
}

interface PaneContainerProps {
  active: boolean
  scrollable?: boolean
}
const PaneContainer: React.FC<PaneContainerProps> = ({ active, scrollable, children }) => {
  return <div className={clsx('h-full', scrollable ? 'overflow-auto' : 'overflow-hidden', active || 'hidden')}>{children}</div>
}

interface BookPaneProps {
  tab: BookTab
  onMouseDown: () => void
  onFreeNoteClick: () => void
}

function BookPane({ tab, onMouseDown, onFreeNoteClick }: BookPaneProps) {
  const ref = useRef<HTMLDivElement>(null)
  const prevSize = useRef(0)
  const typography = useTypography(tab)
  const { dark } = useColorScheme()
  const [background] = useBackground()
  const { closeAllMenus } = useMobileMenu()
  const mobile = useMobile()

  const { iframe, rendition, rendered, container } = useSnapshot(tab)

  useTilg()

  useEffect(() => {
    const el = ref.current
    if (!el) return

    const observer = new ResizeObserver(([e]) => {
      const size = e?.contentRect.width ?? 0
      // `display: hidden` will lead `rect` to 0
      if (size !== 0 && prevSize.current !== 0) {
        reader.resize()
      }
      prevSize.current = size
    })

    observer.observe(el)

    return () => {
      observer.disconnect()
    }
  }, [])

  useSync(tab)

  const setNavbar = useSetRecoilState(navbarState)

  const applyCustomStyle = useCallback(() => {
    const contents = rendition?.getContents()[0]
    updateCustomStyle(contents, typography)
  }, [rendition, typography])

  useEffect(() => {
    tab.onRender = applyCustomStyle
  }, [applyCustomStyle, tab])

  useEffect(() => {
    if (ref.current) tab.render(ref.current)
  }, [tab])

  useEffect(() => {
    /**
     * when `spread` changes, we should call `spread()` to re-layout,
     * then call {@link updateCustomStyle} to update custom style
     * according to the latest layout
     */
    rendition?.spread(typography.spread ?? RenditionSpread.Auto)
  }, [typography.spread, rendition])

  // 固定使用 scrolled-doc 滚动模式
  useEffect(() => {
    if (!rendition) return
    rendition.flow('scrolled-doc')
  }, [rendition])

  // 处理同步后需要恢复的进度
  useEffect(() => {
    if (!rendition || !tab.pendingDisplayCfi || !rendered) return

    const cfi = tab.pendingDisplayCfi
    // 清除 pendingDisplayCfi，避免重复处理
    tab.pendingDisplayCfi = undefined

    // 短暂延迟确保内容已完全加载
    const timer = setTimeout(() => {
      console.log('[BookPane] Restoring to position:', cfi)
      tab.display(cfi, false)
    }, 300)

    return () => clearTimeout(timer)
  }, [rendition, rendered, tab])

  // 滚动模式下，当 rendition 附加后平滑滚动到保存的位置
  useEffect(() => {
    if (!container || !rendition) return

    // 短暂延迟后执行平滑滚动
    const timer = setTimeout(() => {
      const scrollTop = container.scrollTop
      if (scrollTop > 0) {
        container.scrollTo({
          top: scrollTop,
          behavior: 'smooth'
        })
      }
    }, 100)

    return () => clearTimeout(timer)
  }, [container, rendition])

  // 滚动模式下监听滚动事件（仅用于关闭菜单，进度由 'relocated' 事件更新）
  useEffect(() => {
    if (!container) return

    const handleScroll = () => {
      // 移动端滚动时关闭菜单
      if (mobile) {
        closeAllMenus()
      }

      // 不在这里更新 percentage，让 rendition 的 'relocated' 事件来更新
      // 避免滚动时显示错误的章节内进度
    }

    // 使用 passive listener 优化滚动性能
    container.addEventListener('scroll', handleScroll, { passive: true })

    return () => {
      container.removeEventListener('scroll', handleScroll)
    }
  }, [container, mobile, closeAllMenus])

  useEffect(() => applyCustomStyle(), [applyCustomStyle])

  useEffect(() => {
    if (dark === undefined) return
    // set `!important` when in dark mode
    rendition?.themes.override('color', dark ? '#bfc8ca' : '#3f484a', dark)
  }, [rendition, dark])

  const [src, setSrc] = useState<string>()

  useEffect(() => {
    if (src) {
      if (document.activeElement instanceof HTMLElement)
        document.activeElement?.blur()
    }
  }, [src])

  const { setDragEvent } = useDndContext()

  // `dragenter` not fired in iframe when the count of times is even, so use `dragover`
  useEventListener(iframe, 'dragover', (e: any) => {
    console.log('drag enter in iframe')
    setDragEvent(e)
  })

  useEventListener(iframe, 'mousedown', onMouseDown)

  useEventListener(iframe, 'click', (e) => {
    // https://developer.chrome.com/blog/tap-to-search
    e.preventDefault()

    for (const el of e.composedPath() as any) {
      // `instanceof` may not work in iframe
      if (el.tagName === 'A' && el.href) {
        tab.showPrevLocation()
        return
      }
      if (
        mobile === false &&
        el.tagName === 'IMG' &&
        el.src.startsWith('blob:')
      ) {
        setSrc(el.src)
        return
      }
    }

    // 滚动模式下不处理左右侧点击翻页
    // 只保留中间区域点击显示/隐藏导航栏
    if (container && mobile) {
      if (getClickedAnnotation()) {
        setClickedAnnotation(false)
        return
      }

      // Check if there's text selection - if so, don't toggle navbar
      const currentSelection = iframe?.getSelection()
      if (hasSelection(currentSelection)) {
        return
      }

      setNavbar((a) => !a)
    }
  })

  // 滚动模式下，让浏览器默认处理滚轮事件，不拦截翻页
  useEventListener(iframe, 'wheel', () => {
    // 不做任何处理，让浏览器默认滚动
  })

  useEventListener(iframe, 'keydown', createScrollKeyHandler(tab))

  // 滚动模式下，让浏览器默认处理触摸滑动，不拦截翻页
  useEventListener(
    iframe,
    'touchstart',
    () => {
      // 不做任何处理，让浏览器默认滚动
    },
    { passive: true } as EventListenerOptions,
  )

  useDisablePinchZooming(iframe)

  return (
    <div className={clsx('flex h-full flex-col', mobile && 'py-[3vw]')}>
      <PhotoSlider
        images={[{ src, key: 0 }]}
        visible={!!src}
        onClose={() => setSrc(undefined)}
        maskOpacity={0.6}
        bannerVisible={false}
      />
      <ReaderPaneHeader tab={tab} onFreeNoteClick={onFreeNoteClick} />
      <div
        ref={ref}
        className="ReaderContainer relative flex-1 min-h-0"
        // `color-scheme: dark` will make iframe background white
        style={{ colorScheme: 'auto' }}
      >
        <div
          className={clsx(
            'absolute inset-0',
            // do not cover `sash`
            'z-20',
            rendered && 'hidden',
            background,
          )}
        />
        <TextSelectionMenu tab={tab} />
        <Annotations tab={tab} />
      </div>
      <ReaderPaneFooter tab={tab} />
    </div>
  )
}

interface ReaderPaneHeaderProps {
  tab: BookTab
  onFreeNoteClick: () => void
}
const ReaderPaneHeader: React.FC<ReaderPaneHeaderProps> = ({ tab, onFreeNoteClick }) => {
  const { location, sections, section, book } = useSnapshot(tab)
  const navPath = tab.getNavPath()
  const t = useTranslation()
  const { syncing, lastSyncTime, getLastSyncTimeFormatted, sync } = useManualSync()

  useEffect(() => {
    navPath.forEach((i) => (i.expanded = true))
  }, [navPath])

  const handleSync = async () => {
    try {
      await sync()
      // 同步成功后，关闭并重新打开当前书籍以刷新状态
      const groupIdx = reader.groups.findIndex(g => g.tabs.includes(tab))
      if (groupIdx >= 0) {
        const group = reader.groups[groupIdx]
      if (!group) return
      const tabIdx = group.tabs.indexOf(tab)
        if (tabIdx >= 0) {
          // 保存当前书的 ID
          const bookId = tab.book.id

          // 移除当前 tab
          reader.removeTab(tabIdx, groupIdx)

          // 短暂延迟后重新打开
          setTimeout(async () => {
            // 从数据库获取最新的书籍数据
            const book = await db?.books.get(bookId)
            if (book) {
              reader.addTab(book, groupIdx)
              // 恢复进度
              const newGroup = reader.groups[groupIdx]
              const newTab = newGroup?.tabs[newGroup?.selectedIndex ?? 0]
              if (newTab instanceof BookTab && book.cfi) {
                // 设置待恢复的 CFI，BookPane 会在渲染完成后处理
                newTab.pendingDisplayCfi = book.cfi
                console.log('[ReaderPaneHeader] Sync will restore to position:', book.cfi)
              }
            }
          }, 100)
        }
      }
    } catch (error) {
      console.error('[ReaderPaneHeader] Sync failed:', error)
    }
  }

  const isAuthorized = isSyncAuthorized()

  return (
    <Bar>
      <div className="scroll-h flex flex-1 items-center overflow-hidden">
        <button
          onClick={onFreeNoteClick}
          className="hover:text-on-surface flex shrink-0 items-center mr-2"
          title={t('annotation.add_free_note')}
        >
          <MdNoteAdd size={20} />
        </button>
        <div className="flex items-center">
          {navPath.map((item, i) => (
            <button
              key={i}
              className="hover:text-on-surface flex shrink-0 items-center"
            >
              {item.label}
              {i !== navPath.length - 1 && <MdChevronRight size={20} />}
            </button>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-2">
        {isAuthorized && (
          <>
            <button
              onClick={handleSync}
              disabled={syncing}
              className={`hover:text-on-surface flex items-center gap-1 ${syncing ? 'opacity-50' : ''}`}
              title={syncing ? '同步中...' : '立即同步'}
            >
              <svg
                className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`}
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                />
              </svg>
            </button>
            {lastSyncTime > 0 && (
              <span className="text-xs text-gray-500" title="最后同步时间">
                {getLastSyncTimeFormatted()}
              </span>
            )}
          </>
        )}
        {location && (
          <div className="shrink-0" title="全书进度">
            {((book.percentage ?? 0) * 100).toFixed()}%
          </div>
        )}
      </div>
    </Bar>
  )
}

interface FooterProps {
  tab: BookTab
}
const ReaderPaneFooter: React.FC<FooterProps> = ({ tab }) => {
  const { location, book, sections, section } = useSnapshot(tab)

  // 计算上一章和下一章
  const currentIndex = section?.index ?? -1
  const prevSection = currentIndex > 0 ? sections?.[currentIndex - 1] : undefined
  const nextSection = sections && currentIndex < sections.length - 1 ? sections[currentIndex + 1] : undefined

  const handlePrevChapter = () => {
    if (prevSection) {
      tab.display(prevSection.href)
    }
  }

  const handleNextChapter = () => {
    if (nextSection) {
      tab.display(nextSection.href)
    }
  }

  return (
    <Bar>
      <div className="flex items-center gap-2">
        {/* 底部上一章/下一章导航按钮 */}
        <button
          onClick={handlePrevChapter}
          disabled={!prevSection}
          className="hover:text-on-surface disabled:opacity-30 disabled:cursor-not-allowed flex items-center gap-0.5"
          title={prevSection?.navitem?.label || '上一章'}
        >
          <MdNavigateBefore size={16} />
          <span className="text-xs">上一章</span>
        </button>
        <span className="text-outline/50">|</span>
        <button
          onClick={handleNextChapter}
          disabled={!nextSection}
          className="hover:text-on-surface disabled:opacity-30 disabled:cursor-not-allowed flex items-center gap-0.5"
          title={nextSection?.navitem?.label || '下一章'}
        >
          <span className="text-xs">下一章</span>
          <MdNavigateNext size={16} />
        </button>
      </div>
      <div className="flex items-center gap-4">
        <div className="text-xs text-outline">{location?.start.href}</div>
        {location && section && (
          <div title="当前章节进度">
            {(() => {
              // 计算当前章节内的进度百分比
              const container = tab.container
              const view = tab.view

              if (!container || !view) {
                return '0%'
              }

              try {
                // 获取当前章节在容器中的位置和高度
                const sectionOffset = view.offset()?.top ?? 0
                const sectionHeight = view.height() ?? 0
                const scrollTop = container.scrollTop
                const viewportHeight = container.clientHeight

                // 如果章节高度为0，无法计算
                if (sectionHeight <= 0) {
                  return '0%'
                }

                // 计算当前视口顶部在章节内的位置
                const positionInSection = scrollTop - sectionOffset

                // 计算章节内可滚动的总距离
                const maxScrollInSection = Math.max(0, sectionHeight - viewportHeight)

                // 如果章节不需要滚动，显示0%
                if (maxScrollInSection <= 0) {
                  return '0%'
                }

                // 计算百分比 (限制在 0-100% 之间)
                const percentage = Math.max(0, Math.min(1, positionInSection / maxScrollInSection))
                return `${Math.round(percentage * 100)}%`
              } catch (e) {
                return '0%'
              }
            })()}
          </div>
        )}
      </div>
    </Bar>
  )
}

interface LineProps extends ComponentProps<'div'> {}
const Bar: React.FC<LineProps> = ({ className, ...props }) => {
  return (
    <div
      className={clsx(
        'typescale-body-small text-outline flex h-6 items-center justify-between gap-2 px-[4vw] sm:px-2',
        className,
      )}
      {...props}
    ></div>
  )
}
