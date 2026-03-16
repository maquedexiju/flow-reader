import { useBoolean } from '@literal-ui/hooks'
import React, { Fragment } from 'react'
import { useMemo } from 'react'
import { VscCopy } from 'react-icons/vsc'

import { Annotation } from '@flow/reader/annotation'
import { useTranslation } from '@flow/reader/hooks'
import { reader, useReaderSnapshot } from '@flow/reader/models'
import { useSettings } from '@flow/reader/state'
import { copy } from '@flow/reader/utils'

import { Row } from '../Row'
import { PaneViewProps, PaneView, Pane } from '../base'

export const AnnotationView: React.FC<PaneViewProps> = (props) => {
  return (
    <PaneView {...props}>
      <DefinitionPane />
      <AnnotationPane />
    </PaneView>
  )
}

const DefinitionPane: React.FC = () => {
  const { focusedBookTab } = useReaderSnapshot()
  const t = useTranslation('annotation')

  return (
    <Pane headline={t('definitions')} preferredSize={120}>
      {focusedBookTab?.book.definitions?.map((d) => {
        return (
          <Row
            key={d}
            onDelete={() => {
              reader.focusedBookTab?.undefine(d)
            }}
          >
            {d}
          </Row>
        )
      })}
    </Pane>
  )
}

