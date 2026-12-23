/**
 * The start screen: a way in, films and series, and every tool as a tile.
 *
 * Rebuilt on 28.10.2026 after „sie ist sehr cluttered“: two boxes, a
 * privacy badge, three illustrated cards and forty-five tiles of the same
 * weight in one block — 4 300 px on a phone, where the app also advertised
 * the Windows app. Now, following DESIGN.md („Das ruhige Blatt“):
 * 1. The way in: one tinted block — headline, one sentence, „Datei
 *    auswählen“; the whole block takes a dropped file.
 * 2. Films and series: the Merkliste (with what comes next), the player, the
 *    folder and the downloader — on a phone the reason to open Sondra.
 * 3. The tools in their groups, each under its heading, two rows of each
 *    and the rest one click on; a group pill shows one group whole, the
 *    search looks through everything.
 *
 * In the language of the lock and the settings since 15.12.2026 (1.3.5: „die
 * Startseite bitte auch im neuen Design … wie in den Einstellungen und
 * Lockscreen“): the way in has the lock's picture of three shapes, which leans
 * towards the pointer and takes other shapes when a file is dragged over it;
 * every tile carries its sign in a shape that slides into its own when touched
 * (`TouchMark`), the groups their shape before the heading. Still until
 * touched — nothing on this page moves on its own.
 */

import { later } from '../lib/later'
import { WrappedBanner } from './wrapped/WrappedHost'
import { useMerkView } from '../lib/profiles'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode, RefObject } from 'react'
import { haptic } from '../lib/haptics'
import { lessMotion } from '../lib/snow'
import { ART_STEPS, shapePath, type ShapeName } from '../lib/shapes'
import { ShapeMark, TouchMark } from './ShapeArt'
import { Mark } from './AppShell'
import { useShallow } from 'zustand/shallow'

import { useFilePicker, useIngestFiles, useProjectPicker } from '../hooks/useIngest'
import { GROUP_LABEL, START_FILTERS as FILTERS, actionsFor, searchActions, startGroups, type ToolAction, type ToolGroup } from '../lib/actions'
import { itemsOn, todayYmd, useCalendar } from '../lib/calendar'
import { formatBytes, formatDuration } from '../lib/format'
import { requestOpenSeries } from '../lib/merkliste'
import { stagger } from '../lib/motion'
import { saveProjectFile } from '../lib/project'
import { KIND_LABEL, useActiveAsset, useSession, type PanelId } from '../state/store'
import { SondraProjectIcon } from './AssetList'
import { ProjectToDriveButton } from './GoogleDrive'
import { positionLabel, watchingNow } from '../lib/merkRows'
import { ACTION_ICONS, PANELS, ToolIcon } from './panelMeta'
import { ArrowRight, Button } from './ui/primitives'
import { useVault } from '../lib/useVault'

/** Counts what was seen and read this week, so it comes after the first picture of the page. */
const WeekGoal = later(() => import('./WeekGoal').then((code) => code.WeekGoal))

/* -------------------------------------------------------------------------- */

/** A tile borrows the icon of the tool it opens, unless it has its own below. */
const ICONS: Record<PanelId, ReactNode> = Object.fromEntries(
  PANELS.map((panel) => [panel.id, panel.icon]),
) as Record<PanelId, ReactNode>

const iconFor = (action: ToolAction): ReactNode => ACTION_ICONS[action.id] ?? ICONS[action.panel]

/** Each group of tools has its shape: before its heading, and the one its tiles slide into. */
const GROUP_SHAPE: Record<ToolGroup, ShapeName> = {
  holen: 'cookie4',
  ton: 'flower',
  video: 'cookie9',
  bild: 'clover',
  musik: 'burst',
}

/**
 * One tool, as a tile.
 *
 * A tint gives the tile its edge, the radius makes it an object you can press
 * rather than a cell of a table. The icon sits beside the label instead of
 * stacked above it: a column of icon, label, hint made thirty tiles thirty
 * little posters. The tint is the pale one (`panel-soft`) since 28.10.2026 —
 * forty tiles on `panel-mid` made the page one green wall — and the hint
 * stops after two lines.
 *
 * The hint is `prose`, not `muted`: on a tint `muted` measured APCA Lc 59.3
 * in the dark theme against a floor of 60.
 */
