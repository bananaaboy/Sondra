/**
 * The head of a page in the shapes (1.3.3 for Merkliste and „Lesen“; 1.3.7 for every other page: „auf allen
 * restlichen Seiten das neue Design übertragen“). One tinted block: the page's shapes with its sign, its name, one
 * sentence, at most a line of figures or formats, and the few actions at its right. It replaces the old heads — a
 * heading over a rule with a row of format chips — and the boxed feature cards beside the drop zone, which became
 * `Features`: a shape as the sign of each line, separated by air, no box.
 *
 * Small on purpose: every tool chunk imports it, so it must not pull in the Merkliste's parts.
 */
import type { ReactNode } from 'react'
import { PANELS } from './panelMeta'
import type { PanelId } from '../state/store'
import { ShapeArt, ShapeField, ShapeMark } from './ShapeArt'
import type { ShapeName } from '../lib/shapes'

export function PageHead({
  art,
  field,
  title,
  line,
  facts,
  formats,
  actions,
  live = false,
}: {
  art: ReactNode
  /** The shapes that run out of the block's right edge — the page's own (`PAGE_SHAPES`). */
  field?: ShapeName[]
  title: string
  line?: ReactNode
  facts?: { value: string; label: string }[]
  /** File formats the page reads or writes — values the machine knows, so in Courier, as one quiet line. */
  formats?: string[]
  actions?: ReactNode
  /** The line changes with what is shown (the week of the calendar): a screen reader hears it. */
  live?: boolean
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-[18px] gap-y-[14px] rounded-card bg-panel-soft px-[16px] py-[18px] relative isolate overflow-hidden sm:px-[24px] sm:py-[26px]" data-page-head>
      <ShapeField shapes={field ?? ['cookie9', 'squircle', 'flower', 'gem']} />
      {art}
      <div className="min-w-0 flex-1 basis-[220px]">
        <h2 className="display-md">{title}</h2>
        {line ? (
          <p className="m-0 mt-[2px] max-w-[68ch] text-body text-prose" aria-live={live ? 'polite' : undefined}>
            {line}
          </p>
        ) : null}
        {facts && facts.length > 0 ? (
          <p className="m-0 mt-[8px] flex max-w-none flex-wrap gap-x-[16px] gap-y-[2px] text-small text-prose" data-page-facts>
            {facts.map((fact) => (
              <span key={fact.label}>
                <span className="value font-semibold text-ink">{fact.value}</span> {fact.label}
              </span>
            ))}
          </p>
        ) : null}
        {formats && formats.length > 0 ? (
          <p className="value m-0 mt-[8px] text-small text-prose" data-page-formats>
            {formats.join(' · ')}
          </p>
        ) : null}
      </div>
      {actions ? <div className="flex w-full flex-wrap items-center gap-[8px] sm:w-auto">{actions}</div> : null}
    </div>
  )
}

/**
 * Each page's three shapes — outer, middle, inner — so no two neighbours in the tab row wear the same picture. The
 * tools of one group share their inner shape with the group's mark on the start page.
 */
const PAGE_SHAPES: Partial<Record<PanelId, [ShapeName, ShapeName, ShapeName]>> = {
  calendar: ['squircle', 'cookie7', 'gem'],
  gallery: ['clover', 'squircle', 'cookie9'],
  player: ['cookie9', 'gem', 'flower'],
  folder: ['squircle', 'cookie4', 'clover'],
  safe: ['cookie4', 'squircle', 'cookie9'],
  devices: ['cookie7', 'squircle', 'burst'],
  phone: ['gem', 'cookie9', 'squircle'],
  converter: ['flower', 'squircle', 'cookie4'],
  video: ['cookie5', 'squircle', 'cookie9'],
  images: ['cookie9', 'squircle', 'clover'],
  subtitles: ['squircle', 'gem', 'cookie9'],
  audio: ['cookie7', 'squircle', 'flower'],
  mix: ['gem', 'cookie5', 'flower'],
  stems: ['squircle', 'clover', 'flower'],
  normalize: ['cookie9', 'gem', 'flower'],
  sampler: ['clover', 'squircle', 'burst'],
  harmony: ['cookie5', 'gem', 'burst'],
  screen: ['gem', 'squircle', 'cookie4'],
  mic: ['flower', 'cookie5', 'cookie4'],
}