const AnnotationPane: React.FC = () => {
  const { focusedBookTab } = useReaderSnapshot()
  const t = useTranslation('annotation')

  const annotations = useMemo(
    () => (focusedBookTab?.book.annotations as Annotation[]) ?? [],
    [focusedBookTab?.book.annotations],
  )

  // 按章节聚合所有标注（包括free-note和annotations）
  const groupedAnnotation = useMemo(() => {
    // 使用与导出相同的树形结构（支持任意层级）
    interface TreeNode {
      title: string
      level: number
      children: Map<string, TreeNode>
      annotations: Annotation[]
      pathKey: string
    }

    const root: Map<string, TreeNode> = new Map()

    annotations.forEach((a) => {
      const pathLabels = a.spine.path || []

      if (pathLabels.length === 0) {
        // 没有路径信息，使用spine.title作为一级
        const key = String(a.spine.index)
        if (!root.has(key)) {
          root.set(key, {
            title: a.spine.title,
            level: 0,
            children: new Map(),
            annotations: [],
            pathKey: key,
          })
        }
        root.get(key)!.annotations.push(a)
        return
      }

      // 动态构建树形结构
      let parentMap = root

      pathLabels.forEach((label, index) => {
        const currentKey = pathLabels.slice(0, index + 1).join('/')
        const level = index

        if (!parentMap.has(currentKey)) {
          parentMap.set(currentKey, {
            title: label,
            level,
            children: new Map(),
            annotations: [],
            pathKey: currentKey,
          })
        }

        const node = parentMap.get(currentKey)!

        // 如果是最后一级，添加标注
        if (index === pathLabels.length - 1) {
          node.annotations.push(a)
        }

        parentMap = node.children
      })
    })

    // 将树形结构转换为扁平数组，按章节顺序排序
    function flattenTree(nodes: Map<string, TreeNode>): any[] {
      const result: any[] = []
      
      // 按spine.index和层级排序，保持书本顺序
      const sortedNodes = Array.from(nodes.values()).sort((a, b) => {
        // 获取节点的最小spine.index
        const aMinIndex = Math.min(...a.annotations.map(anno => anno.spine.index))
        const bMinIndex = Math.min(...b.annotations.map(anno => anno.spine.index))
        
        if (aMinIndex !== bMinIndex) return aMinIndex - bMinIndex
        
        // 同章节内按层级排序
        if (a.level !== b.level) return a.level - b.level
        return a.title.localeCompare(b.title)
      })

      sortedNodes.forEach((node) => {
        result.push({
          path: node.pathKey,
          pathLabels: pathLabelsFromPathKey(node.pathKey),
          annotations: node.annotations,
          level: node.level,
          title: node.title,
          children: node.children,
        })

        // 递归添加子节点，保持顺序
        if (node.children.size > 0) {
          result.push(...flattenTree(node.children))
        }
      })

      return result
    }

    function pathLabelsFromPathKey(pathKey: string): string[] {
      return pathKey.split('/')
    }

    return flattenTree(root)
  }, [annotations])

  const [settings] = useSettings()
  const maxHeadingLevel = settings.export?.maxHeadingLevel ?? 6

  const exportAnnotations = () => {
    // 使用与 UI 相同的树形结构（支持任意层级）
    interface TreeNode {
      title: string
      level: number
      children: Map<string, TreeNode>
      annotations: Annotation[]
      pathKey: string
    }

    const root: Map<string, TreeNode> = new Map()

    annotations.forEach((a) => {
      const pathLabels = a.spine.path || []

      if (pathLabels.length === 0) {
        // 没有路径信息，使用spine.title作为一级
        const key = String(a.spine.index)
        if (!root.has(key)) {
          root.set(key, {
            title: a.spine.title,
            level: 0,
            children: new Map(),
            annotations: [],
            pathKey: key,
          })
        }
        root.get(key)!.annotations.push(a)
        return
      }

      // 动态构建树形结构
      let parentMap = root

      pathLabels.forEach((label, index) => {
        const currentKey = pathLabels.slice(0, index + 1).join('/')
        const level = index

        if (!parentMap.has(currentKey)) {
          parentMap.set(currentKey, {
            title: label,
            level,
            children: new Map(),
            annotations: [],
            pathKey: currentKey,
          })
        }

        const node = parentMap.get(currentKey)!

        // 如果是最后一级，添加标注
        if (index === pathLabels.length - 1) {
          node.annotations.push(a)
        }

        parentMap = node.children
      })
    })

    // 识别内容是否为Markdown格式
    function isMarkdownContent(text: string): boolean {
      // Markdown特征正则表达式
      const markdownPatterns = [
        /^#{1,6}\s/m,           // 标题
        /\*\*.*?\*\*/,          // 加粗
        /\*.*?\*/,              // 斜体
        /__.*?__/,              // 加粗
        /_.*?_/,                // 斜体
        /\[.*?\]\(.*?\)/,       // 链接
        /!\[.*?\]\(.*?\)/,      // 图片
        /```[\s\S]*?```/,       // 代码块
        /`.*?`/,                // 行内代码
        /^\s*[-*+]\s/m,         // 无序列表
        /^\s*\d+\.\s/m,         // 有序列表
        /^\|.*\|.*\|/m,         // 表格
        /^\s*>\s/m,             // 引用
        /~~.*?~~/,              // 删除线
        /^\s*---+\s*$/m,        // 分隔线
        /^\s*\*\*\*+\s*$/m      // 分隔线
      ]
      
      return markdownPatterns.some(pattern => pattern.test(text))
    }

    // 递归生成 Markdown（支持可配置的最高级别）
    function renderNode(node: TreeNode, maxLevel: number): string[] {
      const lines: string[] = []

      // 根据层级生成标题，从设置的级别开始，每增加一级增加一个#号
      // level 0 -> maxLevel, level 1 -> maxLevel+1, level 2 -> maxLevel+2, etc.
      // 但确保不超过6级（Markdown标准限制）
      const headingLevel = Math.min(maxLevel + node.level, 6)
      // 处理标题中的换行符，避免破坏Markdown格式
      const sanitizedTitle = node.title.replace(/\n/g, ' ').replace(/\r/g, '').trim()
      console.log(`节点层级: ${node.level}, 限制级别: ${maxLevel}, 最终标题级别: ${headingLevel}, 标题: ${sanitizedTitle}`)
      lines.push(`${'#'.repeat(headingLevel)} ${sanitizedTitle}`)

      if (node.annotations.length > 0) {
        lines.push('')
        node.annotations.forEach((a) => {
          let mainContent = ''
          let notesContent = ''
          
          if (a.type === 'free-note') {
            mainContent = a.text
          } else {
            mainContent = a.text
            if (a.notes) {
              notesContent = a.notes
            }
          }
          
          // 处理主内容
          if (isMarkdownContent(mainContent)) {
            // Markdown内容直接输出
            lines.push(mainContent)
          } else {
            // 普通文本添加列表前缀
            const textLines = mainContent.split('\n')
            textLines.forEach(line => {
              if (line.trim()) {
                lines.push(`- ${line}`)
              }
            })
          }
          
          // 处理notes作为子列表
          if (notesContent) {
            if (isMarkdownContent(notesContent)) {
              // Markdown格式的notes，缩进后输出
              const notesLines = notesContent.split('\n')
              notesLines.forEach(line => {
                if (line.trim()) {
                  lines.push(`  ${line}`)
                } else {
                  lines.push('')
                }
              })
            } else {
              // 普通文本的notes，作为子列表
              const notesLines = notesContent.split('\n')
              notesLines.forEach(line => {
                if (line.trim()) {
                  lines.push(`  - ${line}`)
                } else {
                  lines.push('')
                }
              })
            }
          }
        })
      }

      if (node.children.size > 0) {
        lines.push('')
        // 按spine.index和层级排序子节点，保持书本顺序
        const sortedChildren = Array.from(node.children.values()).sort((a, b) => {
          const aMinIndex = Math.min(...a.annotations.map(anno => anno.spine.index))
          const bMinIndex = Math.min(...b.annotations.map(anno => anno.spine.index))
          return aMinIndex - bMinIndex
        })
        sortedChildren.forEach((childNode) => {
          const childLines = renderNode(childNode, maxLevel)
          lines.push(...childLines)
        })
      }

      return lines
    }

    // 获取根节点并按章节顺序处理
    const rootNodes = Array.from(root.values()).sort((a, b) => {
      // 按最小spine.index排序，保持书本顺序
      const aMinIndex = Math.min(...a.annotations.map(anno => anno.spine.index))
      const bMinIndex = Math.min(...b.annotations.map(anno => anno.spine.index))
      return aMinIndex - bMinIndex
    })

    console.log('=== 开始导出 ===')
    console.log('总节点数:', rootNodes.length)
    console.log('使用maxHeadingLevel:', maxHeadingLevel)
    
    const exportedAnnotationsMd = rootNodes
      .map((node) => {
        console.log('处理节点:', node.title, '层级:', node.level)
        return renderNode(node, maxHeadingLevel).join('\n')
      })
      .join('\n\n')
      .trim()

    console.log('最终导出内容预览:', exportedAnnotationsMd.substring(0, 200) + '...')
    copy(exportedAnnotationsMd)
    console.log('=== 导出完成 ===')
  }

  return (
    <Pane
      headline={t('annotations')}
      actions={
        annotations.length > 0
          ? [
              {
                id: 'copy-all',
                title: t('copy_as_markdown'),
                Icon: VscCopy,
                handle() {
                  exportAnnotations()
                },
              },
            ]
          : undefined
      }
    >
      {groupedAnnotation
        .filter(item => item.level === 0)  // 只显示根节点
        .map((item) => (
          <AnnotationBlock
            key={item.path}
            item={item}
            allItems={groupedAnnotation}
            depth={0}
          />
        ))}
    </Pane>
  )
}

