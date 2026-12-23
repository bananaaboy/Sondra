/**
 * The series in „Lesen“: its tile in the library, its page with the chapter
 * list, and what can be set for it (name, kind, how it is read, cover).
 *
 * Covers are drawn like the Merkliste's (`CoverImage`: at the device's own
 * pixels, from halvings — an `<img>` shrunk by the browser in one step looked
 * over-sharpened), with the part and the shape chosen in `CoverField`.
 */

import { archivedBy, REASON_TEXT, useArchiveRules } from '../../../lib/archive'
import { chapterAdded, chapterWhen, useChapterDates } from '../../../lib/chapterDates'
import { useCoversShown } from '../../../lib/profiles'
import { useEffect, useRef, useState } from 'react'

import {
  chapterLabel,
  isFinished,
  markChapters,
  nextChapter,
  openChapter,
  readStands,
  seriesKey,
  standKey,
  unreadCount,
  type Chapter,
  type MangaRoot,
  type ReadStand,
  type Series,
  isBook,
  partsOf,
} from '../../../lib/manga'
import {
  activeBookmarks,
  clearSeriesReader,
  displayName,
  kindOf,
  KIND_LABEL,
  readsOwnWay,
  parseTags,
  READ_STATUS_OPTIONS,
  readerFor,
  removeSeriesBookmark,
  setSeriesPrefs,
  setSeriesReader,
  statusFor,
  useSeriesPrefs,
  type ReadStatus,
  type SeriesKind,
  type SeriesPrefs,
} from '../../../lib/mangaSeries'
import { haptic } from '../../../lib/haptics'
import { readerHand } from '../../../lib/readerDevice'
import type { TileFormat } from '../../../lib/merkliste'
import { SaveLesen, SaveLesenLine } from './SaveLesen'
import { CoverWithFormat, Group, ratioOf } from '../../CoverField'
import { CoverImage } from '../../CoverImage'
import { ShapeMark, stateShape } from '../../ShapeArt'
import { ChoiceRow } from '../../editor/EditorShell'
import { Button, Select, TextInput } from '../../ui/primitives'
import { ContinueCard, Figures, KachelFrame, MenuItem, MoreMenu, NamePoster, ProgressBar, Rating, SeriesStage, SortHead, Stars, MoreRows, useGrowingRows } from '../../MerkParts'
import { Dialog, RowMark } from '../../ui/primitives'
import { whenLabel } from '../merklisteShared'
import { linkKey, pushComickMeta, useComick } from '../../../lib/comick'
import { cover, coverNow } from '../../../lib/mangaCache'
import { SeriesTracking } from './ComickTracking'
import { LockItem } from '../../VaultGate'

/**
 * Covers are made a few at a time, and only for tiles that are on the screen. From Drive nearly all of it is waiting
 * for the answer, so five wait together (1.3.9: three, with a pause of 60 ms between them).
 */
const COVERS_TOGETHER = 5
let coverRunning = 0
const coversWaiting: (() => void)[] = []
async function limited<T>(job: () => Promise<T>): Promise<T> {
  // Whoever ends hands its place on, so nobody slips in between.
  if (coverRunning >= COVERS_TOGETHER) await new Promise<void>((resolve) => coversWaiting.push(resolve))
  else coverRunning += 1
  try {
    return await job()
  } finally {
    const next = coversWaiting.shift()
    if (next) next()
    else coverRunning -= 1
  }
}

/**
 * The picture a series shows: one chosen for it, else the folder's own
 * `cover.jpg`, else the first page of its first chapter — fetched when the
 * tile comes near the screen.
 */
export function useCover(root: MangaRoot, series: Series, prefs: SeriesPrefs): [React.RefObject<HTMLElement | null>, string | null, string | null] {
  const holder = useRef<HTMLElement>(null)
  // The place, the series and the file the picture comes from: the same picture from the same file is made once.
  const source = series.cover ?? series.chapters[0]?.path ?? ''
  const key = `${root.id ?? root.name}|${source}`
  const [auto, setAuto] = useState<string | null>(() => coverNow(key))
  useEffect(() => {
    const node = holder.current
    if (prefs.cover || !source) return
    const ready = coverNow(key)
    if (ready) {
      setAuto(ready)
      return
    }
    if (!node) return
    let live = true
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        observer.disconnect()
        // Kept small on the device after the first time; only a first one reads the file (a few at a time).
        cover(key, () => limited(async () => (series.cover ? root.blob(series.cover) : (await openChapter(root, series.chapters[0])).load(0))))
          .then((url) => {
            if (live && url) setAuto(url)
          })
          .catch(() => {
            // No picture: the tile keeps its plain face.
          })
      },
      { rootMargin: '600px' },
    )
    observer.observe(node)
    return () => {
      live = false
      observer.disconnect()
    }
  }, [root, series, prefs.cover, key, source])
  return [holder, prefs.cover ?? auto, auto]
}

/** A small picture of a series for lists („Neue Kapitel“): the same cover as its tile, made when it comes near the screen. */
export function SeriesThumb({ root, series, className = 'w-[46px]' }: { root: MangaRoot; series: Series; className?: string }) {
  const prefs = useSeriesPrefs((state) => state.map[seriesKey(series.title)]) ?? {}
  const [holder, cover] = useCover(root, series, prefs)
  const [broken, setBroken] = useState<string | null>(null)
  const shown = useCoversShown() && cover && cover !== broken ? cover : null
  return (
    <span ref={holder as React.RefObject<HTMLSpanElement>} aria-hidden className={`relative block shrink-0 overflow-hidden rounded-[8px] ${shown ? 'bg-stage' : 'bg-panel-mid'} ${className}`} style={{ aspectRatio: '5 / 7' }}>
      {shown ? <CoverImage src={shown} frame={prefs.coverFrame} onError={() => setBroken(shown)} /> : <span className="absolute inset-0 flex items-center justify-center text-small font-semibold text-prose">{displayName(series.title, prefs).slice(0, 1)}</span>}
    </span>
  )
}

/** The tile's shape: manga volumes (5:7) unless the series is set to a poster. */
const formatOf = (prefs: SeriesPrefs): TileFormat => prefs.format ?? 'manga'

