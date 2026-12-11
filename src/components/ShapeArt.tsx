/**
 * The shapes of the lock, the settings and „Was ist neu“, for the pages themselves (1.3.2: „Lesen und Merkliste sollen
 * das neue Design bekommen … Herunterladen auch“). Three layers, each its own shape, with the page's sign in the middle.
 * They come in once (`shape-in`: `scale` and `opacity`, on the compositor) and then stand still — a page is looked at
 * for long, and a header that moves costs every frame (1.3.2: „langsamer … pass es an, damit es schneller ist“).
 */
import type { CSSProperties, ReactNode } from 'react'
import { shapePath, type ShapeName } from '../lib/shapes'

const LAYERS = [
  { scale: 1, turn: 10, tint: 'bg-panel-soft' },
  { scale: 0.72, turn: -14, tint: 'bg-panel-mid' },
  { scale: 0.46, turn: 22, tint: 'bg-ink' },
]

/** The picture at the top of a page. The size comes from the class (`size-[…]`), so it can change with the width. */
export function ShapeArt({ shapes, glyph, className = 'size-[56px] sm:size-[72px]', onTint = false }: { shapes: [ShapeName, ShapeName, ShapeName]; glyph?: ReactNode; className?: string; /** On a tinted block the outer shape takes the page's colour, else it would vanish into the tint. */ onTint?: boolean }) {
  return (
    <span aria-hidden data-shape-art className={`relative grid shrink-0 place-items-center ${className}`}>
      {LAYERS.map((layer, index) => (
        <span
          key={index}
          className="shape-in absolute"
          style={
            {
              width: `${layer.scale * 100}%`,
              height: `${layer.scale * 100}%`,
              clipPath: shapePath(shapes[index]),
              rotate: `${layer.turn}deg`,
              animationDelay: `${index * 60}ms`,
            } as CSSProperties
          }
        >
          <span className={`absolute inset-0 ${onTint && index === 0 ? 'bg-canvas' : layer.tint}`} />
        </span>
      ))}
      {glyph ? (
        <svg viewBox="0 0 24 24" className="relative size-[26%] text-on-ink" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          {glyph}
        </svg>
      ) : null}
    </span>
  )
}

/** One still shape — before a heading, on a status, in a row. */
export function ShapeMark({ shape, tint = 'bg-panel-mid', className = 'size-[14px]', children }: { shape: ShapeName; tint?: string; className?: string; children?: ReactNode }) {
  return (
    <span aria-hidden className={`relative inline-grid shrink-0 place-items-center ${className}`}>
      <span className={`absolute inset-0 ${tint}`} style={{ clipPath: shapePath(shape) }} />
      {children ? <span className="relative grid place-items-center">{children}</span> : null}
    </span>
  )
}

/** The signs of the pages, drawn in a 24-unit box like the settings' parts. */
export const PAGE_GLYPHS = {
  merkliste: <path d="M7 4.5h10a1 1 0 0 1 1 1V20l-6-3.6L6 20V5.5a1 1 0 0 1 1-1z" />,
  lesen: <path d="M4 6.5c2.8-1 5.5-.8 8 1 2.5-1.8 5.2-2 8-1V18c-2.8-1-5.5-.8-8 1-2.5-1.8-5.2-2-8-1zM12 7.5V19" />,
  herunterladen: <path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14" />,
} as const

/** Each state of a series has its shape, the same in the Merkliste and in „Lesen“. */
export function stateShape(state: string): ShapeName {
  switch (state) {
    case 'watching':
    case 'reading':
      return 'cookie9'
    case 'later':
      return 'squircle'
    case 'paused':
      return 'clover'
    case 'done':
      return 'flower'
    case 'dropped':
      return 'gem'
    default:
      return 'circle'
  }
}
