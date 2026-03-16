import { useEffect } from 'react'

import { hasSelection } from './useTextSelection'

// https://github.com/excalidraw/excalidraw/blob/7eaf47c9d41a33a6230d8c3a16b5087fc720dcfb/src/packages/excalidraw/index.tsx#L66
export function useDisablePinchZooming(win?: Window) {
  useEffect(() => {
    const _win = win ?? window

    // Track if the user is currently selecting text
    let isSelecting = false
    let startX = 0
    let startY = 0

    const handleTouchStart = (event: TouchEvent) => {
      const touch = event.touches[0]
      if (!touch) return
      startX = touch.clientX
      startY = touch.clientY

      // Check if touch started on text content
      const target = event.target as HTMLElement
      const selection = _win.getSelection()
      isSelecting = hasSelection(selection) || target.closest('.epub-view') !== null
    }

    // Block pinch-zooming on iOS outside of the content area
    // Allow touchmove when:
    // 1. There's text selection (to enable selection handle dragging)
    // 2. Single finger touch for scrolling
    const handleTouchMove = (event: TouchEvent) => {
      // Always allow single finger scrolling (for page scroll)
      if (event.touches.length === 1) {
        // If user has text selection, allow the move for selection adjustment
        const selection = _win.getSelection()
        if (hasSelection(selection)) {
          return // Don't prevent, allow selection handle dragging
        }

        // Otherwise allow normal scrolling
        return
      }

      // Prevent pinch-zoom (2+ fingers)
      if (event.touches.length >= 2) {
        event.preventDefault()
      }
    }

    _win.document.addEventListener('touchstart', handleTouchStart, {
      passive: true,
    })
    _win.document.addEventListener('touchmove', handleTouchMove, {
      passive: false,
    })

    return () => {
      _win.document.removeEventListener('touchstart', handleTouchStart)
      _win.document.removeEventListener('touchmove', handleTouchMove)
    }
  }, [win])
}