function Tool({
  action,
  dimmed,
  index,
  onClick,
}: {
  action: ToolAction
  dimmed: boolean
  /** Place in its group: the tiles of a group arrive one after another. */
  index: number
  onClick: () => void
}) {
  return (
    <button
      id={`v-${action.id}`}
      type="button"
      onClick={onClick}
      style={stagger(index, 24)}
      className="rise press group hover-still flex scroll-mt-[120px] flex-col gap-[8px] rounded-card bg-panel-soft p-[12px] text-left transition-colors duration-[var(--dur-fast)] hover:bg-panel-mid sm:p-[14px]"
      data-tool={action.id}
    >
      <span className="flex items-center gap-[10px]">
        {/* A tool that needs a kind of file the session does not hold says so
            through its sign only; fading the whole tile cost legibility. The
            sign's shape slides into its group's when the tile is touched. */}
        {dimmed ? (
          <span aria-hidden className="relative grid size-[32px] shrink-0 place-items-center text-faint">
            <span className="absolute inset-0 bg-canvas" style={{ clipPath: shapePath('squircle') }} />
            <span className="relative">
              <ToolIcon>{iconFor(action)}</ToolIcon>
            </span>
          </span>
        ) : (
          <TouchMark shape={GROUP_SHAPE[action.group]} size={32} tint="bg-canvas">
            <ToolIcon>{iconFor(action)}</ToolIcon>
          </TouchMark>
        )}
        <span className="text-small font-semibold leading-[1.25] text-ink">{action.label}</span>
      </span>
      <span className="line-clamp-2 text-small leading-[1.4] text-prose">{action.hint}</span>
    </button>
  )
}

function Grid({ children }: { children: ReactNode }) {
  // More desk means more tiles visible at once, not wider ones.
  return <div className="grid grid-cols-2 gap-[10px] sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">{children}</div>
}

/** How many tiles stand in a row of `Grid` at this width — two rows of a group are shown. */
function useColumns(): number {
  const read = () =>
    typeof window === 'undefined'
      ? 5
      : window.matchMedia('(min-width: 1536px)').matches
        ? 6
        : window.matchMedia('(min-width: 1280px)').matches
        ? 5
        : window.matchMedia('(min-width: 1024px)').matches
          ? 4
          : window.matchMedia('(min-width: 640px)').matches
            ? 3
            : 2
  const [columns, setColumns] = useState(read)
  useEffect(() => {
    const queries = ['(min-width: 640px)', '(min-width: 1024px)', '(min-width: 1280px)', '(min-width: 1536px)'].map((q) => window.matchMedia(q))
    const update = () => setColumns(read())
    queries.forEach((query) => query.addEventListener('change', update))
    return () => queries.forEach((query) => query.removeEventListener('change', update))
  }, [])
  return columns
}

/* -- the way in ------------------------------------------------------------- */

function UploadTrayIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" aria-hidden>
      <path
        d="M12 15.5V4.5M7.5 9L12 4.5 16.5 9M4.5 15v3a2 2 0 002 2h11a2 2 0 002-2v-3"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** The three kinds of file Sondra works on, as small shapes around the picture. */
const SATELLITES: { shape: ShapeName; at: CSSProperties; depth: number; glyph: ReactNode; size: string }[] = [
  {
    shape: 'gem',
    at: { left: '2%', top: '8%' },
    depth: 22,
    size: 'size-[22%]',
    glyph: <path d="M9.5 17.5V6.5l9-2v11M9.5 17.5a2.3 2.3 0 1 1-4.6 0 2.3 2.3 0 0 1 4.6 0zM18.5 15.5a2.3 2.3 0 1 1-4.6 0 2.3 2.3 0 0 1 4.6 0z" />,
  },
  {
    shape: 'cookie5',
    at: { right: '0%', top: '30%' },
    depth: 28,
    size: 'size-[19%]',
    glyph: <path d="M9 7.5v9l7.5-4.5z" />,
  },
  {
    shape: 'clover',
    at: { left: '10%', bottom: '2%' },
    depth: 18,
    size: 'size-[20%]',
    glyph: <path d="M4.5 17.5l4.5-5 3.5 3.5 2.5-2.5 4.5 4M5.5 5.5h13a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1zM15 9.5h.1" />,
  },
]

