/**
 * The shapes of the lock, the settings and „Was ist neu“, for the pages themselves (1.3.2: „Lesen und Merkliste sollen
 * das neue Design bekommen … Herunterladen auch“). Three layers, each its own shape, with the page's sign in the middle.
 * They come in once (`shape-in`: `scale` and `opacity`, on the compositor) and then stand still — a page is looked at
 * for long, and a header that moves costs every frame (1.3.2: „langsamer … pass es an, damit es schneller ist“).
 */
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { ART_STEPS, shapePath, type ShapeName } from '../lib/shapes'

/** Asked here and not of `lib/snow.ts`: the lock draws these before anything that reads the stored settings may load. */
const lessMotion = (): boolean => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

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

/** Where the shapes of a field stand: from the right edge and the top or the bottom, in pixels; `from` hides one below that width. */
type FieldSpot = { size: number; right: number; top?: number; bottom?: number; turn: number; tint: string; from?: string }
const HEAD_FIELD: FieldSpot[] = [
  { size: 300, right: -96, top: -128, turn: 8, tint: 'bg-panel-mid' },
  { size: 168, right: 148, bottom: -96, turn: -12, tint: 'bg-panel-mid', from: 'hidden sm:block' },
  { size: 86, right: 292, top: -26, turn: 18, tint: 'bg-canvas', from: 'hidden lg:block' },
  { size: 58, right: 26, bottom: -16, turn: -8, tint: 'bg-panel-strong', from: 'hidden sm:block' },
]

/**
 * Large still shapes running out of the right edge of a tinted block (1.3.16: „das neue Design viel mehr … nicht nur in
 * einer Stelle, sondern überall“) — the head of every page wears its own three. Behind everything: the block needs
 * `relative isolate overflow-hidden`. All tints are ones text was measured on, so a line that reaches over a shape
 * stays readable (APCA: prose ≥ Lc 83, ink ≥ 72, muted ≥ 60 on all three).
 */
export function ShapeField({ shapes, spots = HEAD_FIELD }: { shapes: ShapeName[]; spots?: FieldSpot[] }) {
  return (
    <span aria-hidden data-shape-field className="pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[inherit]">
      {spots.map((spot, index) => (
        <span
          key={index}
          className={`shape-in absolute ${spot.tint} ${spot.from ?? ''}`}
          style={{
            width: spot.size,
            height: spot.size,
            right: spot.right,
            top: spot.top,
            bottom: spot.bottom,
            rotate: `${spot.turn}deg`,
            clipPath: shapePath(shapes[index % shapes.length]),
            animationDelay: `${index * 50}ms`,
          }}
        />
      ))}
    </span>
  )
}

/**
 * Something is on its way: one shape turning into the next while it turns (1.3.16). The only shape that moves by
 * itself, because here movement is the message. It comes in a moment late, so what is there at once never flashes it.
 */
export function ShapeLoader({ size = 40, className = '', tint = 'bg-ink' }: { size?: number; className?: string; /** On a stage the page's ink is not to be seen. */ tint?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const node = ref.current
    if (!node || lessMotion() || typeof node.animate !== 'function') return undefined
    const steps = [...ART_STEPS, ART_STEPS[0]]
    const running = node.animate(
      steps.map((name, index) => ({ clipPath: shapePath(name), rotate: `${index * 40}deg`, easing: 'cubic-bezier(0.3, 0, 0.1, 1)' })),
      { duration: 620 * (steps.length - 1), iterations: Infinity },
    )
    return () => running.cancel()
  }, [])
  return (
    <span aria-hidden data-shape-loader className={`loader-in inline-grid shrink-0 place-items-center ${className}`} style={{ width: size, height: size }}>
      <span ref={ref} className={`size-full ${tint}`} style={{ clipPath: shapePath('cookie9') }} />
    </span>
  )
}

/** The line that stands in the place of something loading: the turning shape and what is coming. */
export function Loading({ children, className = 'py-[28px]' }: { children: ReactNode; className?: string }) {
  return (
    <p role="status" className={`m-0 flex max-w-none items-center gap-[14px] text-small text-prose ${className}`}>
      <ShapeLoader size={34} />
      {children}
    </p>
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
    case 'ongoing':
      return 'burst'
    case 'hiatus':
      return 'cookie5'
    case 'upcoming':
      return 'cookie7'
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

/**
 * A shape with a sign that a hand touches (1.3.5, the start page: „im neuen Design … wie in den Einstellungen und
 * Lockscreen“): a squircle at rest; pointed at — the nearest `group` is the trigger — it slides into its own shape
 * on the spring and takes the ink, pressed it gives way. The same as a part of the settings (`PartMark`). Still
 * until touched, so a page of them costs nothing while it scrolls.
 */
export function TouchMark({
  shape,
  rest = 'squircle',
  size = 40,
  on = false,
  tint = 'bg-panel-mid',
  className = '',
  children,
}: {
  shape: ShapeName
  className?: string
  rest?: ShapeName
  size?: number
  /** Chosen: in ink and its own shape already. */
  on?: boolean
  /** The fill at rest; on a tinted tile the page's own colour keeps it seen. */
  tint?: string
  children: ReactNode
}) {
  return (
    <span aria-hidden className={`relative grid shrink-0 place-items-center ${className}`} style={{ width: size, height: size }}>
      <span
        className={`shape-morph absolute inset-0 [clip-path:var(--mark-rest)] group-hover:[clip-path:var(--mark-hover)] group-hover:scale-[1.06] group-focus-visible:[clip-path:var(--mark-hover)] group-active:scale-90 ${on ? 'bg-ink' : `${tint} group-hover:bg-ink group-focus-visible:bg-ink`}`}
        style={{ '--mark-rest': shapePath(on ? shape : rest), '--mark-hover': shapePath(shape) } as CSSProperties}
      />
      <span className={`relative grid place-items-center transition-[color,transform] duration-200 group-active:scale-90 ${on ? 'text-on-ink' : 'text-ink group-hover:text-on-ink group-focus-visible:text-on-ink'}`}>{children}</span>
    </span>
  )
}