/** The field of a page's head: its own shapes, the first largest. */
export function pageField(panel: PanelId): ShapeName[] {
  const [outer, middle, inner] = PAGE_SHAPES[panel] ?? ['cookie9', 'squircle', 'flower']
  return [outer === 'squircle' ? inner : outer, middle, inner, outer]
}

/** The page's picture: its shapes with the sign it wears in the tab row (drawn in 16 units, set into 24). */
export function PageArt({ panel }: { panel: PanelId }) {
  const meta = PANELS.find((entry) => entry.id === panel)
  return (
    <ShapeArt
      shapes={PAGE_SHAPES[panel] ?? ['squircle', 'cookie7', 'flower']}
      glyph={meta ? <g transform="scale(1.5)" strokeWidth={1.35}>{meta.icon}</g> : undefined}
      onTint
      className="size-[68px] sm:size-[92px]"
    />
  )
}

/** The head of a tool: `PageHead` with the tool's own picture. */
export function ToolHead({ panel, ...rest }: { panel: PanelId } & Omit<Parameters<typeof PageHead>[0], 'art'>) {
  return <PageHead art={<PageArt panel={panel} />} field={pageField(panel)} {...rest} />
}

/** What a tool does, as calm lines beside the drop zone: a shape carries each line's sign; air, not boxes, between. */
export function Features({ children }: { children: ReactNode }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-[18px] p-0" data-features>
      {children}
    </ul>
  )
}

const FEATURE_SHAPES: ShapeName[] = ['cookie9', 'clover', 'flower', 'gem']

export function Feature({ icon, title, index = 0, children }: { icon: ReactNode; title: string; index?: number; children: ReactNode }) {
  return (
    <li className="flex max-w-none items-start gap-[14px]">
      <ShapeMark shape={FEATURE_SHAPES[index % FEATURE_SHAPES.length]} className="size-[46px] text-ink">
        {icon}
      </ShapeMark>
      <div className="min-w-0 flex-1 pt-[2px]">
        <h3 className="m-0 text-body font-semibold text-ink">{title}</h3>
        <p className="m-0 mt-[2px] text-small leading-[1.5] text-prose">{children}</p>
      </div>
    </li>
  )
}

/**
 * A place with nothing in it yet: its picture large, what belongs here, and the way to begin — instead of a sentence on
 * a bare tint (1.3.16).
 */
export function EmptyState({ shapes, glyph, title, children, actions }: { shapes: [ShapeName, ShapeName, ShapeName]; glyph?: ReactNode; title?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="relative isolate flex flex-col items-start gap-[18px] overflow-hidden rounded-card bg-panel-soft p-[22px] sm:flex-row sm:items-center sm:gap-[30px] sm:p-[34px]" data-empty-state>
      <ShapeField shapes={[shapes[1], shapes[2], shapes[0], shapes[1]]} />
      <ShapeArt shapes={shapes} glyph={glyph} onTint className="size-[96px] sm:size-[132px]" />
      <div className="flex min-w-0 max-w-[60ch] flex-col items-start gap-[8px]">
        {title ? <p className="m-0 text-subheading font-semibold text-ink">{title}</p> : null}
        <div className="flex flex-col gap-[14px] text-body leading-[1.5] text-prose">{children}</div>
        {actions ? <div className="mt-[8px] flex flex-wrap gap-[8px]">{actions}</div> : null}
      </div>
    </div>
  )
}

/** A heading inside a page, with its still shape in front (DESIGN.md, „Wo die Formen sonst stehen“). */
export function MarkedHeading({ shape = 'squircle', children, className = '' }: { shape?: ShapeName; children: ReactNode; className?: string }) {
  return (
    <h3 className={`m-0 flex items-center gap-[10px] text-subheading font-semibold text-ink ${className}`}>
      <ShapeMark shape={shape} />
      {children}
    </h3>
  )
}