/**
 * The picture of the way in: the lock's three shapes with Sondra's mark, and the three kinds of file around them
 * (1.3.5). It leans towards the pointer anywhere over the block — each layer by its depth, at most once a frame;
 * pressed it gives way and comes back in the next shapes; a file dragged over the block turns it into the shapes
 * that say „let go“. Nothing moves on its own: no pointer, no motion.
 */
function WayInArt({ area, hot, small = false }: { area: RefObject<HTMLElement | null>; hot: boolean; small?: boolean }) {
  const box = useRef<HTMLSpanElement>(null)
  const [step, setStep] = useState(0)
  const [pressed, setPressed] = useState(false)
  useEffect(() => {
    const node = box.current
    const field = area.current
    if (!node || !field || lessMotion()) return undefined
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
        at = { x: clamp((pointer.x - (r.left + r.width / 2)) / 420), y: clamp((pointer.y - (r.top + r.height / 2)) / 420) }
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
    field.addEventListener('pointermove', onMove)
    field.addEventListener('pointerleave', onLeave)
    return () => {
      cancelAnimationFrame(frame)
      field.removeEventListener('pointermove', onMove)
      field.removeEventListener('pointerleave', onLeave)
    }
  }, [area])
  const shapes: ShapeName[] = hot
    ? ['flower', 'burst', 'cookie4']
    : [ART_STEPS[(step + 1) % ART_STEPS.length], ART_STEPS[(step + 5) % ART_STEPS.length], ART_STEPS[step % ART_STEPS.length]]
  const squeeze = pressed ? 0.9 : hot ? 1.06 : 1
  const layers = [
    { scale: 1, depth: 4, tint: 'bg-canvas', turn: 8 },
    { scale: 0.7, depth: 9, tint: 'bg-panel-mid', turn: -12 },
    { scale: 0.44, depth: 15, tint: 'bg-ink', turn: 18 },
  ]
  return (
    <span
      ref={box}
      aria-hidden
      data-start-art={hot ? 'hot' : step}
      className="relative grid aspect-square w-full max-w-[340px] cursor-pointer touch-manipulation select-none place-items-center justify-self-center"
      style={{ '--lean-x': '0', '--lean-y': '0' } as CSSProperties}
      onPointerDown={() => {
        setPressed(true)
        haptic('tap')
      }}
      onPointerUp={() => {
        if (!pressed) return
        setPressed(false)
        setStep((value) => value + 1)
      }}
      onPointerLeave={() => setPressed(false)}
      onPointerCancel={() => setPressed(false)}
    >
      {layers.map((layer, index) => (
        <span
          key={index}
          className="shape-in absolute"
          style={{ width: `${layer.scale * 100}%`, height: `${layer.scale * 100}%`, animationDelay: `${index * 70}ms` }}
        >
          <span
            className={`shape-morph absolute inset-0 ${layer.tint}`}
            style={{
              clipPath: shapePath(shapes[index]),
              rotate: `${layer.turn}deg`,
              transform: `translate(calc(var(--lean-x) * ${layer.depth}px), calc(var(--lean-y) * ${layer.depth}px)) scale(${index === 0 ? squeeze : 1 + (squeeze - 1) * (1 + index * 0.4)})`,
              transitionDelay: `${index * 30}ms`,
            }}
          />
        </span>
      ))}
      <span
        className="relative w-[17%] text-on-ink transition-transform duration-300 ease-[var(--ease-spring)] motion-reduce:transition-none"
        style={{ transform: `translate(calc(var(--lean-x) * 18px), calc(var(--lean-y) * 18px)) scale(${squeeze})` }}
      >
        <Mark className="h-auto w-full" />
      </span>
      {(small ? [] : SATELLITES).map((satellite, index) => (
        <span
          key={satellite.shape}
          className={`shape-in absolute grid place-items-center ${satellite.size}`}
          style={{ ...satellite.at, animationDelay: `${240 + index * 80}ms` }}
        >
          <span
            className="grid size-full place-items-center transition-transform duration-500 ease-[var(--ease-spring)] motion-reduce:transition-none"
            style={{ transform: `translate(calc(var(--lean-x) * ${satellite.depth}px), calc(var(--lean-y) * ${satellite.depth}px)) scale(${hot ? 1.12 : 1})` }}
          >
            <span className="shape-morph absolute inset-0 bg-panel-mid" style={{ clipPath: shapePath(hot ? 'squircle' : satellite.shape) }} />
            <svg viewBox="0 0 24 24" className="relative size-[46%] text-ink" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
              {satellite.glyph}
            </svg>
          </span>
        </span>
      ))}
    </span>
  )
}

