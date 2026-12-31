/**
 * A part that opens and closes under its own button (1.3.18). It unfolds to its height and folds up again before it is
 * taken away, so what stands below moves along instead of jumping. The one place where a height moves: what is below has
 * to make room, and no transform does that. `<details>` does the same by itself (`theme.css`).
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { calm } from '../lib/motion'

export function Fold({ open, children, className = '' }: { open: boolean; children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [there, setThere] = useState(open)
  const was = useRef(open)
  // Closing, it still shows what it held.
  const held = useRef(children)
  if (open) held.current = children
  if (open && !there) setThere(true)

  useLayoutEffect(() => {
    const node = box.current
    if (was.current === open) return undefined
    was.current = open
    if (!node || calm() || typeof node.animate !== 'function') {
      if (!open) setThere(false)
      return undefined
    }
    const tall = node.scrollHeight
    // From wherever it is just now: pressed twice in a row it turns around.
    const now = node.getAnimations().length ? node.getBoundingClientRect().height : open ? 0 : tall
    for (const running of node.getAnimations()) running.cancel()
    node.style.overflow = 'clip'
    const move = node.animate(
      [
        { height: `${now}px`, opacity: open ? 0 : 1 },
        { height: `${open ? tall : 0}px`, opacity: open ? 1 : 0 },
      ],
      { duration: open ? 260 : 180, easing: open ? 'cubic-bezier(0.16, 1, 0.3, 1)' : 'cubic-bezier(0.4, 0, 0.6, 1)', fill: open ? 'none' : 'forwards' },
    )
    move.onfinish = () => {
      node.style.overflow = ''
      if (!open) setThere(false)
    }
    return undefined
  }, [open, there])

  if (!there && !open) return null
  return (
    <div ref={box} className={className} inert={!open} aria-hidden={open ? undefined : true}>
      {held.current}
    </div>
  )
}