interface AnnotationBlockProps {
  item: {
    path: string
    pathLabels: string[]
    annotations: Annotation[]
    level: number
    title: string
    children?: Map<string, any>
  }
  allItems: Array<{
    path: string
    pathLabels: string[]
    annotations: Annotation[]
    level: number
    title: string
  }>
  depth: number
}

const AnnotationBlock: React.FC<AnnotationBlockProps> = ({
  item,
  allItems,
  depth,
}) => {
  const [expanded, toggle] = useBoolean(true)

  // 找到所有子项（包括直接和间接子项）
  const childItems = allItems.filter((child) => {
    return (
      child.path.startsWith(item.path + '/') &&
      child.level === item.level + 1
    )
  })

  // 找到所有后代标注（用于统计总数）
  const allDescendantAnnotations = allItems.filter((child) => {
    return child.path.startsWith(item.path + '/')
  })

  // 计算当前节点及其所有后代的标注总数
  const totalAnnotations = item.annotations.length + 
    allDescendantAnnotations.reduce((sum, child) => sum + child.annotations.length, 0)

  // 是否有子项或标注
  const hasChildren = childItems.length > 0
  const hasAnnotations = item.annotations.length > 0

  return (
    <div>
      <Row
        depth={depth}
        badge={hasChildren || hasAnnotations}
        expanded={expanded}
        toggle={toggle}
      >
        {item.title}
        {totalAnnotations > 0 && (
          <span className="text-outline ml-2">({totalAnnotations})</span>
        )}
      </Row>

      {/* 展开时先显示当前层级的标注，再显示子项 */}
      {expanded && (
        <>
          {/* 先显示当前层级的标注 */}
          {hasAnnotations && (
            <div>
              {item.annotations.map((a) => (
                <Fragment key={a.id}>
                  <Row
                    depth={depth + 1}
                    onClick={() => {
                      if (a.type === 'free-note') {
                        // 自由笔记没有cfi，不执行跳转
                        return
                      }
                      reader.focusedBookTab?.display(a.cfi)
                    }}
                    onDelete={() => {
                      if (a.type === 'free-note') {
                        // 自由笔记使用removeAnnotationById
                        reader.focusedBookTab?.removeAnnotationById(a.id)
                      } else if (a.cfi) {
                        reader.focusedBookTab?.removeAnnotation(a.cfi)
                      }
                    }}
                  >
                    {a.type === 'free-note' ? a.text : a.text}
                  </Row>
                  {a.type !== 'free-note' && a.notes && (
                    <Row
                      depth={depth + 2}
                      onClick={() => {
                        reader.focusedBookTab?.display(a.cfi)
                      }}
                    >
                      <span className="text-outline">{a.notes}</span>
                    </Row>
                  )}
                </Fragment>
              ))}
            </div>
          )}

          {/* 再显示所有子项（包括多级子目录） */}
          {childItems.map((child) => (
            <AnnotationBlock
              key={child.path}
              item={child}
              allItems={allItems}
              depth={depth + 1}
            />
          ))}
        </>
      )}
    </div>
  )
}