/**
 * Without a file: one block that says what Sondra does and opens a file —
 * and takes one dropped on it anywhere. Before, a headline box with a
 * „100 % lokal & privat“ badge stood beside a dashed drop box with three
 * buttons: two blocks and a badge for one step.
 */
function WayIn({
  onOpen,
  onOpenProject,
  busy,
  projectBusy,
}: {
  onOpen: () => void
  onOpenProject: () => void
  busy: boolean
  projectBusy: boolean
}) {
  const setPanel = useSession((state) => state.setPanel)
  const { ingest } = useIngestFiles()
  const [dragging, setDragging] = useState(false)
  const block = useRef<HTMLElement>(null)

  return (
    <section
      ref={block}
      aria-label="Datei öffnen"
      data-start-way
      onDragEnter={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.stopPropagation()
        setDragging(true)
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.stopPropagation()
        event.dataTransfer.dropEffect = 'copy'
        if (!dragging) setDragging(true)
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
        setDragging(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        event.stopPropagation()
        setDragging(false)
        if (event.dataTransfer.files.length) void ingest(event.dataTransfer.files, 'hierher gezogen')
      }}
      className={`grid grid-cols-[minmax(0,1fr)] items-center gap-[20px] overflow-hidden rounded-card p-[20px] transition-colors duration-[var(--dur-fast)] sm:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)] sm:p-[28px] lg:gap-[48px] lg:py-[36px] xl:px-[48px] ${
        dragging ? 'bg-panel-mid ring-2 ring-inset ring-ink' : 'bg-panel-soft'
      }`}
    >
      <div className="flex min-w-0 flex-col gap-[18px]">
        <div className="flex flex-col gap-[10px]">
          {/* On a phone the picture stands small beside the heading; the block keeps its height. */}
          <div className="flex items-center gap-[14px]">
            <span className="w-[76px] shrink-0 sm:hidden">
              <WayInArt area={block} hot={dragging} small />
            </span>
            <h2 className="display-md sm:display-lg max-w-[14em]">{dragging ? 'Loslassen zum Öffnen' : 'Ton, Video und Bilder bearbeiten'}</h2>
          </div>
          <p className="text-body leading-[1.55] text-prose">
            Schneiden, umwandeln, Untertitel, Lautstärke — gerechnet wird auf Ihrem Gerät, keine Datei wird hochgeladen.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-[8px]">
          <Button onClick={onOpen} disabled={busy} className="font-semibold">
            <UploadTrayIcon />
            {busy ? 'Wird gelesen…' : 'Datei auswählen'}
          </Button>
          <Button variant="quiet" onClick={() => setPanel('downloader')}>
            Von Adresse laden
          </Button>
        </div>
        <p className="flex flex-wrap items-center gap-x-[6px] text-small text-prose">
          <span className="hidden sm:inline">oder hierher ziehen ·</span>
          <button
            type="button"
            onClick={onOpenProject}
            disabled={projectBusy}
            className="press inline-flex items-center gap-[5px] text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink disabled:opacity-40"
            title=".sondra Projektdatei laden"
          >
            <SondraProjectIcon />
            {projectBusy ? 'Lädt…' : 'Projekt laden'}
          </button>
        </p>
      </div>
      {/* The picture says what the block is for before a word is read. */}
      <span className="hidden w-full justify-self-center sm:grid">
        <WayInArt area={block} hot={dragging} />
      </span>
    </section>
  )
}

/* -- films, series and manga --------------------------------------------- */

