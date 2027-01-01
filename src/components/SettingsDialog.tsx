/**
 * „Einstellungen“ (1.2.23, „Einstellungen, wo nicht Tab sind … Google Drive, PIN und so weiter“; 1.3.1 neu gestaltet
 * „im Stil vom Lockscreen“): one window, opened from the gear in the header, the footer and `openSettings(part?)`.
 *
 * The parts are the lock's world: each has a shape of its own (`lib/shapes.ts`) that the picture at the top of the part
 * changes into (no turning), with the same spring as the PIN pad. At a desk the parts stand in a column on the left and the chosen one
 * fills the right; on a phone the window is a list of the parts, and a part opens in its place with „Zurück“.
 *
 * Darstellung (theme, Festtage, vibration and its demo), Google Drive, PIN-Schutz (where it holds: this device or all of
 * them), Geräte (this device and the others of the account, with their PIN state), Lesen (the reader on this device,
 * the presets of each kind per hand), Abspielen und Herunterladen, Über Sondra. What was a setting elsewhere writes the
 * same keys as there.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useDonationRoute } from '../lib/donate'
import { haptic } from '../lib/haptics'
import { later } from '../lib/later'
import { ART_STEPS, shapePath, type ShapeName } from '../lib/shapes'
import { lessMotion } from '../lib/snow'
import type { ThemeChoice } from '../lib/theme'
import { vaultSet } from '../lib/vault'
import { APP_VERSION } from '../lib/version'
import { previewYear } from '../lib/wrapped'
import { openWrapped } from './wrapped/WrappedHost'
import type { PartId } from './settings/pieces'
import { ErrorBoundary } from './ErrorBoundary'
import { Button } from './ui/primitives'

/**
 * Each part is fetched when it is opened (1.3.10, „es lädt alles gleichzeitig“): the window itself is the list, the
 * pictures and nothing else. With the window open the others follow in idle time, so changing parts waits for nothing.
 */
const LookPart = later(() => import('./settings/LookPart').then((code) => code.LookPart))
const DrivePart = later(() => import('./settings/DrivePart').then((code) => code.DrivePart))
const ProfileSettings = later(() => import('./Profiles').then((code) => code.ProfileSettings))
const PinSettings = later(() => import('./PinDialog').then((code) => code.PinSettings))
const DevicesPart = later(() => import('./settings/DevicesPart').then((code) => code.DevicesPart))
const ReadPart = later(() => import('./settings/ReadPart').then((code) => code.ReadPart))
const PlayPart = later(() => import('./settings/PlayPart').then((code) => code.PlayPart))
const StoragePart = later(() => import('./settings/StoragePart').then((code) => code.StoragePart))
const AboutPart = later(() => import('./settings/AboutPart').then((code) => code.AboutPart))
const DonatePart = later(() => import('./DonatePart').then((code) => code.DonatePart))
const PART_CODE = [LookPart, DrivePart, ProfileSettings, PinSettings, DevicesPart, ReadPart, PlayPart, StoragePart, AboutPart, DonatePart]

/** Said only when a part takes long enough to be noticed: a quick one just appears. */
function PartLoading() {
  const [late, setLate] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setLate(true), 350)
    return () => window.clearTimeout(timer)
  }, [])
  return (
    <p role="status" className="m-0 min-h-[160px] text-small text-prose">
      {late ? 'Lädt …' : null}
    </p>
  )
}

/* -- The parts and their shapes ------------------------------------------------------------------------------------ */

interface PartInfo {
  id: PartId
  title: string
  /** One line under the title in the list, and at the top of the part. */
  line: string
  shapes: [ShapeName, ShapeName, ShapeName]
  glyph: ReactNode
}

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

