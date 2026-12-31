/** The scene on the footer's rule (1.3.18): a few figures in their own room at the end of the page, sized for its width. */
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { FesttagId } from '../../lib/festtage'
import { ground } from '../../lib/festScene'
import { FIGURE_RATIO, FigureArt } from './art'

export function FestGround({ id, moving }: { id: FesttagId; moving: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [seen, setSeen] = useState(false)
  useLayoutEffect(() => {
    const node = box.current
    if (!node) return undefined
    const measure = () => setWidth(node.clientWidth)
    measure()
    const size = new ResizeObserver(measure)
    size.observe(node)
    const sight = new IntersectionObserver(([entry]) => setSeen(entry.isIntersecting))
    sight.observe(node)
    return () => {
      size.disconnect()
      sight.disconnect()
    }
  }, [])
  const figures = useMemo(() => (width > 0 ? ground(id, width).figures : []), [id, width])
  const height = Math.max(60, ...figures.map((one) => one.w * (FIGURE_RATIO[one.kind] ?? 1)))
  return (
    // The footer keeps 36 px above its rule: the figures stand in that room and on the rule itself.
    <div className="shell pointer-events-none -mb-[36px] mt-[36px] select-none" aria-hidden data-fest-ground={id}>
      <div ref={box} className="fest relative w-full" data-moving={moving && seen ? '' : undefined} style={{ height }}>
        {figures.map((one, i) => (
          <span key={i} data-fest-figure={one.kind} className={`absolute bottom-0 flex items-end [&>svg]:block [&>svg]:w-full [&>svg]:overflow-visible ${one.kind === 'ghost-big' ? 'fest-float' : ''}`} style={{ left: one.x, width: one.w, ...(one.flip ? { transform: 'scaleX(-1)' } : {}) }}>
            <FigureArt kind={one.kind} />
          </span>
        ))}
      </div>
    </div>
  )
}