/** The sign of each of the six, and the shape it slides into — the same family as the parts of the settings. */
type MediaId = 'merkliste' | 'reader' | 'player' | 'folder' | 'downloader' | 'calendar'
const MEDIA_SIGNS: Record<MediaId, { shape: ShapeName; rest: ShapeName; outer: ShapeName; glyph: ReactNode }> = {
  merkliste: { shape: 'cookie9', rest: 'clover', outer: 'cookie7', glyph: <path d="M7 4.5h10a1 1 0 0 1 1 1V20l-6-3.6L6 20V5.5a1 1 0 0 1 1-1z" /> },
  reader: { shape: 'burst', rest: 'cookie4', outer: 'gem', glyph: <path d="M4 6.5c2.8-1 5.5-.8 8 1 2.5-1.8 5.2-2 8-1V18c-2.8-1-5.5-.8-8 1-2.5-1.8-5.2-2-8-1zM12 7.5V19" /> },
  player: { shape: 'flower', rest: 'cookie9', outer: 'cookie5', glyph: <path d="M9 7.5v9l7.5-4.5z" /> },
  folder: { shape: 'clover', rest: 'gem', outer: 'cookie9', glyph: <path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" /> },
  downloader: { shape: 'cookie4', rest: 'flower', outer: 'burst', glyph: <path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14" /> },
  calendar: { shape: 'gem', rest: 'cookie5', outer: 'clover', glyph: <path d="M5.5 6h13a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM4.5 10h15M8.5 4v4M15.5 4v4" /> },
}

/**
 * The picture of a tile: three shapes like the head of a part in the settings, the sign in the ink core. Touched
 * (the tile is the `group`), the layers give way on the spring — the outer turns one way, the middle the other, the
 * core slides into the tile's own shape. Still until then.
 */
function TileArt({ sign }: { sign: { shape: ShapeName; rest: ShapeName; outer: ShapeName; glyph: ReactNode } }) {
  return (
    <span aria-hidden className="relative grid size-[72px] shrink-0 place-items-center sm:size-[84px]">
      <span
        className="shape-morph absolute inset-0 rotate-[8deg] bg-canvas group-hover:rotate-[-6deg] group-hover:scale-[1.06]"
        style={{ clipPath: shapePath(sign.outer) }}
      />
      <span
        className="shape-morph absolute size-[72%] rotate-[-12deg] bg-panel-mid group-hover:rotate-[16deg] group-hover:scale-[1.05]"
        style={{ clipPath: shapePath(sign.rest), transitionDelay: '30ms' }}
      />
      <span
        className="shape-morph absolute size-[44%] bg-ink [clip-path:var(--core-rest)] group-hover:scale-[1.1] group-hover:[clip-path:var(--core-hover)] group-active:scale-90"
        style={{ '--core-rest': shapePath('squircle'), '--core-hover': shapePath(sign.shape), transitionDelay: '60ms' } as CSSProperties}
      />
      <svg viewBox="0 0 24 24" className="relative size-[22%] text-on-ink transition-transform duration-300 ease-[var(--ease-spring)] group-hover:scale-110 motion-reduce:transition-none" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        {sign.glyph}
      </svg>
    </span>
  )
}

/**
 * What Sondra is opened for besides a file: the Merkliste (with what comes
 * next), reading, the player, the folder, the downloader and the calendar —
 * each a tile with its own picture since 2.12.2026, so the row is found by
 * eye before it is read. On a phone, the reason Sondra is opened.
 */
function MediaTiles() {
  const setPanel = useSession((state) => state.setPanel)
  const list = useMerkView()
  const { hidden, closed } = useVault()
  const shut = 'Gesperrt — antippen zum Entsperren'
  const next = watchingNow(list)[0]
  const events = useCalendar((state) => state.events)
  const todays = itemsOn(todayYmd(), events, list)
  const calendarLine = hidden ? 'Gesperrt' : todays.length
    ? `Heute: ${todays[0].time ? `${todays[0].time} ` : ''}${todays[0].title}${todays.length > 1 ? ` und ${todays.length - 1} weitere` : ''}`
    : 'Sendetage und eigene Termine'
  const tiles: { id: MediaId & PanelId; label: string; line: string }[] = [
    {
      id: 'merkliste',
      label: 'Merkliste',
      line: hidden
        ? shut
        : next
        ? `Weiter: ${next.title} · ${positionLabel(next.season, next.episode)}`
        : list.length
          ? `${list.length} ${list.length === 1 ? 'Eintrag' : 'Einträge'}`
          : 'Serien und Filme, mit Staffeln und Stand',
    },
    { id: 'reader', label: 'Lesen', line: hidden ? shut : 'Manga, Manhwa und Comics aus Ihrem Ordner' },
    { id: 'player', label: 'Abspielen', line: closed.has('player') ? shut : 'Filme und Musik, mit Untertiteln' },
    { id: 'folder', label: 'Ordner', line: closed.has('folder') ? shut : 'Folgen auf dem Gerät oder in Drive' },
    { id: 'downloader', label: 'Herunterladen', line: 'Von einer Adresse holen' },
    { id: 'calendar', label: 'Kalender', line: calendarLine },
  ]
  return (
    <section aria-labelledby="start-filme" className="flex flex-col gap-[12px]">
      <h2 id="start-filme" className="flex items-center gap-[10px] text-subheading text-ink">
        <ShapeMark shape="cookie9" tint="bg-ink" className="size-[15px]" />
        Filme, Serien und Manga
      </h2>
      <div className="grid grid-cols-2 gap-[10px] sm:grid-cols-3 xl:grid-cols-6">
        {tiles.map((tile, index) => {
          const sign = MEDIA_SIGNS[tile.id]
          return (
            <button
              key={tile.id}
              type="button"
              data-start-tile={tile.id}
              onClick={() => {
                // „Weiter: …“ goes on where you stopped: straight to that series.
                if (tile.id === 'merkliste' && next) requestOpenSeries(next.id)
                setPanel(tile.id)
              }}
              style={stagger(index)}
              className="rise press group hover-still relative flex min-w-0 flex-col gap-[12px] rounded-card bg-panel-soft p-[14px] text-left transition-colors duration-[var(--dur-fast)] hover:bg-panel-mid sm:p-[16px]"
            >
              <span className="relative flex items-start justify-between gap-[8px]">
                <TileArt sign={sign} />
                <span className="mt-[4px] text-prose opacity-0 transition-[opacity,transform] duration-[var(--dur-fast)] group-hover:translate-x-[2px] group-hover:opacity-100 group-focus-visible:opacity-100">
                  <ArrowRight />
                </span>
              </span>
              <span className="relative flex min-w-0 flex-col gap-[2px]">
                <span className="text-body font-semibold leading-[1.25] text-ink">{tile.label}</span>
                <span className="line-clamp-2 text-small leading-[1.4] text-prose" title={tile.line}>
                  {tile.line}
                </span>
              </span>
            </button>
          )
        })}
      </div>
      {hidden ? null : <WeekGoal waiting={<div aria-hidden className="h-[22px]" />} />}
    </section>
  )
}

/** With a file: what it is, and the tools that fit it. */
function FileCard({ onOpen, onOpenProject }: { onOpen: () => void; onOpenProject: () => void }) {
  const active = useActiveAsset()
  const setPanel = useSession((state) => state.setPanel)
  if (!active) return null
  // The first four that fit, in the order the list is kept in — the common
  // jobs come first there.
  const fits = actionsFor(active.kind).slice(0, 4)

  return (
    <div className="flex flex-col gap-[12px] rounded-card bg-panel-soft p-[16px] sm:p-[20px]">
      <p className="text-small text-prose">Weiter mit</p>
      {fits.length > 0 ? (
        <div className="grid gap-[8px] sm:grid-cols-2">
          {fits.map((action) => (
            <button
              key={action.id}
              type="button"
              onClick={() => setPanel(action.panel)}
              className="press group hover-still flex items-center justify-between gap-[8px] rounded-card bg-canvas px-[10px] py-[8px] text-left text-small font-medium text-ink hover:bg-panel-mid"
            >
              <span className="flex min-w-0 items-center gap-[10px]">
                <TouchMark shape={GROUP_SHAPE[action.group]} size={32}>
                  <ToolIcon>{iconFor(action)}</ToolIcon>
                </TouchMark>
                <span className="truncate">{action.label}</span>
              </span>
              <ArrowRight />
            </button>
          ))}
        </div>
      ) : (
        <p className="text-small text-prose">
          Für {KIND_LABEL[active.kind]}-Dateien gibt es hier noch kein Werkzeug. Speichern geht
          über das Dateimenü oben.
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-[10px]">
        <button
          type="button"
          onClick={onOpen}
          className="press text-small text-ink underline underline-offset-[3px] hover:no-underline"
        >
          Andere Datei öffnen
        </button>
        <div className="flex flex-wrap items-center gap-[6px]">
          <button
            type="button"
            onClick={onOpenProject}
            className="press inline-flex items-center gap-[6px] rounded-nav bg-raised px-[10px] py-[5px] text-small font-medium text-ink ring-1 ring-inset ring-line hover:ring-ink"
            title=".sondra Projektdatei laden"
          >
            <SondraProjectIcon />
            <span>Projekt laden</span>
          </button>
          <button
            type="button"
            onClick={() => void saveProjectFile()}
            className="press inline-flex items-center gap-[6px] rounded-nav bg-raised px-[10px] py-[5px] text-small font-medium text-ink ring-1 ring-inset ring-line hover:ring-ink"
            title="Speichert alle Sitzungsdateien und Werkzeugeinstellungen als .sondra Projektdatei"
          >
            <SondraProjectIcon />
            <span>Projekt speichern (.sondra)</span>
          </button>
          <ProjectToDriveButton className="press inline-flex items-center gap-[6px] rounded-nav bg-raised px-[10px] py-[5px] text-small font-medium text-ink ring-1 ring-inset ring-line hover:ring-ink" />
        </div>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */

export function Home() {
  const setPanel = useSession((state) => state.setPanel)
  const active = useActiveAsset()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<ToolGroup | 'alle'>('alle')
  const [unfolded, setUnfolded] = useState<Set<ToolGroup>>(() => new Set())
  const picker = useFilePicker('geöffnet')
  const projectPicker = useProjectPicker()
  const columns = useColumns()

  const searching = query.trim().length > 0

  // Each group in its order: the common jobs first.
  const groups = useMemo(() => startGroups(), [])
  const matches = useMemo(() => (searching ? searchActions(query) : []), [query, searching])

  // Through `useShallow` and a `useMemo`, not `new Set(...)` inside the
  // selector: a fresh Set on every read is a fresh identity on every read,
  // which zustand turns into a render loop.
  const kinds = useSession(useShallow((state) => state.assets.map((asset) => asset.kind)))
  const have = useMemo(() => new Set(kinds), [kinds])
  const dimmed = (action: ToolAction) =>
    have.size > 0 && action.kinds.length > 0 && !action.kinds.some((kind) => have.has(kind))

  const tile = (action: ToolAction, index: number) => (
    <Tool key={action.id} action={action} dimmed={dimmed(action)} index={index} onClick={() => setPanel(action.panel)} />
  )

  return (
    <div className="flex flex-col gap-[28px] sm:gap-[36px]">
      {picker.input}
      {projectPicker.input}

      {/* -- the way in ----------------------------------------------------- */}
      {active ? (
        <section className="grid items-center gap-[24px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-[48px]">
          <div className="flex min-w-0 flex-col gap-[8px]">
            <h2 className="display-md">Was soll mit der Datei passieren?</h2>
            <p className="value truncate text-body text-ink">{active.name}</p>
            <p className="text-small text-muted">
              {KIND_LABEL[active.kind]} · <span className="value">{formatBytes(active.sizeBytes)}</span>
              {active.durationSeconds ? (
                <>
                  {' '}· <span className="value">{formatDuration(active.durationSeconds)}</span>
                </>
              ) : null}
            </p>
          </div>
          <FileCard onOpen={picker.open} onOpenProject={projectPicker.open} />
        </section>
      ) : (
        <WayIn onOpen={picker.open} onOpenProject={projectPicker.open} busy={picker.busy} projectBusy={projectPicker.busy} />
      )}

      {active ? null : <WrappedBanner />}

      {active ? null : <MediaTiles />}

      {/* -- the tools ------------------------------------------------------ */}
      <section aria-labelledby="start-werkzeuge" className="flex flex-col gap-[16px]">
        <div className="flex flex-col gap-[12px] border-b border-line pb-[14px] md:flex-row md:items-center md:justify-between">
          <h2 id="start-werkzeuge" className="flex items-center gap-[10px] text-subheading text-ink">
            <ShapeMark shape="clover" tint="bg-ink" className="size-[15px]" />
            Werkzeuge
          </h2>
          <div className="flex flex-col-reverse gap-[10px] md:flex-row md:items-center">
            <div
              role="radiogroup"
              aria-label="Werkzeuge nach Gruppe"
              className={`flex flex-wrap gap-[6px] transition-opacity duration-[var(--dur-fast)] ${searching ? 'opacity-40' : ''}`}
            >
              {(['alle', ...FILTERS] as const).map((group) => {
                const on = !searching && filter === group
                return (
                  <button
                    key={group}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => {
                      setQuery('')
                      setFilter(group)
                    }}
                    className={`press flex items-center gap-[7px] rounded-pill px-[12px] py-[6px] text-small transition-colors duration-[var(--dur-fast)] ${
                      on ? 'bg-ink font-semibold text-on-ink' : 'bg-panel-soft text-ink hover:bg-panel-mid'
                    }`}
                  >
                    {group === 'alle' ? null : <ShapeMark shape={GROUP_SHAPE[group]} tint={on ? 'bg-on-ink' : 'bg-ink'} className="size-[10px]" />}
                    {group === 'alle' ? 'Alle' : GROUP_LABEL[group]}
                  </button>
                )
              })}
            </div>

            <label className="relative flex w-full items-center md:w-[260px]">
              <svg
                viewBox="0 0 16 16"
                aria-hidden
                className="pointer-events-none absolute left-[14px] h-4 w-4 text-muted"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              >
                <circle cx="7" cy="7" r="4.5" />
                <path d="M10.4 10.4L14 14" />
              </svg>
              <input
                type="search"
                data-own-focus
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Werkzeug suchen…"
                aria-label="Werkzeuge durchsuchen, zum Beispiel „mp3 aus video“ oder „tonart“"
                className="w-full rounded-pill border-0 bg-raised py-[8px] pl-[38px] pr-[16px] text-small text-ink outline-none ring-1 ring-inset ring-line transition-colors duration-[var(--dur-fast)] placeholder:text-muted hover:ring-rule focus:ring-2 focus:ring-ink [&::-webkit-search-cancel-button]:hidden"
              />
            </label>
          </div>
        </div>

        {searching ? (
          matches.length === 0 ? (
            <p className="text-small text-prose">
              Nichts gefunden für <span className="value text-ink">{query}</span>. Versuchen Sie es mit einem Format („mp3“,
              „webp“, „gif“) oder mit dem, was herauskommen soll.
            </p>
          ) : (
            <Grid>{matches.map(tile)}</Grid>
          )
        ) : (
          groups
            .filter(({ group }) => filter === 'alle' || filter === group)
            .map(({ group, actions }) => {
              // Two rows of each group; a chosen group, or one opened, whole.
              const whole = filter === group || unfolded.has(group)
              const shown = whole ? actions : actions.slice(0, columns * 2)
              const rest = actions.length - shown.length
              return (
                <section key={group} aria-labelledby={`start-${group}`} className="flex flex-col gap-[10px]">
                  <h3 id={`start-${group}`} className="flex items-center gap-[8px] text-body font-semibold text-ink">
                    <ShapeMark shape={GROUP_SHAPE[group]} tint="bg-ink" className="size-[12px]" />
                    {GROUP_LABEL[group]}
                    <span className="value text-small font-normal text-prose">{actions.length}</span>
                  </h3>
                  <Grid>{shown.map(tile)}</Grid>
                  {rest > 0 ? (
                    <button
                      type="button"
                      onClick={() => setUnfolded((current) => new Set(current).add(group))}
                      className="press self-start text-small text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
                    >
                      {rest === 1 ? 'Noch ein Werkzeug' : `Noch ${rest} Werkzeuge`} für {GROUP_LABEL[group]}
                    </button>
                  ) : null}
                </section>
              )
            })
        )}
      </section>
    </div>
  )
}
