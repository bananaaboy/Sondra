import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'

import { NO_ZOOM, ZOOM_STEP, panBy, wheelFactor, zoomAt, type Zoom } from '../../lib/playerZoom'

/**
 * Zoom on the player's stage: Ctrl + wheel (a trackpad pinch arrives as that) around the pointer, two fingers, a
 * drag to move the picture once it is larger, and steps for keys and buttons. The listeners are the browser's own,
 * not React's: a wheel or a touch move can only be stopped from scrolling the page in a listener that is not passive.
 * A finger on the picture at 1× still scrolls the page; only a second finger, or a drag on a larger picture, is ours.
 */
export function usePlayerZoom(stageRef: RefObject<HTMLDivElement | null>, enabled: boolean, resetKey: unknown, onChange?: () => void) {
  const [zoom, setZoomState] = useState<Zoom>(NO_ZOOM)
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  const notify = useRef(onChange)
  notify.current = onChange
  /** When a pinch or a drag last moved something: the tap and the click that end it are not taps. */
  const gestureAt = useRef(0)

  const [gliding, setGliding] = useState(false)
  const apply = useCallback((next: Zoom, glide = false) => {
    zoomRef.current = next
    setGliding(glide)
    setZoomState(next)
    notify.current?.()
  }, [])

  const box = () => {
    const rect = stageRef.current?.getBoundingClientRect()
    return rect ? { rect, width: rect.width, height: rect.height } : null
  }

  /** Around the middle of the frame — for keys and buttons. */
  const step = useCallback(
    (direction: 1 | -1) => {
      const frame = box()
      if (!frame) return
      const current = zoomRef.current
      const scale = direction > 0 ? current.scale * ZOOM_STEP : current.scale / ZOOM_STEP
      apply(zoomAt(current, scale, 0, 0, frame.width, frame.height), true)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [apply],
  )
  const reset = useCallback(() => apply(NO_ZOOM, true), [apply])

  // A new file, or a sound file, starts at 1×.
  useEffect(() => {
    zoomRef.current = NO_ZOOM
    setZoomState(NO_ZOOM)
  }, [resetKey, enabled])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage || !enabled) return
    const centre = (rect: DOMRect, x: number, y: number) => ({ cx: x - rect.left - rect.width / 2, cy: y - rect.top - rect.height / 2 })

    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      const frame = box()
      if (!frame) return
      const { cx, cy } = centre(frame.rect, event.clientX, event.clientY)
      const current = zoomRef.current
      apply(zoomAt(current, current.scale * wheelFactor(event.deltaY, event.deltaMode), cx, cy, frame.width, frame.height))
    }

    // Two fingers: scale by their spread around their middle, and move with it.
    let pinch: { distance: number; midX: number; midY: number; start: Zoom } | null = null
    let drag: { x: number; y: number } | null = null
    const spread = (touches: TouchList) => {
      const [a, b] = [touches[0], touches[1]]
      return { distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), midX: (a.clientX + b.clientX) / 2, midY: (a.clientY + b.clientY) / 2 }
    }
    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length === 2) {
        pinch = { ...spread(event.touches), start: zoomRef.current }
        drag = null
      } else if (event.touches.length === 1 && zoomRef.current.scale > 1) {
        drag = { x: event.touches[0].clientX, y: event.touches[0].clientY }
      }
    }
    const onTouchMove = (event: TouchEvent) => {
      const frame = box()
      if (!frame) return
      if (pinch && event.touches.length >= 2) {
        if (event.cancelable) event.preventDefault()
        const now = spread(event.touches)
        const { cx, cy } = centre(frame.rect, pinch.midX, pinch.midY)
        const scaled = zoomAt(pinch.start, pinch.start.scale * (now.distance / Math.max(1, pinch.distance)), cx, cy, frame.width, frame.height)
        apply(panBy(scaled, now.midX - pinch.midX, now.midY - pinch.midY, frame.width, frame.height))
        gestureAt.current = Date.now()
      } else if (drag && event.touches.length === 1 && zoomRef.current.scale > 1) {
        if (event.cancelable) event.preventDefault()
        const touch = event.touches[0]
        const dx = touch.clientX - drag.x
        const dy = touch.clientY - drag.y
        if (Math.hypot(dx, dy) < 2) return
        drag = { x: touch.clientX, y: touch.clientY }
        apply(panBy(zoomRef.current, dx, dy, frame.width, frame.height))
        gestureAt.current = Date.now()
      }
    }
    const onTouchEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) pinch = null
      if (event.touches.length === 0) drag = null
      else if (event.touches.length === 1 && zoomRef.current.scale > 1) drag = { x: event.touches[0].clientX, y: event.touches[0].clientY }
    }

    // The mouse moves a larger picture by dragging it.
    let mouse: { id: number; x: number; y: number; moved: number } | null = null
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || event.button !== 0 || zoomRef.current.scale <= 1) return
      const target = event.target as HTMLElement
      if (target.closest('button, input, [role="slider"], [role="menu"], a')) return
      mouse = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: 0 }
      stage.setPointerCapture?.(event.pointerId)
    }
    const onPointerMove = (event: PointerEvent) => {
      if (!mouse || event.pointerId !== mouse.id) return
      const frame = box()
      if (!frame) return
      const dx = event.clientX - mouse.x
      const dy = event.clientY - mouse.y
      mouse = { ...mouse, x: event.clientX, y: event.clientY, moved: mouse.moved + Math.hypot(dx, dy) }
      if (mouse.moved > 4) {
        apply(panBy(zoomRef.current, dx, dy, frame.width, frame.height))
        gestureAt.current = Date.now()
      }
    }
    const onPointerUp = (event: PointerEvent) => {
      if (mouse && event.pointerId === mouse.id) mouse = null
    }

    stage.addEventListener('wheel', onWheel, { passive: false })
    stage.addEventListener('touchstart', onTouchStart, { passive: true })
    stage.addEventListener('touchmove', onTouchMove, { passive: false })
    stage.addEventListener('touchend', onTouchEnd)
    stage.addEventListener('touchcancel', onTouchEnd)
    stage.addEventListener('pointerdown', onPointerDown)
    stage.addEventListener('pointermove', onPointerMove)
    stage.addEventListener('pointerup', onPointerUp)
    stage.addEventListener('pointercancel', onPointerUp)
    return () => {
      stage.removeEventListener('wheel', onWheel)
      stage.removeEventListener('touchstart', onTouchStart)
      stage.removeEventListener('touchmove', onTouchMove)
      stage.removeEventListener('touchend', onTouchEnd)
      stage.removeEventListener('touchcancel', onTouchEnd)
      stage.removeEventListener('pointerdown', onPointerDown)
      stage.removeEventListener('pointermove', onPointerMove)
      stage.removeEventListener('pointerup', onPointerUp)
      stage.removeEventListener('pointercancel', onPointerUp)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, apply])

  /** True right after a pinch or a drag: the tap or click that ends it should not play, pause or seek. */
  const justMoved = useCallback(() => Date.now() - gestureAt.current < 350, [])

  return { zoom, gliding, step, reset, justMoved }
}