export function SeriesTile({
  root,
  series,
  stands,
  onOpen,
  onMark,
  dense = false,
}: {
  root: MangaRoot
  series: Series
  stands: Record<string, ReadStand>
  onOpen: () => void
  onMark: (chapter: Chapter) => void
  /** 1.3.4 „Kompakt“: the cover, the name, where one stands and the bar — no source line, no hover text. */
  dense?: boolean
}) {
  const prefs = useSeriesPrefs((state) => state.map[seriesKey(series.title)]) ?? {}
  const [holder, cover] = useCover(root, series, prefs)
  const [broken, setBroken] = useState<string | null>(null)
  const poster = useCoversShown() && cover && cover !== broken ? cover : null
  const next = nextChapter(series, stands)
  const nextIndex = next ? series.chapters.indexOf(next) : 0
  const stand = next ? stands[standKey(series.title, next.title)] : undefined
  const unread = unreadCount(series, stands)
  const read = series.chapters.length - unread
  const nextLabel = next ? chapterLabel(next, nextIndex).label : ''
  const name = displayName(series.title, prefs)
  const fraction = series.chapters.length ? read / series.chapters.length : 0
  const done = unread === 0
  const stateLine = done ? 'Alles gelesen' : stand && !isFinished(stand) ? `${nextLabel}, Seite ${stand.page + 1}` : nextLabel
  return (
    <div className={`group flex min-w-0 flex-col rounded-card text-left outline-none ${dense ? 'gap-[6px]' : 'gap-[10px]'}`}>
      <button
        ref={holder as React.RefObject<HTMLButtonElement>}
        type="button"
        onClick={onOpen}
        aria-label={`${name}: ${stateLine}, ${read} von ${series.chapters.length} gelesen`}
        className={`press relative block w-full overflow-hidden rounded-card text-left group-focus-within:ring-2 group-focus-within:ring-ink group-focus-within:ring-offset-2 group-focus-within:ring-offset-canvas ${poster ? 'bg-stage' : 'bg-panel-mid'}`}
        style={{ aspectRatio: ratioOf(formatOf(prefs)) }}
      >
        {poster ? (
          <CoverImage src={poster} frame={prefs.coverFrame} onError={() => setBroken(poster)} />
        ) : (
          <span className="absolute inset-0 transition-opacity duration-[var(--dur-base)] group-hover:opacity-0 group-focus-visible:opacity-0">
            <NamePoster title={name} />
          </span>
        )}
        {prefs.rating ? (
          <span className="absolute right-[8px] top-[8px] z-10 flex items-center gap-[3px] rounded-pill bg-stage/90 px-[6px] py-[2px] text-micro font-semibold text-stage-ink ring-1 ring-inset ring-white/15">
            <span className="text-stage-accent">★</span>
            <span>{prefs.rating}</span>
          </span>
        ) : null}
        {unread > 0 && read > 0 ? (
          <span className="value absolute left-[8px] top-[8px] z-10 rounded-pill bg-stage/85 px-[7px] py-[2px] text-micro font-semibold text-stage-ink ring-1 ring-inset ring-white/15">{unread}</span>
        ) : null}
        {dense ? null : <span
          aria-hidden
          className={`absolute inset-x-0 bottom-0 flex translate-y-[6px] flex-col gap-[4px] px-[12px] pb-[12px] pt-[52px] opacity-0 transition-[opacity,translate] duration-[var(--dur-base)] ease-[var(--ease-settle)] group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:translate-y-0 group-focus-within:opacity-100 ${
            poster ? 'bg-gradient-to-t from-stage/80 via-stage/45 to-transparent text-stage-ink' : 'text-ink'
          }`}
        >
          <span className="text-subheading leading-none">{Math.round(fraction * 100)} %</span>
          <span className="text-small font-semibold">
            {read} von {series.chapters.length} gelesen · öffnen
          </span>
        </span>}
      </button>

      <div className="flex min-w-0 flex-col gap-[4px] px-[1px]">
        <button
          type="button"
          onClick={onOpen}
          tabIndex={-1}
          className={`press truncate text-left font-semibold leading-snug text-ink decoration-rule underline-offset-[3px] hover:underline ${dense ? 'text-small' : 'text-body'}`}
          title={name}
        >
          {name}
        </button>
        <div className={`flex min-h-[22px] items-center justify-between gap-[6px] text-prose ${dense ? 'text-micro' : 'text-small'}`}>
          <span className="flex min-w-0 items-center gap-[6px] truncate">
            {done ? <RowMark state="done" /> : null}
            <span className="truncate">{stateLine}</span>
          </span>
          {!done && next ? (
            <button
              type="button"
              onClick={() => onMark(next)}
              aria-label={`${nextLabel} als gelesen markieren`}
              title={`${nextLabel} als gelesen markieren`}
              className="press shrink-0 rounded-pill bg-panel-soft px-[8px] py-[1px] text-micro font-medium text-ink ring-1 ring-inset ring-line hover:bg-ink hover:text-on-ink hover:ring-ink"
            >
              +1
            </button>
          ) : null}
        </div>
        <ProgressBar fraction={fraction} label={`${name}: gelesen`} />
        {dense ? null : <div className="flex min-h-[1.25em] items-center justify-between gap-[4px] text-micro">
          <span className="truncate font-mono text-muted">{series.source || '\u00A0'}</span>
          {prefs.tags && prefs.tags.length > 0 ? <span className="truncate font-sans text-muted/70">#{prefs.tags[0]}</span> : null}
        </div>}
      </div>
    </div>
  )
}

/** A series as a tile of the „Kacheln“ view (1.3.5): the cover fills it, a plate at its foot carries the rest. */
export function SeriesKachel({
  root,
  series,
  stands,
  onOpen,
  onMark,
}: {
  root: MangaRoot
  series: Series
  stands: Record<string, ReadStand>
  onOpen: () => void
  onMark: (chapter: Chapter) => void
}) {
  const prefs = useSeriesPrefs((state) => state.map[seriesKey(series.title)]) ?? {}
  const [holder, cover] = useCover(root, series, prefs)
  const [broken, setBroken] = useState<string | null>(null)
  const poster = useCoversShown() && cover && cover !== broken ? cover : null
  const next = nextChapter(series, stands)
  const nextIndex = next ? series.chapters.indexOf(next) : 0
  const stand = next ? stands[standKey(series.title, next.title)] : undefined
  const unread = unreadCount(series, stands)
  const total = series.chapters.length
  const read = total - unread
  const nextLabel = next ? chapterLabel(next, nextIndex).label : ''
  const name = displayName(series.title, prefs)
  const fraction = total ? read / total : 0
  const done = unread === 0
  const begun = series.chapters.some((chapter) => stands[standKey(series.title, chapter.title)])
  const status = statusFor(prefs, unread, total, begun)
  const stateLabel = READ_STATUS_OPTIONS.find((option) => option.value === status)?.label ?? 'Später'
  const stateLine = done ? 'Alles gelesen' : stand && !isFinished(stand) ? `${nextLabel}, Seite ${stand.page + 1}` : nextLabel
  return (
    <KachelFrame
      holder={holder as React.RefObject<HTMLButtonElement>}
      label={`${name}: ${stateLine}, ${read} von ${total} gelesen`}
      onOpen={onOpen}
      fallback={name}
      cover={poster ? <CoverImage src={poster} frame={prefs.coverFrame} onError={() => setBroken(poster)} /> : null}
      stateLabel={unread > 0 && read > 0 ? `${stateLabel} · ${unread} offen` : stateLabel}
      stateMark={<ShapeMark shape={stateShape(status)} tint="bg-ink" className="size-[9px]" />}
      rating={prefs.rating}
      plate={
        <>
          <span className="truncate text-small font-semibold leading-snug text-ink" title={name}>
            {name}
          </span>
          <span className="flex min-w-0 items-center justify-between gap-[6px] text-micro text-prose">
            <span className="flex min-w-0 items-center gap-[5px]">
              {done ? <RowMark state="done" /> : null}
              <span className="truncate">{stateLine}</span>
            </span>
            {!done && next ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  onMark(next)
                }}
                aria-label={`${nextLabel} von ${name} als gelesen markieren`}
                title={`${nextLabel} als gelesen markieren`}
                className="press pointer-events-auto shrink-0 rounded-pill bg-ink px-[8px] py-[1px] text-micro font-semibold text-on-ink hover:bg-ink-hover"
              >
                +1
              </button>
            ) : (
              <span className="value shrink-0">{Math.round(fraction * 100)} %</span>
            )}
          </span>
          <ProgressBar fraction={fraction} label={`${name}: gelesen`} />
        </>
      }
    />
  )
}

