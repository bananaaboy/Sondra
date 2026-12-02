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
 */

import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useShallow } from 'zustand/shallow'

import { useFilePicker, useIngestFiles, useProjectPicker } from '../hooks/useIngest'
import { GROUP_LABEL, START_FILTERS as FILTERS, actionsFor, searchActions, startGroups, type ToolAction, type ToolGroup } from '../lib/actions'
import { itemsOn, todayYmd, useCalendar } from '../lib/calendar'
import { formatBytes, formatDuration } from '../lib/format'
import { requestOpenSeries, seasonsOf, useMerkliste, type SavedLinkItem } from '../lib/merkliste'
import { stagger } from '../lib/motion'
import { saveProjectFile } from '../lib/project'
import { KIND_LABEL, useActiveAsset, useSession, type PanelId } from '../state/store'
import { SondraProjectIcon } from './AssetList'
import { CoverImage } from './CoverImage'
import { HeroArt, SCENES, type SceneId } from './StartArt'
import { ProjectToDriveButton } from './GoogleDrive'
import { positionLabel } from './panels/merklisteShared'
import { ACTION_ICONS, PANELS, ToolIcon } from './panelMeta'
import { ArrowRight, Button } from './ui/primitives'

/* -------------------------------------------------------------------------- */

/** A tile borrows the icon of the tool it opens, unless it has its own below. */
const ICONS: Record<PanelId, ReactNode> = Object.fromEntries(
  PANELS.map((panel) => [panel.id, panel.icon]),
) as Record<PanelId, ReactNode>

const iconFor = (action: ToolAction): ReactNode => ACTION_ICONS[action.id] ?? ICONS[action.panel]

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
      className="rise press group flex scroll-mt-[120px] flex-col gap-[6px] rounded-card bg-panel-soft p-[12px] text-left ring-1 ring-inset ring-line transition-colors duration-[var(--dur-fast)] hover:bg-panel-mid sm:p-[14px]"
    >
      <span className="flex items-center gap-[8px]">
        {/* A tool that needs a kind of file the session does not hold says so
            through its icon only; fading the whole tile cost legibility. The
            icon's own small field takes the ink when the tile is pointed at. */}
        <span
          className={`grid h-[26px] w-[26px] shrink-0 place-items-center rounded-nav bg-raised transition-[background-color,color,transform] duration-[var(--dur-fast)] ease-[var(--ease-settle)] ${
            dimmed ? 'text-faint' : 'text-ink group-hover:scale-[1.08] group-hover:bg-ink group-hover:text-on-ink'
          }`}
        >
          <ToolIcon>{iconFor(action)}</ToolIcon>
        </span>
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

  return (
    <section
      aria-label="Datei öffnen"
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
      className={`grid grid-cols-[minmax(0,1fr)] items-center gap-[24px] overflow-hidden rounded-card p-[20px] transition-colors duration-[var(--dur-fast)] sm:p-[28px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-[48px] lg:py-[40px] xl:px-[48px] ${
        dragging ? 'bg-panel-mid ring-2 ring-inset ring-ink' : 'bg-panel-soft ring-1 ring-inset ring-line'
      }`}
    >
      <div className="flex min-w-0 flex-col gap-[18px]">
        <div className="flex flex-col gap-[10px]">
          <h2 className="display-md sm:display-lg max-w-[14em]">{dragging ? 'Loslassen zum Öffnen' : 'Ton, Video und Bilder bearbeiten'}</h2>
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
      {/* The picture says what the block is for before a word is read; a
          phone keeps its height for the things below. */}
      <HeroArt className="rise hidden h-auto w-full max-w-[620px] justify-self-center sm:block lg:justify-self-end" />
    </section>
  )
}

/* -- keep watching ---------------------------------------------------------- */

/** How far into its season a series is: the bar under each tile. */
function seasonShare(item: SavedLinkItem): number | null {
  const season = seasonsOf(item).find((entry) => entry.number === item.season)
  if (!season?.episodes) return null
  return Math.min(1, season.watched.length / season.episodes)
}