const PARTS: PartInfo[] = [
  {
    id: 'darstellung',
    title: 'Darstellung',
    line: 'Hell oder dunkel, Festtage, Vibration',
    shapes: ['flower', 'cookie9', 'circle'],
    glyph: <path d="M12 4v1.5M12 18.5V20M4 12h1.5M18.5 12H20M6.3 6.3l1 1M16.7 16.7l1 1M6.3 17.7l1-1M16.7 7.3l1-1M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z" {...stroke} />,
  },
  {
    id: 'drive',
    title: 'Google Drive',
    line: 'Abgleich zwischen Ihren Geräten',
    shapes: ['cookie7', 'squircle', 'cookie4'],
    glyph: <path d="M7 18h10.5a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.7-1.3A4 4 0 0 0 7 18z" {...stroke} />,
  },
  {
    id: 'profile',
    title: 'Profile',
    line: 'Was „Serien“ und „Lesen“ zeigen, je Profil',
    shapes: ['cookie9', 'circle', 'clover'],
    glyph: (
      <g {...stroke}>
        <circle cx="9" cy="9" r="3.2" />
        <path d="M3.8 19a5.2 5.2 0 0 1 10.4 0M15.5 6.2a3 3 0 0 1 0 5.6M17.5 14.5a4.8 4.8 0 0 1 2.7 4.5" />
      </g>
    ),
  },
  {
    id: 'pin',
    title: 'Sperre',
    line: 'Muster, PIN, Passwort, Biometrie — und was gesperrt ist',
    shapes: ['squircle', 'gem', 'cookie5'],
    glyph: (
      <g {...stroke}>
        <rect x="5" y="10.5" width="14" height="10" rx="3" />
        <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
      </g>
    ),
  },
  {
    id: 'geraete',
    title: 'Geräte',
    line: 'Dieses und Ihre anderen Geräte',
    shapes: ['clover', 'cookie9', 'squircle'],
    glyph: (
      <g {...stroke}>
        <rect x="3.5" y="5" width="12" height="9" rx="2" />
        <rect x="14" y="9" width="6.5" height="11" rx="1.8" />
        <path d="M6 18h6" />
      </g>
    ),
  },
  {
    id: 'lesen',
    title: 'Lesen',
    line: 'Der Leser und Vorgaben für Manga, Manhwa, Comic',
    shapes: ['burst', 'cookie4', 'gem'],
    glyph: <path d="M4 6.5c2.8-1 5.5-.8 8 1 2.5-1.8 5.2-2 8-1V18c-2.8-1-5.5-.8-8 1-2.5-1.8-5.2-2-8-1zM12 7.5V19" {...stroke} />,
  },
  {
    id: 'abspielen',
    title: 'Abspielen und Herunterladen',
    line: 'Fenster schliessen, Pausieren, Klang, Sitzung, Meldungen',
    shapes: ['cookie5', 'flower', 'circle'],
    glyph: <path d="M9 7.5v9l7.5-4.5z" {...stroke} />,
  },
  {
    id: 'speicher',
    title: 'Speicher',
    line: 'Was wie viel Platz braucht, und aufräumen',
    shapes: ['cookie4', 'clover', 'squircle'],
    glyph: (
      <g {...stroke}>
        <ellipse cx="12" cy="6.5" rx="6.5" ry="2.6" />
        <path d="M5.5 6.5v5.5c0 1.4 2.9 2.6 6.5 2.6s6.5-1.2 6.5-2.6V6.5M5.5 12v5.5c0 1.4 2.9 2.6 6.5 2.6s6.5-1.2 6.5-2.6V12" />
      </g>
    ),
  },
  {
    id: 'ueber',
    title: 'Über Sondra',
    line: `Fassung ${APP_VERSION}, Komplett-Sicherung, was neu ist`,
    shapes: ['gem', 'clover', 'cookie7'],
    glyph: <path d="M12 11v5.5M12 7.6v.2M12 3.8a8.2 8.2 0 1 0 0 16.4 8.2 8.2 0 0 0 0-16.4z" {...stroke} />,
  },
  {
    // Only listed where a way to donate exists (src/lib/donate.ts).
    id: 'spenden',
    title: 'Sondra unterstützen',
    line: 'Freiwillig — es schaltet nichts frei',
    shapes: ['clover', 'cookie9', 'flower'],
    glyph: <path d="M12 19.5s-7-4.3-7-9.4A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.1c0 5.1-7 9.4-7 9.4z" {...stroke} />,
  },
]

const partOf = (id: string | null | undefined): PartInfo | null => PARTS.find((part) => part.id === id) ?? null

/** A small shape with the part's sign: in ink and the part's own shape when chosen; pointed at, it takes that shape too. */
function PartMark({ part, on, size = 34 }: { part: PartInfo; on: boolean; size?: number }) {
  const rest = shapePath(on ? part.shapes[0] : 'squircle')
  return (
    <span aria-hidden className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <span
        className={`shape-morph absolute inset-0 [clip-path:var(--mark-rest)] group-hover:[clip-path:var(--mark-hover)] group-hover:scale-[1.06] group-active:scale-90 ${on ? 'bg-ink' : 'bg-panel-mid'}`}
        style={{ '--mark-rest': rest, '--mark-hover': shapePath(part.shapes[0]) } as CSSProperties}
      />
      <svg viewBox="0 0 24 24" width={size * 0.56} height={size * 0.56} className={`relative transition-transform duration-200 group-active:scale-90 ${on ? 'text-on-ink' : 'text-ink'}`}>
        {part.glyph}
      </svg>
    </span>
  )
}