/**
 * A series one is reading, as a card of the band at the top: the cover, the chapter (and page) where
 * one stopped, how far, and „Weiterlesen“ right there — the reader opens at that page.
 */
export function ReadingCard({
  root,
  series,
  stands,
  onOpen,
  onRead,
  onMark,
}: {
  root: MangaRoot
  series: Series
  stands: Record<string, ReadStand>
  onOpen: () => void
  onRead: (index: number) => void
  onMark: (chapter: Chapter) => void
}) {
  const prefs = useSeriesPrefs((state) => state.map[seriesKey(series.title)]) ?? {}
  const [holder, cover] = useCover(root, series, prefs)
  const [broken, setBroken] = useState<string | null>(null)
  const poster = useCoversShown() && cover && cover !== broken ? cover : null
  const next = nextChapter(series, stands)
  const nextIndex = next ? series.chapters.indexOf(next) : 0
  const stand = next ? stands[standKey(series.title, next.title)] : undefined
  const unread = unreadCount(series, stands)
  const read = series.chapters.length - unread
  const name = displayName(series.title, prefs)
  const nextLabel = next ? chapterLabel(next, nextIndex).label : ''
  const midway = Boolean(stand && !isFinished(stand))
  const where = unread === 0 ? 'Alles gelesen' : midway && stand ? `${nextLabel}, Seite ${stand.page + 1}` : nextLabel
  const stateLine = unread === 0 ? 'Alles gelesen' : midway && stand ? `${nextLabel}, Seite ${stand.page + 1} von ${stand.total}` : `Weiter mit ${nextLabel}`
  return (
    <ContinueCard
      label={`${name}: ${where}, ${read} von ${series.chapters.length} gelesen`}
      ratio={ratioOf(formatOf(prefs))}
      poster={
        <span ref={holder as React.RefObject<HTMLSpanElement>} className="absolute inset-0">
          {poster ? <CoverImage src={poster} frame={prefs.coverFrame} onError={() => setBroken(poster)} /> : <NamePoster title={name} />}
        </span>
      }
      title={name}
      rating={prefs.rating}
      line={
        <>
          {unread === 0 ? <RowMark state="done" /> : null}
          <span>{stateLine}</span>
        </>
      }
      fraction={series.chapters.length ? read / series.chapters.length : 0}
      progress={`${read} von ${series.chapters.length} gelesen`}
      meta={unread > 0 ? `noch ${unread} ${partsOf(series, unread)}` : undefined}
      onOpen={onOpen}
      actions={
        next ? (
          <>
            <Button type="button" size="sm" onClick={() => onRead(nextIndex)}>
              {midway ? 'Weiterlesen' : 'Lesen'}
            </Button>
            <Button type="button" size="sm" variant="quiet" onClick={() => onMark(next)} aria-label={`${nextLabel} als gelesen markieren`} title={`${nextLabel} als gelesen markieren`}>
              +1 gelesen
            </Button>
          </>
        ) : undefined
      }
    />
  )
}