/**
 * The series being watched, the last ones first, each as one tile that goes
 * on where it stopped: for anyone who comes back for an episode, one click
 * to the series instead of a tool to find among forty. Since 2.12.2026 the
 * poster is large enough to recognise and a bar says how far the season is.
 */
function ContinueTiles() {
  const setPanel = useSession((state) => state.setPanel)
  const list = useMerkliste()
  const watching = useMemo(
    () =>
      list
        .filter((item) => (item.status ?? 'watching') === 'watching' && item.episode !== null)
        .sort((a, b) => (b.lastOpenedAt ?? b.updatedAt) - (a.lastOpenedAt ?? a.updatedAt))
        .slice(0, 3),
    [list],
  )
  const [broken, setBroken] = useState<Set<string>>(new Set())
  if (watching.length === 0) return null
  return (
    <section aria-labelledby="start-weiter" className="flex flex-col gap-[12px]">
      <h2 id="start-weiter" className="text-subheading text-ink">
        Heute weiterschauen
      </h2>
      <div className="grid grid-cols-1 gap-[10px] sm:grid-cols-2 lg:grid-cols-3">
        {watching.map((item, index) => {
          const picture = item.cover ?? seasonsOf(item).find((season) => season.cover)?.cover
          const shown = picture && !broken.has(picture) ? picture : null
          const share = seasonShare(item)
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                requestOpenSeries(item.id)
                setPanel('merkliste')
              }}
              style={stagger(index)}
              className="rise press group flex min-w-0 items-stretch gap-[16px] rounded-card bg-panel-soft p-[12px] text-left ring-1 ring-inset ring-line transition-colors duration-[var(--dur-fast)] hover:bg-panel-mid"
            >
              <span className="relative block aspect-[2/3] w-[72px] shrink-0 overflow-hidden rounded-nav bg-panel-mid sm:w-[84px]">
                {shown ? (
                  <CoverImage src={shown} frame={item.coverFrame} onError={() => setBroken((current) => new Set(current).add(shown))} />
                ) : (
                  <span className="absolute inset-0 grid place-items-center p-[6px] text-center text-micro font-semibold leading-[1.2] text-ink">
                    {item.title}
                  </span>
                )}
              </span>
              <span className="flex min-w-0 flex-1 flex-col justify-center gap-[4px]">
                <span className="truncate text-body font-semibold text-ink">{item.title}</span>
                <span className="text-small text-prose">{positionLabel(item.season, item.episode)}</span>
                {share !== null ? (
                  <span className="mt-[4px] block h-[4px] w-full overflow-hidden rounded-pill bg-panel-strong">
                    <span className="block h-full rounded-pill bg-ink" style={{ width: `${Math.round(share * 100)}%` }} />
                  </span>
                ) : null}
                <span className="mt-[6px] inline-flex items-center gap-[6px] text-small font-semibold text-ink">
                  Weiter
                  <span className="transition-transform duration-[var(--dur-fast)] group-hover:translate-x-[3px]">
                    <ArrowRight />
                  </span>
                </span>
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

/* -- films, series and manga --------------------------------------------- */

/**
 * What Sondra is opened for besides a file: the Merkliste (with what comes
 * next), reading, the player, the folder, the downloader and the calendar —
 * each a tile with its own picture since 2.12.2026, so the row is found by
 * eye before it is read. On a phone, the reason Sondra is opened.
 */
function MediaTiles() {
  const setPanel = useSession((state) => state.setPanel)
  const list = useMerkliste()
  const watching = list
    .filter((item) => (item.status ?? 'watching') === 'watching')
    .sort((a, b) => (b.lastOpenedAt ?? b.updatedAt) - (a.lastOpenedAt ?? a.updatedAt))
  const next = watching[0]
  const events = useCalendar((state) => state.events)
  const todays = itemsOn(todayYmd(), events, list)
  const calendarLine = todays.length
    ? `Heute: ${todays[0].time ? `${todays[0].time} ` : ''}${todays[0].title}${todays.length > 1 ? ` und ${todays.length - 1} weitere` : ''}`
    : 'Sendetage und eigene Termine'
  const tiles: { id: SceneId & PanelId; label: string; line: string }[] = [
    {
      id: 'merkliste',
      label: 'Merkliste',
      line: next
        ? `Weiter: ${next.title} · ${positionLabel(next.season, next.episode)}`
        : list.length
          ? `${list.length} ${list.length === 1 ? 'Eintrag' : 'Einträge'}`
          : 'Serien und Filme, mit Staffeln und Stand',
    },
    { id: 'reader', label: 'Lesen', line: 'Manga, Manhwa und Comics aus Ihrem Ordner' },
    { id: 'player', label: 'Abspielen', line: 'Filme und Musik, mit Untertiteln' },
    { id: 'folder', label: 'Ordner', line: 'Folgen auf dem Gerät oder in Drive' },
    { id: 'downloader', label: 'Herunterladen', line: 'Von einer Adresse holen' },
    { id: 'calendar', label: 'Kalender', line: calendarLine },
  ]
  return (
    <section aria-labelledby="start-filme" className="flex flex-col gap-[12px]">
      <h2 id="start-filme" className="text-subheading text-ink">
        Filme, Serien und Manga
      </h2>
      <div className="grid grid-cols-2 gap-[10px] sm:grid-cols-3 xl:grid-cols-6">
        {tiles.map((tile, index) => {
          const Picture = SCENES[tile.id]
          return (
            <button
              key={tile.id}
              type="button"
              onClick={() => setPanel(tile.id)}
              style={stagger(index)}
              className="rise press group flex min-w-0 flex-col gap-[10px] rounded-card bg-panel-soft p-[10px] text-left ring-1 ring-inset ring-line transition-[box-shadow,background-color] duration-[var(--dur-fast)] hover:ring-rule sm:p-[12px]"
            >
              <span className="block aspect-[16/9] w-full overflow-hidden transition-transform duration-[var(--dur-base)] ease-[var(--ease-settle)] group-hover:scale-[1.04]">
                <Picture />
              </span>
              <span className="flex min-w-0 flex-col gap-[2px] px-[4px] pb-[2px]">
                <span className="flex items-center gap-[6px] text-body font-semibold leading-[1.25] text-ink">
                  {tile.label}
                  <span className="opacity-0 transition-[opacity,transform] duration-[var(--dur-fast)] group-hover:translate-x-[2px] group-hover:opacity-100">
                    <ArrowRight />
                  </span>
                </span>
                <span className="line-clamp-2 text-small leading-[1.4] text-prose" title={tile.line}>
                  {tile.line}
                </span>
              </span>
            </button>
          )
        })}
      </div>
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
    <div className="flex flex-col gap-[12px] rounded-card bg-panel-soft p-[16px] ring-1 ring-inset ring-line sm:p-[20px]">
      <p className="text-small text-prose">Weiter mit</p>
      {fits.length > 0 ? (
        <div className="grid gap-[8px] sm:grid-cols-2">
          {fits.map((action) => (
            <button
              key={action.id}
              type="button"
              onClick={() => setPanel(action.panel)}
              className="press flex items-center justify-between gap-[8px] rounded-nav bg-raised px-[14px] py-[12px] text-left text-small font-medium text-ink ring-1 ring-inset ring-line hover:ring-ink"
            >
              <span className="flex min-w-0 items-center gap-[8px]">
                <ToolIcon>{iconFor(action)}</ToolIcon>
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

      {active ? null : <ContinueTiles />}

      {active ? null : <MediaTiles />}

      {/* -- the tools ------------------------------------------------------ */}
      <section aria-labelledby="start-werkzeuge" className="flex flex-col gap-[16px]">
        <div className="flex flex-col gap-[12px] border-b border-line pb-[14px] md:flex-row md:items-center md:justify-between">
          <h2 id="start-werkzeuge" className="text-subheading text-ink">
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
                    className={`press rounded-pill px-[12px] py-[6px] text-small font-medium transition-colors duration-[var(--dur-fast)] ${
                      on ? 'bg-ink font-semibold text-on-ink' : 'bg-panel-soft text-prose ring-1 ring-inset ring-line hover:bg-panel-mid hover:text-ink'
                    }`}
                  >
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
                  <h3 id={`start-${group}`} className="flex items-baseline gap-[8px] text-body font-semibold text-ink">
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