/**
 * The picture at the top of a part: three shapes like the lock's, in the part's own (no turning: 1.3.1, „die
 * Drehanimation gefällt mir nicht“). It plays along instead: the layers lean towards the pointer, each by its depth;
 * pressed, they give way and spring back in the next shape; every choice made below gives it a beat.
 */
function PartArt({ part, size, beat, onTap }: { part: PartInfo; size: number; beat: number; onTap?: () => void }) {
  const box = useRef<HTMLSpanElement>(null)
  const [step, setStep] = useState(0)
  const [pressed, setPressed] = useState(false)
  const holding = useRef(false)
  const [bump, setBump] = useState(false)
  const seen = useRef(beat)
  // A choice below: a short swell, and the inner shape moves on.
  useEffect(() => {
    if (seen.current === beat) return undefined
    seen.current = beat
    setStep((value) => value + 1)
    setBump(true)
    const timer = window.setTimeout(() => setBump(false), 170)
    return () => window.clearTimeout(timer)
  }, [beat])
  // The pointer anywhere in the window: the layers lean towards it (not with reduced motion, not with a finger).
  useEffect(() => {
    const node = box.current
    const area = node?.closest('[data-settings]')
    if (!node || !area || lessMotion()) return undefined
    // At most once a frame, and only when the lean changed noticeably (1.3.2: every pointer event restyled the art).
    let frame = 0
    let at = { x: 0, y: 0 }
    let shown = { x: 0, y: 0 }
    // The pointer is only noted on each event; where the art stands is read once a frame, in the frame — reading it
    // in the event forced a layout right after the last lean was set (1.3.7).
    let pointer: { x: number; y: number } | null = null
    const apply = () => {
      frame = 0
      if (pointer) {
        const r = node.getBoundingClientRect()
        const clamp = (v: number) => Math.max(-1, Math.min(1, v))
        at = { x: clamp((pointer.x - (r.left + r.width / 2)) / 320), y: clamp((pointer.y - (r.top + r.height / 2)) / 320) }
      }
      if (Math.abs(at.x - shown.x) < 0.02 && Math.abs(at.y - shown.y) < 0.02) return
      shown = at
      node.style.setProperty('--lean-x', at.x.toFixed(2))
      node.style.setProperty('--lean-y', at.y.toFixed(2))
    }
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      pointer = { x: event.clientX, y: event.clientY }
      if (!frame) frame = requestAnimationFrame(apply)
    }
    const onLeave = () => {
      pointer = null
      at = { x: 0, y: 0 }
      if (!frame) frame = requestAnimationFrame(apply)
    }
    area.addEventListener('pointermove', onMove as EventListener)
    area.addEventListener('pointerleave', onLeave)
    return () => {
      cancelAnimationFrame(frame)
      area.removeEventListener('pointermove', onMove as EventListener)
      area.removeEventListener('pointerleave', onLeave)
    }
  }, [])
  const shapes: ShapeName[] = [part.shapes[0], step % 2 ? ART_STEPS[(step + 3) % ART_STEPS.length] : part.shapes[1], step ? ART_STEPS[step % ART_STEPS.length] : part.shapes[2]]
  const layers = [
    { scale: 1, depth: 3, tint: 'bg-panel-soft' },
    { scale: 0.72, depth: 7, tint: 'bg-panel-mid' },
    { scale: 0.46, depth: 12, tint: 'bg-ink' },
  ]
  const squeeze = pressed ? 0.88 : bump ? 1.08 : 1
  return (
    <span
      ref={box}
      aria-hidden
      data-part-art={step}
      className="relative grid shrink-0 cursor-pointer touch-manipulation select-none place-items-center"
      style={{ width: size, height: size, '--lean-x': '0', '--lean-y': '0' } as CSSProperties}
      onPointerDown={() => {
        holding.current = true
        setPressed(true)
        haptic('tap')
      }}
      onPointerUp={() => {
        if (!holding.current) return
        holding.current = false
        setPressed(false)
        setStep((value) => value + 1)
        onTap?.()
      }}
      onPointerLeave={() => {
        holding.current = false
        setPressed(false)
      }}
      onPointerCancel={() => {
        holding.current = false
        setPressed(false)
      }}
    >
      {layers.map((layer, index) => (
        <span
          key={index}
          className={`shape-morph absolute ${layer.tint}`}
          style={
            {
              width: size * layer.scale,
              height: size * layer.scale,
              clipPath: shapePath(shapes[index]),
              transform: `translate(calc(var(--lean-x) * ${layer.depth}px), calc(var(--lean-y) * ${layer.depth}px)) scale(${index === 0 ? squeeze : 1 + (squeeze - 1) * (1 + index * 0.4)})`,
              transitionDelay: `${index * 30}ms`,
            } as CSSProperties
          }
        />
      ))}
      <svg
        viewBox="0 0 24 24"
        width={size * 0.24}
        height={size * 0.24}
        className="relative text-on-ink transition-transform duration-300 ease-[var(--ease-spring)] motion-reduce:transition-none"
        style={{ transform: `translate(calc(var(--lean-x) * 14px), calc(var(--lean-y) * 14px)) scale(${squeeze})` }}
      >
        {part.glyph}
      </svg>
    </span>
  )
}