/** The same series as one line: a small poster, name, where it stands, a bar, the stars. */
export function SeriesRow({
  root,
  series,
  stands,
  onOpen,
  onMark,
  chosen = false,
}: {
  root: MangaRoot
  series: Series
  stands: Record<string, ReadStand>
  onOpen: () => void
  onMark: (chapter: Chapter) => void
  chosen?: boolean
}) {
  const prefs = useSeriesPrefs((state) => state.map[seriesKey(series.title)]) ?? {}
  const [holder, cover] = useCover(root, series, prefs)
  const shownCovers = useCoversShown()
  const next = nextChapter(series, stands)
  const nextIndex = next ? series.chapters.indexOf(next) : 0
  const stand = next ? stands[standKey(series.title, next.title)] : undefined
  const unread = unreadCount(series, stands)
  const read = series.chapters.length - unread
  const name = displayName(series.title, prefs)
  const nextLabel = next ? chapterLabel(next, nextIndex).label : ''
  const stateLine = unread === 0 ? 'Alles gelesen' : stand && !isFinished(stand) ? `${nextLabel}, Seite ${stand.page + 1}` : nextLabel
  return (
    <li data-pick={series.id} data-chosen={chosen ? '' : undefined} className={`cv-line flex max-w-none items-center gap-[14px] border-b border-line py-[10px] ${chosen ? 'rounded-nav bg-panel-soft ring-2 ring-inset ring-ink' : ''}`}>
      <button
        ref={holder as React.RefObject<HTMLButtonElement>}
        type="button"
        onClick={onOpen}
        tabIndex={-1}
        aria-hidden
        className="relative block w-[44px] shrink-0 overflow-hidden rounded-nav bg-panel-mid"
        style={{ aspectRatio: ratioOf(formatOf(prefs)) }}
      >
        {cover && shownCovers ? <CoverImage src={cover} frame={prefs.coverFrame} /> : null}
      </button>
      <button type="button" onClick={onOpen} className="press flex min-w-0 flex-1 flex-col gap-[3px] text-left">
        <span className="flex min-w-0 items-center gap-[8px]">
          <span className="truncate text-body font-semibold text-ink">{name}</span>
          <Stars value={prefs.rating} size="size-[12px]" />
        </span>
        <span className="truncate text-small text-prose">
          {stateLine}
          <span className="text-muted">
            {' · '}
            {read} von {series.chapters.length} gelesen
          </span>
        </span>
        <ProgressBar fraction={series.chapters.length ? read / series.chapters.length : 0} label={`${name}: gelesen`} />
      </button>
      {unread > 0 && next ? (
        <button
          type="button"
          onClick={() => onMark(next)}
          aria-label={`${name}: ${nextLabel} als gelesen markieren`}
          title={`${nextLabel} als gelesen markieren`}
          className="press shrink-0 rounded-pill bg-panel-soft px-[8px] py-[1px] text-micro font-medium text-ink ring-1 ring-inset ring-line hover:bg-ink hover:text-on-ink hover:ring-ink"
        >
          +1
        </button>
      ) : null}
    </li>
  )
}

/**
 * What can be set for one series, in the Merkliste's own dialog: the cover and
 * its shape on the left, the name, the kind and how it is read on the right,
 * „Fertig“ below. Everything is kept as it is changed.
 */
function SeriesEditor({ series, auto, onClose, onStands }: { series: Series; auto: string | null; onClose: () => void; onStands: () => void }) {
  const prefs = useSeriesPrefs((state) => state.map[seriesKey(series.title)]) ?? {}
  const hand = readerHand()
  const own = readerFor(prefs, undefined, hand, series.title, series.source)
  const full = useSeriesPrefs((state) => state.full)
  const changed = readsOwnWay(prefs, hand)
  const recognised = kindOf(prefs, series.title, series.source)
  const stands = readStands()
  const unread = unreadCount(series, stands)
  const standNow = statusFor(
    prefs,
    unread,
    series.chapters.length,
    series.chapters.some((chapter) => stands[standKey(series.title, chapter.title)]),
  )
  // Rebuilt from the stored tags, a comma vanished the moment it was typed; the field keeps what was typed.
  const [tagText, setTagText] = useState((prefs.tags ?? []).join(', '))
  const lastRead = series.chapters.reduce((last, chapter, index) => (isFinished(stands[standKey(series.title, chapter.title)]) ? index : last), -1)

  return (
    <div className="grid grid-cols-1 gap-[24px] md:grid-cols-[280px_1fr]">
      <div className="flex flex-col gap-[18px] border-b border-line pb-[18px] md:border-b-0 md:border-r md:pb-0 md:pr-[24px]">
        <CoverWithFormat
          value={prefs.cover ?? auto ?? undefined}
          frame={prefs.coverFrame}
          format={formatOf(prefs)}
          // Moving the frame on the folder's own picture keeps that picture; only a new one is stored.
          onChange={(value, frame) => setSeriesPrefs(series.title, { cover: value === auto ? undefined : value, coverFrame: frame })}
          onFormat={(format) => setSeriesPrefs(series.title, { format: format === 'manga' ? undefined : format })}
          stacked
        />
        {full ? <span className="text-small font-medium text-ink">! Für dieses Bild ist auf dem Gerät kein Platz mehr. Eine Bildadresse braucht keinen.</span> : null}

        <div className="flex flex-col gap-[14px] border-t border-line pt-[16px]">
          <Group label="Stand">
            <ChoiceRow<ReadStatus> value={standNow} options={READ_STATUS_OPTIONS} onChange={(status) => (setSeriesPrefs(series.title, { status }), pushComickMeta(series, readStands()))} />
            {prefs.status ? (
              <span className="flex flex-wrap items-baseline gap-x-[10px] text-small leading-[1.45] text-muted">
                Von Ihnen gesetzt.
                <button
                  type="button"
                  onClick={() => (setSeriesPrefs(series.title, { status: undefined }), pushComickMeta(series, readStands()))}
                  className="press rounded-nav text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
                >
                  Sondra raten lassen
                </button>
              </span>
            ) : (
              <span className="text-small leading-[1.45] text-muted">Nach dem Gelesenen geschätzt, bis Sie einen Stand wählen.</span>
            )}
          </Group>
          <Group label="Bewertung">
            <Rating value={prefs.rating ?? 0} onChange={(rating) => (setSeriesPrefs(series.title, { rating: rating || undefined }), pushComickMeta(series, readStands()))} />
          </Group>
          <div className="border-t border-line/50 pt-[10px]">
            <button
              type="button"
              onClick={() =>
                setSeriesPrefs(series.title, {
                  cover: undefined,
                  coverFrame: undefined,
                  format: undefined,
                  name: undefined,
                  kind: undefined,
                  reader: {},
                  status: undefined,
                  rating: undefined,
                  notes: undefined,
                  tags: undefined,
                })
              }
              className="press inline-flex items-center gap-[6px] rounded-nav text-small font-semibold text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
            >
              Alles zurücksetzen
            </button>
          </div>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-[18px]">
        <Group label="Name der Serie">
          <TextInput
            value={prefs.name ?? series.title}
            onChange={(event) => setSeriesPrefs(series.title, { name: event.target.value === series.title ? undefined : event.target.value })}
            className="font-sans"
          />
        </Group>

        <Group label="Notiz">
          <textarea
            value={prefs.notes ?? ''}
            rows={2}
            onChange={(event) => setSeriesPrefs(series.title, { notes: event.target.value })}
            placeholder="Wo es spannend wurde, wo Sie weiterlesen wollen …"
            className="min-h-[84px] w-full rounded-nav border-0 bg-raised px-[12px] py-[8px] text-small leading-[1.5] text-prose outline-none ring-1 ring-inset ring-rule hover:ring-muted focus:ring-2 focus:ring-ink"
          />
        </Group>

        <Group label="Schlagwörter (durch Komma getrennt)">
          <TextInput
            value={tagText}
            placeholder="Action, Isekai, Favoriten …"
            onChange={(event) => {
              setTagText(event.target.value)
              setSeriesPrefs(series.title, { tags: parseTags(event.target.value) })
            }}
            className="font-sans"
          />
        </Group>

        <Group label="Gelesen bis">
          <Select
            aria-label={`Gelesen bis ${isBook(series) ? 'Band' : 'Kapitel'}`}
            value={lastRead}
            onChange={(event) => {
              const index = Number(event.target.value)
              markChapters(series, series.chapters.slice(0, index + 1), true)
              markChapters(series, series.chapters.slice(index + 1), false)
              onStands()
            }}
            className="font-sans"
          >
            <option value={-1}>Noch nichts</option>
            {series.chapters.map((chapter, index) => (
              <option key={chapter.id} value={index}>
                {chapterLabel(chapter, index).label}
              </option>
            ))}
          </Select>
          <span className="text-small leading-[1.45] text-muted">Alles bis dahin gilt als gelesen, alles danach als ungelesen.</span>
        </Group>

        {/* A book has neither: how text is set belongs to the device, in its own reader. */}
        {isBook(series) ? null : (
        <>
        <Group label="Art">
          <ChoiceRow<SeriesKind | 'none'>
            value={prefs.kind ?? 'none'}
            options={[
              { value: 'none', label: 'Standard', title: 'Die allgemeine Ansicht' },
              { value: 'manga', label: 'Manga', title: 'Seite für Seite, von rechts nach links' },
              { value: 'manhwa', label: 'Manhwa', title: 'Ein langer Streifen' },
              { value: 'comic', label: 'Comic', title: 'Seite für Seite, von links nach rechts' },
            ]}
            onChange={(kind) => setSeriesPrefs(series.title, { kind: kind === 'none' ? undefined : kind })}
          />
          <span className="text-small leading-[1.45] text-muted">
            {recognised.guessed && recognised.kind
              ? `Erkannt als ${KIND_LABEL[recognised.kind]} — gelesen wie unter „Einstellungen“ → „Lesen“ für ${KIND_LABEL[recognised.kind]} vorgegeben. `
              : ''}
            Manga liest Seite für Seite von rechts, Manhwa als Streifen, Comic Seite für Seite von links.
          </span>
        </Group>

        <Group label="Ansicht">
          <ChoiceRow
            value={own.mode}
            options={[
              { value: 'strip' as const, label: 'Streifen' },
              { value: 'single' as const, label: 'Seite' },
              { value: 'double' as const, label: 'Doppelseite' },
            ]}
            onChange={(mode) => setSeriesReader(series.title, { mode })}
          />
          {own.mode === 'strip' ? (
            <ChoiceRow
              value={own.width}
              options={[
                { value: 55, label: 'Schmal' },
                { value: 75, label: 'Mittel' },
                { value: 100, label: 'Breit' },
              ]}
              onChange={(width) => setSeriesReader(series.title, { width })}
            />
          ) : (
            <>
              <ChoiceRow
                value={own.rtl ? 'rtl' : 'ltr'}
                options={[
                  { value: 'ltr' as const, label: 'Von links' },
                  { value: 'rtl' as const, label: 'Von rechts' },
                ]}
                onChange={(direction) => setSeriesReader(series.title, { rtl: direction === 'rtl' })}
              />
              {own.mode === 'single' ? (
                <ChoiceRow
                  value={own.fit}
                  options={[
                    { value: 'height' as const, label: 'Höhe füllen' },
                    { value: 'width' as const, label: 'Breite füllen' },
                  ]}
                  onChange={(fit) => setSeriesReader(series.title, { fit })}
                />
              ) : null}
            </>
          )}
          <span className="flex flex-wrap items-baseline gap-x-[12px] text-small leading-[1.45] text-muted">
            {hand === 'phone' ? 'Gilt auf dem Handy — am Computer liest diese Serie ihre eigene Ansicht.' : 'Gilt am Computer — auf dem Handy liest diese Serie ihre eigene Ansicht.'} Auch im Leser lässt sich die Ansicht ändern.
            {changed ? (
              <button
                type="button"
                onClick={() => clearSeriesReader(series.title, hand)}
                className="press rounded-nav text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
              >
                Auf die Art zurücksetzen
              </button>
            ) : null}
          </span>
        </Group>
        </>
        )}

        <div className="flex flex-col gap-[8px] border-t border-line pt-[14px]">
          <SaveLesenLine place="editor" className="sm:justify-end" />
          <div className="flex flex-wrap items-center justify-end gap-[8px]">
            <SaveLesen place="editor" />
            <Button size="sm" onClick={onClose}>
              Fertig
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

export function SeriesPage({
  root,
  series,
  stands,
  onStands,
  onBack,
  onRead,
  onMigrate,
}: {
  root: MangaRoot
  series: Series
  /** The places, kept by the panel — they move while the reader is open. */
  stands: Record<string, ReadStand>
  /** Told after a mark, so the panel reads them again. */
  onStands: () => void
  onBack: () => void
  onRead: (index: number, page?: number) => void
  /** Android: find the series in another source („Quellen“) and read it from there. */
  onMigrate?: () => void
}) {
  const prefs = useSeriesPrefs((state) => state.map[seriesKey(series.title)]) ?? {}
  const bookmarks = activeBookmarks(prefs, series.chapters)
  const [holder, cover, auto] = useCover(root, series, prefs)
  const dates = useChapterDates(root, series)
  const [broken, setBroken] = useState<string | null>(null)
  const poster = useCoversShown() && cover && cover !== broken ? cover : null
  const [editing, setEditing] = useState(false)
  const [tracking, setTracking] = useState(false)
  const linked = useComick((state) => state.links[linkKey(series.title)])
  const trackLink = linked?.hid ? linked : undefined
  const next = nextChapter(series, stands)
  const nextIndex = next ? series.chapters.indexOf(next) : 0
  const stand = next ? stands[standKey(series.title, next.title)] : undefined
  const unread = unreadCount(series, stands)
  const read = series.chapters.length - unread
  const name = displayName(series.title, prefs)
  const last = whenLabel(Math.max(0, ...series.chapters.map((chapter) => ((stands[standKey(series.title, chapter.title)]?.at ?? 0) > 1 ? stands[standKey(series.title, chapter.title)].at : 0))))
  const mark = (chapters: Chapter[], value: boolean) => {
    markChapters(series, chapters, value)
    onStands()
  }
  const status = statusFor(
    prefs,
    unread,
    series.chapters.length,
    series.chapters.some((chapter) => stands[standKey(series.title, chapter.title)]),
  )
  const archiveRules = useArchiveRules((state) => state.lesen)
  const lastRead = Math.max(0, ...series.chapters.map((chapter) => stands[standKey(series.title, chapter.title)]?.at ?? 0))
  const archived = archivedBy({ status, activity: Math.max(lastRead, prefs.updatedAt ?? 0), mark: prefs.archive }, archiveRules)

  return (
    <div className="flex flex-col gap-[28px]">
      {archived ? (
        <p className="m-0 flex flex-wrap items-center gap-x-[10px] text-small text-prose" data-archived>
          Im Archiv — {REASON_TEXT[archived]}.
          <button type="button" onClick={() => setSeriesPrefs(series.title, { archive: { state: 'out', at: Date.now() } })} className="press font-semibold text-ink underline underline-offset-[3px]">
            Zurückholen
          </button>
        </p>
      ) : null}
      <SeriesStage backdrop={poster ? <CoverImage src={poster} frame={prefs.coverFrame} /> : null}>
        <button type="button" onClick={onBack} className="press inline-flex items-center gap-[6px] rounded-nav text-small text-ink hover:underline">
          <svg viewBox="0 0 16 16" aria-hidden className="size-[14px]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10 3.5L5.5 8l4.5 4.5" />
          </svg>
          Lesen
        </button>
        <div className="mt-[18px] grid grid-cols-[104px_minmax(0,1fr)] items-end gap-x-[16px] gap-y-[14px] sm:flex sm:flex-row sm:gap-[28px]">
          <span
            ref={holder}
            className={`relative block w-[104px] shrink-0 overflow-hidden rounded-card sm:w-[176px] lg:w-[208px] ${poster ? 'bg-stage' : 'bg-panel-mid'}`}
            style={{ aspectRatio: ratioOf(formatOf(prefs)) }}
          >
            {poster ? <CoverImage src={poster} frame={prefs.coverFrame} onError={() => setBroken(poster)} /> : <NamePoster title={name} large />}
          </span>
          {/* On a phone the column dissolves: the name sits beside the poster, everything else spans the width. */}
          <div className="contents sm:flex sm:min-w-0 sm:flex-1 sm:flex-col sm:gap-[10px]">
            <div className="flex min-w-0 flex-wrap items-center gap-x-[14px] gap-y-[4px] self-end sm:self-auto">
              <h2 className="display-md min-w-0 break-words sm:display-lg">{name}</h2>
              <Stars value={prefs.rating} size="size-[16px]" />
            </div>
            <div className="col-span-2 flex max-w-[520px] flex-col gap-[6px] sm:col-auto">
              <p className="text-body text-prose">
                {unread === 0 ? 'Alles gelesen' : next ? `${chapterLabel(next, nextIndex).label}${stand && !isFinished(stand) ? `, Seite ${stand.page + 1}` : ''}` : ''}
                <span className="text-muted">
                  {' · '}
                  {read} von {series.chapters.length} gelesen
                </span>
              </p>
              <ProgressBar fraction={series.chapters.length ? read / series.chapters.length : 0} label={`${name}: gelesen`} thick />
              <p className="text-small text-muted">
                {[
                  READ_STATUS_OPTIONS.find((option) => option.value === status)?.label,
                  prefs.kind ? KIND_LABEL[prefs.kind] : null,
                  series.source || null,
                  trackLink ? `Comick: ${trackLink.title}` : null,
                  last ? `zuletzt ${last}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            {prefs.notes ? <p className="col-span-2 max-w-[72ch] text-small leading-[1.55] text-prose sm:col-auto">{prefs.notes}</p> : null}
            {prefs.tags && prefs.tags.length > 0 ? (
              <div className="col-span-2 flex flex-wrap items-center gap-[8px] sm:col-auto">
                {prefs.tags.map((tag) => (
                  <span key={tag} className="font-sans text-micro font-medium text-muted">
                    #{tag}
                  </span>
                ))}
              </div>
            ) : null}
            <div className="col-span-2 mt-[4px] flex flex-wrap items-center gap-[8px] sm:col-auto">
              {next ? (
                <Button className="w-full sm:w-auto" onClick={() => onRead(nextIndex)}>
                  {stand && !isFinished(stand) ? `Weiterlesen: ${chapterLabel(next, nextIndex).label}` : `Lesen: ${chapterLabel(next, nextIndex).label}`}
                </Button>
              ) : null}
              {next ? (
                <Button variant="quiet" onClick={() => mark([next], true)}>
                  {chapterLabel(next, nextIndex).label} gelesen
                </Button>
              ) : null}
              <Button variant="quiet" onClick={() => setEditing(true)}>
                Bearbeiten
              </Button>
              {isBook(series) ? null : (
                <Button variant="quiet" onClick={() => setTracking(true)}>
                  Tracking
                </Button>
              )}
              <MoreMenu align="left" size="md">
                <MenuItem onClick={() => mark(series.chapters, true)}>Alle als gelesen markieren</MenuItem>
                <MenuItem onClick={() => mark(series.chapters, false)}>Alle als ungelesen markieren</MenuItem>
                {onMigrate ? <MenuItem onClick={onMigrate}>Migrieren …</MenuItem> : null}
                <MenuItem onClick={() => setSeriesPrefs(series.title, { archive: { state: archived ? 'out' : 'in', at: Date.now() } })}>{archived ? 'Aus dem Archiv holen' : 'Archivieren'}</MenuItem>
                <LockItem locked={Boolean(prefs.locked)} onChange={(locked) => setSeriesPrefs(series.title, { locked: locked || undefined })} />
              </MoreMenu>
            </div>
          </div>
          {/* The series in figures, beside it on a wide screen. */}
          <div className="hidden shrink-0 self-stretch border-l border-line pl-[28px] lg:flex lg:w-[240px] lg:flex-col lg:justify-end xl:w-[280px]">
            <Figures
              items={[
                { value: `${read}/${series.chapters.length}`, label: `${partsOf(series, series.chapters.length)} gelesen` },
                { value: String(unread), label: 'ungelesen' },
                ...(stand && !isFinished(stand) ? [{ value: `${stand.page + 1}/${stand.total}`, label: isBook(series) ? 'Seite im Band' : 'Seite im Kapitel' }] : []),
                ...(last ? [{ value: last, label: 'zuletzt gelesen' }] : []),
              ]}
            />
          </div>
        </div>
      </SeriesStage>

      {bookmarks.length > 0 ? (
        <section aria-label="Lesezeichen" data-series-bookmarks className="flex flex-col gap-[12px]">
          <h3 className="flex items-baseline gap-[10px] border-b border-line pb-[10px] text-subheading text-ink">
            Lesezeichen
            <span className="value text-small text-muted">{bookmarks.length}</span>
          </h3>
          <ul className="m-0 flex max-w-none list-none flex-col p-0">
            {bookmarks.map((entry) => {
              const targetIndex = series.chapters.findIndex((chapter) => seriesKey(chapter.title) === seriesKey(entry.chapter))
              const chapterText = targetIndex >= 0 ? chapterLabel(series.chapters[targetIndex], targetIndex).label : entry.chapter
              return (
                <li key={entry.id} data-series-bookmark={entry.id} className="flex max-w-none flex-wrap items-center gap-x-[12px] gap-y-[6px] border-b border-line py-[10px]">
                  <button
                    type="button"
                    disabled={targetIndex < 0}
                    onClick={() => targetIndex >= 0 && onRead(targetIndex, entry.page)}
                    className="press flex min-w-0 flex-1 flex-col gap-[2px] rounded-nav px-[4px] py-[2px] text-left hover:bg-panel-soft disabled:opacity-45"
                  >
                    <span className="flex min-w-0 flex-wrap items-baseline gap-x-[8px] gap-y-[2px]">
                      <span className="truncate text-small font-medium text-ink">{chapterText}</span>
                      <span className="value shrink-0 text-micro text-muted">Seite {entry.page + 1}</span>
                    </span>
                    {entry.note ? <span className="text-small leading-[1.45] text-prose">{entry.note}</span> : null}
                  </button>
                  <div className="flex shrink-0 items-center gap-[6px]">
                    <Button size="sm" variant="quiet" disabled={targetIndex < 0} onClick={() => targetIndex >= 0 && onRead(targetIndex, entry.page)}>
                      Öffnen
                    </Button>
                    <button
                      type="button"
                      onClick={() => {
                        removeSeriesBookmark(series.title, entry.id)
                        haptic('tick')
                      }}
                      aria-label={`Lesezeichen ${chapterText}, Seite ${entry.page + 1} entfernen`}
                      className="press rounded-nav px-[8px] py-[6px] text-small text-prose hover:bg-panel-soft hover:text-ink"
                    >
                      Entfernen
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}

      <section aria-label={partsOf(series, 2)} className="flex flex-col gap-[14px]">
        <h3 className="flex items-baseline gap-[10px] border-b border-line pb-[10px] text-subheading text-ink">
          {partsOf(series, 2)}
          <span className="value text-small text-muted">{series.chapters.length}</span>
        </h3>
        {/* In columns on a wide screen, read down each one: a long list of chapters across the whole width was one thin line per row. */}
        <ol className="m-0 max-w-none list-none gap-x-[32px] p-0 sm:columns-2 2xl:columns-3">
          {series.chapters.map((chapter, index) => {
            const chapterStand = stands[standKey(series.title, chapter.title)]
            const finished = isFinished(chapterStand)
            const { label, sub } = chapterLabel(chapter, index)
            return (
              <li key={chapter.id} className="group/row flex max-w-none break-inside-avoid items-center gap-[4px] border-b border-line">
                <button type="button" onClick={() => onRead(index)} className="press flex min-w-0 flex-1 items-center gap-[12px] px-[4px] py-[10px] text-left hover:bg-panel-soft">
                  <span className={`size-[8px] shrink-0 rounded-pill ${finished ? 'bg-ink' : chapterStand ? 'ring-2 ring-inset ring-ink' : 'ring-1 ring-inset ring-rule'}`} aria-hidden />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className={`truncate text-small ${finished ? 'text-muted' : 'font-medium text-ink'}`}>{label}</span>
                    {sub || dates[chapter.id] ? (
                      <span className="truncate text-micro text-muted">
                        {sub}
                        {sub && dates[chapter.id] ? ' · ' : null}
                        {dates[chapter.id] ? (
                          <time dateTime={new Date(dates[chapter.id]).toISOString()} title={`Die Datei kam am ${chapterWhen(dates[chapter.id])} — nicht unbedingt der Tag, an dem das Kapitel erschien.`} data-chapter-date>
                            {chapterAdded(dates[chapter.id])}
                          </time>
                        ) : null}
                      </span>
                    ) : null}
                  </span>
                  <span className="value shrink-0 text-micro text-muted">{finished ? 'gelesen' : chapterStand ? `Seite ${chapterStand.page + 1} von ${chapterStand.total}` : ''}</span>
                </button>
                <button
                  type="button"
                  onClick={() => mark(series.chapters.slice(0, index + 1), true)}
                  aria-label={`Alles bis ${label} als gelesen markieren`}
                  title="Alles bis hierher als gelesen markieren"
                  className="press shrink-0 rounded-nav px-[8px] py-[6px] text-micro text-muted opacity-0 hover:bg-panel-soft hover:text-ink focus-visible:opacity-100 group-hover/row:opacity-100 pointer-coarse:opacity-100"
                >
                  bis hier
                </button>
                <button
                  type="button"
                  onClick={() => mark([chapter], !finished)}
                  aria-label={finished ? `${label} als ungelesen markieren` : `${label} als gelesen markieren`}
                  title={finished ? 'Als ungelesen markieren' : 'Als gelesen markieren'}
                  className="press shrink-0 rounded-nav px-[8px] py-[6px] text-small text-prose hover:bg-panel-soft hover:text-ink"
                >
                  {finished ? '↺' : '✓'}
                </button>
              </li>
            )
          })}
        </ol>
      </section>

      <Dialog open={editing} onClose={() => setEditing(false)} title={name} size="lg">
        {editing ? <SeriesEditor series={series} auto={auto} onClose={() => setEditing(false)} onStands={onStands} /> : null}
      </Dialog>
      <Dialog open={tracking} onClose={() => setTracking(false)} title="Tracking" size="md">
        {tracking ? <SeriesTracking series={series} onChanged={onStands} /> : null}
      </Dialog>
    </div>
  )
}

const SHORT_DAY = new Intl.DateTimeFormat('de-CH', { day: 'numeric', month: 'short', year: '2-digit' })

/**
 * 1.3.4 „Als Tabelle“: every series of the library as one row with columns, ordered by a click on a
 * column head (a second click turns it round). The order itself is the panel's (`sort`, `reversed`).
 */
export function LesenTable({
  root,
  rows,
  stands,
  sort,
  reversed,
  onSort,
  onOpen,
  chosen,
}: {
  root: MangaRoot
  rows: Series[]
  stands: Record<string, ReadStand>
  sort: 'recent' | 'name' | 'unread' | 'rating'
  reversed: boolean
  onSort: (sort: 'recent' | 'name' | 'unread' | 'rating') => void
  onOpen: (id: string) => void
  chosen: ReadonlySet<string>
}) {
  const head = (label: string, key: 'recent' | 'name' | 'unread' | 'rating' | null, className = '') => (
    <SortHead label={label} active={key === sort} descending={key === 'name' ? reversed : !reversed} onClick={key ? () => onSort(key) : undefined} className={className} />
  )
  const growing = useGrowingRows(rows.length)
  return (
    <div className="overflow-x-auto rounded-card bg-panel-soft" data-lesen-table>
      <table className="w-full min-w-[520px] border-collapse text-small">
        <thead>
          <tr className="border-b border-line">
            {head('Titel', 'name')}
            {head('Stand', null, 'hidden sm:table-cell')}
            {head('Weiter', null)}
            {head('Gelesen', null)}
            {head('Ungelesen', 'unread', 'hidden md:table-cell')}
            {head('Bewertung', 'rating', 'hidden sm:table-cell')}
            {head('Zuletzt gelesen', 'recent', 'hidden lg:table-cell')}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, growing.shown).map((series) => (
            <LesenTableRow key={series.id} root={root} series={series} stands={stands} chosen={chosen.has(series.id)} onOpen={() => onOpen(series.id)} />
          ))}
          <MoreRows left={rows.length - growing.shown} columns={7} sentinel={growing.sentinel} />
        </tbody>
      </table>
    </div>
  )
}

function LesenTableRow({ root, series, stands, chosen, onOpen }: { root: MangaRoot; series: Series; stands: Record<string, ReadStand>; chosen: boolean; onOpen: () => void }) {
  const prefs = useSeriesPrefs((state) => state.map[seriesKey(series.title)]) ?? {}
  const [holder, cover] = useCover(root, series, prefs)
  const shownCovers = useCoversShown()
  const next = nextChapter(series, stands)
  const nextIndex = next ? series.chapters.indexOf(next) : 0
  const stand = next ? stands[standKey(series.title, next.title)] : undefined
  const unread = unreadCount(series, stands)
  const read = series.chapters.length - unread
  const name = displayName(series.title, prefs)
  const nextLabel = next ? chapterLabel(next, nextIndex).label : ''
  const stateLine = unread === 0 ? 'Alles gelesen' : stand && !isFinished(stand) ? `${nextLabel}, Seite ${stand.page + 1}` : nextLabel
  const status = statusFor(prefs, unread, series.chapters.length, series.chapters.some((chapter) => stands[standKey(series.title, chapter.title)]))
  const statusLabel = READ_STATUS_OPTIONS.find((option) => option.value === status)?.label ?? ''
  const last = Math.max(0, ...series.chapters.map((chapter) => stands[standKey(series.title, chapter.title)]?.at ?? 0))
  return (
    <tr
      data-pick={series.id}
      data-chosen={chosen ? '' : undefined}
      onClick={onOpen}
      className={`cursor-pointer border-b border-line last:border-b-0 hover:bg-panel-mid/60 ${chosen ? 'bg-panel-mid outline outline-2 -outline-offset-2 outline-ink' : ''}`}
    >
      <td className="max-w-[320px] px-[10px] py-[7px]">
        <span className="flex min-w-0 items-center gap-[10px]">
          <span ref={holder as React.RefObject<HTMLSpanElement>} aria-hidden className="relative block w-[26px] shrink-0 overflow-hidden rounded-[5px] bg-panel-mid" style={{ aspectRatio: ratioOf(formatOf(prefs)) }}>
            {cover && shownCovers ? <CoverImage src={cover} frame={prefs.coverFrame} /> : null}
          </span>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation()
              onOpen()
            }}
            className="press truncate text-left font-semibold text-ink hover:underline"
            title={name}
          >
            {name}
          </button>
        </span>
      </td>
      <td className="hidden px-[10px] py-[7px] text-prose sm:table-cell">{statusLabel}</td>
      <td className="px-[10px] py-[7px] text-prose">
        <span className="flex items-center gap-[6px] whitespace-nowrap">
          {unread === 0 ? <RowMark state="done" /> : null}
          {stateLine}
        </span>
      </td>
      <td className="px-[10px] py-[7px]">
        <span className="flex min-w-[90px] items-center gap-[8px]">
          <span className="flex-1">
            <ProgressBar fraction={series.chapters.length ? read / series.chapters.length : 0} label={`${name}: gelesen`} />
          </span>
          <span className="value shrink-0 text-micro text-prose">
            {read}/{series.chapters.length}
          </span>
        </span>
      </td>
      <td className="value hidden px-[10px] py-[7px] text-prose md:table-cell">{unread || '—'}</td>
      <td className="hidden px-[10px] py-[7px] sm:table-cell">{prefs.rating ? <Stars value={prefs.rating} size="size-[11px]" /> : <span className="text-muted">—</span>}</td>
      <td className="value hidden whitespace-nowrap px-[10px] py-[7px] text-micro text-prose lg:table-cell">{last > 1 ? SHORT_DAY.format(last) : '—'}</td>
    </tr>
  )
}