/* -- The window --------------------------------------------------------------------------------------------------- */

function useWide(): boolean {
  const query = '(min-width: 640px)'
  const [wide, setWide] = useState(() => (typeof matchMedia === 'function' ? matchMedia(query).matches : true))
  useEffect(() => {
    const list = matchMedia(query)
    const change = () => setWide(list.matches)
    list.addEventListener('change', change)
    return () => list.removeEventListener('change', change)
  }, [])
  return wide
}

export default function SettingsDialog({
  open,
  part: asked,
  onClose,
  themeChoice,
  onThemeChange,
}: {
  open: boolean
  part?: string | null
  onClose: () => void
  themeChoice: ThemeChoice
  onThemeChange: (choice: ThemeChoice) => void
}) {
  const wide = useWide()
  const donation = useDonationRoute()
  const parts = donation ? PARTS : PARTS.filter((entry) => entry.id !== 'spenden')
  const [chosen, setChosen] = useState<PartId | null>(null)
  /** Choices made in the shown part: its picture plays along. */
  const [beat, setBeat] = useState(0)
  const body = useRef<HTMLDivElement>(null)
  /** An early look, asked for in „Über Sondra“: waits for the PIN when one is set. */
  const [peek, setPeek] = useState(false)
  const taps = useRef<{ count: number; at: number }>({ count: 0, at: 0 })

  useEffect(() => {
    if (open) setChosen(partOf(asked)?.id ?? null)
    setPeek(false)
    taps.current = { count: 0, at: 0 }
  }, [open, asked])

  const lookEarly = () => {
    onClose()
    openWrapped(previewYear())
  }
  const tapAbout = () => {
    const now = performance.now()
    taps.current = { count: taps.current.at && now - taps.current.at < 1500 ? taps.current.count + 1 : 1, at: now }
    if (taps.current.count < 9) return
    taps.current = { count: 0, at: 0 }
    if (vaultSet()) setPeek(true)
    else lookEarly()
  }

  // The window stands: the other parts may come now, one after another, whenever nothing else is to do.
  useEffect(() => {
    if (!open) return undefined
    let stopped = false
    const rest = [...PART_CODE]
    const next = () => {
      if (stopped) return
      rest.shift()?.ahead()
      if (rest.length) soon()
    }
    const soon = () => void (typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(next, { timeout: 2000 }) : window.setTimeout(next, 200))
    const timer = window.setTimeout(soon, 500)
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [open])

  // At a desk one part is always shown; on a phone the list comes first.
  const current = chosen ?? (wide ? 'darstellung' : null)
  const part = partOf(current)

  const go = (id: PartId) => {
    if (id !== current) haptic('tick')
    setPeek(false)
    setChosen(id)
    body.current?.scrollTo?.({ top: 0 })
    body.current?.closest('dialog')?.querySelector('.overflow-y-auto')?.scrollTo?.({ top: 0 })
  }

  const content = (id: PartId) => {
    switch (id) {
      case 'darstellung':
        return <LookPart waiting={<PartLoading />} open={open} themeChoice={themeChoice} onThemeChange={onThemeChange} />
      case 'drive':
        return <DrivePart waiting={<PartLoading />} onLeave={onClose} />
      case 'profile':
        return <ProfileSettings waiting={<PartLoading />} />
      case 'pin':
        return <PinSettings waiting={<PartLoading />} open={open && current === 'pin'} />
      case 'geraete':
        return <DevicesPart waiting={<PartLoading />} go={go} onLeave={onClose} />
      case 'lesen':
        return <ReadPart waiting={<PartLoading />} />
      case 'abspielen':
        return <PlayPart waiting={<PartLoading />} open={open} />
      case 'speicher':
        return <StoragePart waiting={<PartLoading />} onLeave={onClose} />
      case 'ueber':
        return (
          <AboutPart
            waiting={<PartLoading />}
            open={open}
            peek={peek}
            onPeek={lookEarly}
            onPeekOff={() => setPeek(false)}
            onClose={onClose}
            onDonate={() => go('spenden')}
            donation={Boolean(donation)}
            onThemeChange={onThemeChange}
          />
        )
      case 'spenden':
        return <DonatePart waiting={<PartLoading />} route={donation} />
    }
  }

  const nav = (
    <nav aria-label="Teile der Einstellungen" className={wide ? 'sticky top-0 flex flex-col gap-[2px]' : 'rise-list flex flex-col gap-[2px]'}>
      {parts.map((entry) => {
        const on = entry.id === current
        return (
          <button
            key={entry.id}
            type="button"
            onClick={() => go(entry.id)}
            aria-current={on ? 'page' : undefined}
            data-settings-nav={entry.id}
            className={`press group flex items-center gap-[12px] rounded-card px-[10px] py-[8px] text-left transition-colors duration-200 ${on ? 'bg-panel-soft' : 'hover:bg-panel-soft/70'}`}
          >
            <PartMark part={entry} on={on} />
            <span className="flex min-w-0 flex-col">
              <span className={`text-small text-ink ${on ? 'font-semibold' : ''}`}>{entry.title}</span>
              {wide ? null : <span className="truncate text-small text-prose">{entry.line}</span>}
            </span>
            {wide ? null : (
              <svg viewBox="0 0 16 16" className="ml-auto size-[14px] shrink-0 text-prose" fill="none" aria-hidden>
                <path d="M6 3.5L10.5 8 6 12.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </button>
        )
      })}
    </nav>
  )

  const shown = part ? (
    <section key={part.id} aria-labelledby={`einstellungen-${part.id}`} className="part-in flex min-w-0 flex-col gap-[18px]" data-settings-part={part.id}>
      {wide ? null : (
        <button type="button" onClick={() => setChosen(null)} className="press flex items-center gap-[6px] self-start rounded-nav py-[4px] text-small text-ink" data-settings-back>
          <svg viewBox="0 0 16 16" className="size-[14px]" fill="none" aria-hidden>
            <path d="M10 3.5L5.5 8l4.5 4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Alle Einstellungen
        </button>
      )}
      <header className="flex items-center gap-[16px]">
        <PartArt part={part} size={wide ? 76 : 60} beat={beat} onTap={part.id === 'ueber' ? tapAbout : undefined} />
        <div className="flex min-w-0 flex-col gap-[2px]">
          <h3 id={`einstellungen-${part.id}`} className="m-0 text-[20px] font-semibold leading-tight text-ink">
            {part.title}
          </h3>
          <p className="m-0 text-small text-prose">{part.line}</p>
        </div>
      </header>
      <div
        className="flex min-w-0 flex-col gap-[18px]"
        onClickCapture={(event) => {
          // Every choice made in a part gives its picture a beat.
          if ((event.target as HTMLElement).closest('button, input, [role="radio"], [role="switch"]')) setBeat((value) => value + 1)
        }}
      >
        <ErrorBoundary
          panel={part.id}
          fallback={(_, again) => (
            <div className="flex flex-wrap items-center gap-[12px]">
              <p role="alert" className="m-0 text-small text-ink">
                ! Dieser Teil liess sich nicht laden.
              </p>
              <Button size="sm" variant="quiet" onClick={again}>
                Erneut versuchen
              </Button>
            </div>
          )}
        >
          {content(part.id)}
        </ErrorBoundary>
      </div>
    </section>
  ) : null

  return (
      <div ref={body} className="pb-[max(0px,var(--edge-bottom))]" data-settings>
        {/* The same tree in both layouts: a phone turned sideways in the middle of a new PIN lost what was typed. */}
        <div className={wide ? 'grid min-h-[min(520px,70vh)] grid-cols-[220px_minmax(0,1fr)] items-start gap-[28px]' : undefined}>
          {wide || !shown ? nav : null}
          {shown}
        </div>
      </div>
  )
}