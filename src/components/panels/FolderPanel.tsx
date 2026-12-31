/**
 * „Ordner“: the files of a folder on this computer, to look through and to
 * pick from.
 *
 * Tiles with a picture of each film and photo, or a list with columns;
 * subfolders to walk into, or everything below at once; a kind to show, a
 * word to find, an order. Selecting is what every file manager does — a
 * click, Ctrl or Cmd for more, Shift for a run, the arrow keys and Space —
 * and what is selected can be played, taken into the session, saved as ZIP,
 * sent to Google Drive or, after asking, deleted.
 *
 * Two things come with it. Episodes of series on the Merkliste are
 * recognised by their names: the tile says which and whether it is seen,
 * and „Weiterschauen“ plays the next one with the rest of the series behind
 * it. And „Doppelte finden“ compares the files and selects the copies.
 *
 * Nothing here is read beyond names, sizes and dates until a picture is
 * made for a tile on screen, and nothing leaves the device.
 *
 * The folder can also be Sondra's own in Google Drive: the same view,
 * films played from there (streamed), and what is watched ticks the
 * Merkliste off. Without pictures on the tiles — those would mean fetching
 * every film — and without deleting.
 */

import { useMerkView } from '../../lib/profiles'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'

import { createPortal } from 'react-dom'

import { saveBytes } from '../../lib/download'
import { copiesOf, findDuplicates, type DuplicateReport } from '../../lib/duplicates'
import {
  allowed,
  BIN_NAME,
  binFiles,
  type Binned,
  canPickFolder,
  clickSelect,
  countBin,
  crumbs,
  deleteFiles,
  type DirectoryHandle,
  episodesInSeason,
  findNewSeries,
  type FolderEpisode,
  type FolderFile,
  folderSeries,
  type FoundSeries,
  groupBySeries,
  type KindFilter,
  listing,
  pickFolder,
  restoreBinned,
  seasonFolderName,
  type SeriesGroup,
  seriesToMerkItem,
  type SortKey,
  unfiledEpisodes,
  withoutFiles,
} from '../../lib/folder'
import { folderKey, lastVisit, prefsFor, savePrefs } from '../../lib/folderMemory'
import { formatBytes, formatDuration } from '../../lib/format'
import { fileHere, lookUpRemembered, playFiles, readDriveFolder, readFolder, stopReading, takeFileList, useFolder } from '../../lib/folderLibrary'
import { DRIVE_PROBLEM, DriveError, driveLinked, fileIntoSeason, saveFilesToDrive, trashDriveFiles, useDrive } from '../../lib/googleDrive'
import { PlayOnDeviceButton, SendToDevicesButton } from '../DeviceSend'
import { FolderBin } from './FolderBin'
import { FolderSubtitles } from './FolderSubtitles'
import { DriveIcon } from '../GoogleDrive'
import { SeasonFilingDialog } from '../SeasonFiling'
import { createMerkItem, noteMerkAdded, requestOpenSeries, setMerkItems, useMerkliste } from '../../lib/merkliste'
import { thumbnailFor, type Thumbnail } from '../../lib/thumbnails'
import { createZip, uniqueEntryNames } from '../../lib/zip'
import { useIngestFiles } from '../../hooks/useIngest'
import { KIND_LABEL, useSession } from '../../state/store'
import { Button, Dialog, Notice } from '../ui/primitives'
import { haptic } from '../../lib/haptics'
import { EmptyState, ToolHead } from '../PageHead'
import { useVault } from '../../lib/useVault'
import { waitForSafe } from '../../lib/tresor'
import { Fold } from '../Fold'

type View = 'kacheln' | 'liste'
interface Preferences {
  view: View
  sort: SortKey
  descending: boolean
  deep: boolean
  /** Episodes of the Merkliste set under their series. */
  group: boolean
}
const DEFAULT_PREFS: Preferences = { view: 'kacheln', sort: 'name', descending: false, deep: false, group: true }

/** The settings last used anywhere: where a folder starts, until it has settings of its own. */
function readPrefs(): Preferences {
  try {
    return prefsFor(DEFAULT_PREFS, '', localStorage)
  } catch {
    return DEFAULT_PREFS
  }
}

/** Tiles drawn at once; more on request — a folder of thousands stays quick. */
const PAGE = 240
/** A finger held this long on a tile selects it; a tap, on a finger, plays it. */
const LONG_PRESS_MS = 450

const FILTERS: { id: KindFilter; label: string }[] = [
  { id: 'alle', label: 'Alle' },
  { id: 'video', label: 'Video' },
  { id: 'audio', label: 'Ton' },
  { id: 'image', label: 'Bilder' },
  { id: 'andere', label: 'Andere' },
]
const SORTS: { id: SortKey; label: string }[] = [
  { id: 'name', label: 'Name' },
  { id: 'modified', label: 'Geändert' },
  { id: 'size', label: 'Grösse' },
  { id: 'kind', label: 'Art' },
]

const dateOf = (ms: number) => new Date(ms).toLocaleDateString('de-CH', { day: '2-digit', month: '2-digit', year: '2-digit' })
const extensionOf = (name: string) => /\.([a-z0-9]{1,5})$/i.exec(name)?.[1]?.toUpperCase() ?? ''
const keyOf = (file: FolderFile) => `${file.path}|${file.size}|${file.modified}`
const linkClass =
  'press inline-flex items-center gap-[6px] rounded-nav text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink disabled:cursor-not-allowed disabled:opacity-40'

/* -------------------------------------------------------------------------- */
/* Icons                                                                       */
/* -------------------------------------------------------------------------- */

function FolderGlyph({ className = 'h-[30px] w-[30px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden>
      <path d="M3 7.2c0-1 .8-1.8 1.8-1.8h4.3l2 2.2h8.1c1 0 1.8.8 1.8 1.8v8.4c0 1-.8 1.8-1.8 1.8H4.8c-1 0-1.8-.8-1.8-1.8z" />
    </svg>
  )
}

function KindGlyph({ kind, className = 'h-[26px] w-[26px]' }: { kind: FolderFile['kind']; className?: string }) {
  const path =
    kind === 'video'
      ? 'M3.5 6h12v12h-12zM15.5 10.2l5-2.8v9.2l-5-2.8'
      : kind === 'audio'
        ? 'M9 17.5V6.5l10-2v11M9 17.5a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0zM19 15.5a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0z'
        : kind === 'image'
          ? 'M3.5 5h17v14h-17zM3.5 15.5l5-4.5 4 3.6 3-2.6 5 4.5M9 10a1.5 1.5 0 100-3 1.5 1.5 0 000 3z'
          : 'M6 3.5h8l4 4V20.5H6zM14 3.5v4h4'
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={path} />
    </svg>
  )
}

function Check({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={`grid h-[22px] w-[22px] place-items-center rounded-pill ring-1 ring-inset transition-colors duration-[var(--dur-fast)] ${
        on ? 'bg-ink text-on-ink ring-ink' : 'bg-raised/90 text-transparent ring-rule'
      }`}
    >
      <svg viewBox="0 0 16 16" className="h-[12px] w-[12px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3.5 8.5l3 3 6-7" />
      </svg>
    </span>
  )
}

/* -------------------------------------------------------------------------- */
/* Pictures, made when a tile comes into view                                  */
/* -------------------------------------------------------------------------- */

function useThumbnail(file: FolderFile | null) {
  const ref = useRef<HTMLDivElement>(null)
  const [thumb, setThumb] = useState<Thumbnail | null>(null)
  useEffect(() => {
    const node = ref.current
    // A file in Drive gets no picture: it would mean fetching it.
    if (!node || !file?.file || (file.kind !== 'video' && file.kind !== 'audio' && file.kind !== 'image')) return
    const kind = file.kind
    const local = file.file
    let cancelled = false
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        observer.disconnect()
        void thumbnailFor(local, kind, keyOf(file)).then((made) => {
          if (!cancelled) setThumb(made)
        })
      },
      { rootMargin: '200px' },
    )
    observer.observe(node)
    return () => {
      cancelled = true
      observer.disconnect()
    }
  }, [file])
  return { ref, thumb }
}

/* -------------------------------------------------------------------------- */
/* Tiles and rows                                                              */
/* -------------------------------------------------------------------------- */

/**
 * Keyboard focus follows the arrow keys — but only while it is in the
 * list already. On arrival the first tile took it, showed its ring and
 * scrolled the page to itself.
 */
function moveFocus(node: HTMLElement | null) {
  if (node && node.closest('[role=listbox]')?.contains(document.activeElement)) node.focus()
}

interface ItemProps {
  focused: boolean
  onFocus: () => void
}

function EpisodeMark({ episode }: { episode: FolderEpisode }) {
  return (
    <span
      className={`value inline-flex items-center gap-[4px] rounded-pill px-[7px] py-[2px] text-micro ${
        episode.seen ? 'bg-raised text-prose ring-1 ring-inset ring-line' : 'bg-ink text-on-ink'
      }`}
      title={episode.seen ? 'In „Serien“ als gesehen abgehakt' : 'Noch nicht gesehen'}
    >
      S{episode.season} · F{episode.episode}
      {episode.seen ? ' ✓' : ''}
    </span>
  )
}

function DirTile({
  name,
  count,
  size,
  focused,
  onFocus,
  onOpen,
  list,
}: ItemProps & { name: string; count: number; size: number; onOpen: () => void; list: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (focused) moveFocus(ref.current)
  }, [focused])
  if (list) {
    return (
      <div
        ref={ref}
        role="option"
        aria-selected={false}
        tabIndex={focused ? 0 : -1}
        onFocus={onFocus}
        onClick={onOpen}
        className="cv-row press grid cursor-pointer grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-[10px] border-t border-line px-[10px] py-[8px] outline-none first:border-t-0 hover:bg-panel-soft focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ink sm:grid-cols-[28px_minmax(0,1fr)_90px_90px_90px_80px]"
      >
        <span className="text-ink">
          <FolderGlyph className="h-[20px] w-[20px]" />
        </span>
        <span className="truncate text-small font-medium text-ink">{name}</span>
        <span className="hidden text-small text-prose sm:inline">Ordner</span>
        <span className="value hidden text-small text-prose sm:inline">{formatBytes(size)}</span>
        <span className="value text-right text-small text-prose sm:col-span-2">
          {count} {count === 1 ? 'Datei' : 'Dateien'}
        </span>
      </div>
    )
  }
  return (
    <div
      ref={ref}
      role="option"
      aria-selected={false}
      tabIndex={focused ? 0 : -1}
      onFocus={onFocus}
      onClick={onOpen}
      title={`${name} öffnen`}
      className="press group flex cursor-pointer items-center gap-[12px] rounded-card bg-panel-mid px-[14px] py-[12px] text-left ring-1 ring-inset ring-line outline-none transition-colors duration-[var(--dur-fast)] hover:bg-panel-strong focus-visible:ring-2 focus-visible:ring-ink"
    >
      <span className="grid h-[38px] w-[38px] shrink-0 place-items-center rounded-nav bg-panel-strong text-ink transition-transform duration-[var(--dur-fast)] group-hover:scale-105">
        <FolderGlyph className="h-[22px] w-[22px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-semibold leading-[1.25] text-ink">{name}</span>
        <span className="value block truncate text-micro text-prose">
          {count} {count === 1 ? 'Datei' : 'Dateien'} · {formatBytes(size)}
        </span>
      </span>
      <svg
        viewBox="0 0 16 16"
        aria-hidden
        className="h-4 w-4 shrink-0 text-prose transition-transform duration-[var(--dur-fast)] group-hover:translate-x-[2px] group-hover:text-ink"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M6 3.5L10.5 8 6 12.5" />
      </svg>
    </div>
  )
}

function FileItem({
  file,
  selected,
  selecting,
  focused,
  onFocus,
  onClick,
  onToggle,
  onOpen,
  onLongPress,
  episode,
  list,
}: ItemProps & {
  file: FolderFile
  selected: boolean
  /** Something is selected somewhere: a finger's tap then selects, instead of playing. */
  selecting: boolean
  onClick: (event: ReactMouseEvent) => void
  onToggle: () => void
  onOpen: (event?: ReactMouseEvent) => void
  onLongPress: () => void
  episode: FolderEpisode | null
  list: boolean
}) {
  const { ref: seen, thumb } = useThumbnail(file)
  const node = useRef<HTMLDivElement | null>(null)
  /**
   * What a finger is doing. The way a click arrived decides what it means —
   * never the width of the window: on a mouse (or a touch laptop's pad) a
   * click selects and a double click opens, as in a file manager; with a
   * finger a tap plays — unless something is selected, then it selects —
   * and a long press selects.
   */
  const press = useRef<{ x: number; y: number; since: number; timer: number | null; long: boolean } | null>(null)
  const wasTouch = useRef(false)
  const stopPress = () => {
    if (press.current?.timer) window.clearTimeout(press.current.timer)
    if (press.current) press.current.timer = null
  }
  useEffect(() => () => stopPress(), [])
  const pointerDown = (event: ReactPointerEvent) => {
    wasTouch.current = event.pointerType === 'touch'
    stopPress()
    if (!wasTouch.current) {
      press.current = null
      return
    }
    const mine = { x: event.clientX, y: event.clientY, since: event.timeStamp, timer: null as number | null, long: false }
    mine.timer = window.setTimeout(rested, LONG_PRESS_MS)
    press.current = mine
  }
  const rested = () => {
    const mine = press.current
    if (!mine) return
    mine.timer = null
    mine.long = true
    haptic('long')
    onLongPress()
  }
  // A page that was busy hears of the finger leaving before the timer had its turn: how long it rested still counts.
  const pointerUp = (event: ReactPointerEvent) => {
    const waiting = Boolean(press.current?.timer)
    stopPress()
    if (waiting && press.current && event.timeStamp - press.current.since >= LONG_PRESS_MS) rested()
  }
  const pointerMove = (event: ReactPointerEvent) => {
    const mine = press.current
    if (mine?.timer && Math.hypot(event.clientX - mine.x, event.clientY - mine.y) > 10) stopPress()
  }
  const click = (event: ReactMouseEvent) => {
    const mine = press.current
    if (!mine) {
      onClick(event)
      return
    }
    press.current = null
    // The press that selected has had its say; the click after it is not a tap.
    if (mine.long) return
    if (selecting) onToggle()
    // The second tap of a double tap is not a second play.
    else if (event.detail < 2) onOpen(event)
  }
  useEffect(() => {
    if (focused) moveFocus(node.current)
  }, [focused])
  const setRef = (element: HTMLDivElement | null) => {
    node.current = element
    seen.current = element
  }
  const duration = thumb?.duration ? formatDuration(thumb.duration) : null
  const ext = extensionOf(file.name)
  const previewSrc = thumb?.url || null
  const common = {
    ref: setRef,
    role: 'option',
    'aria-selected': selected,
    tabIndex: focused ? 0 : -1,
    onFocus,
    onClick: click,
    onDoubleClick: (event: ReactMouseEvent) => {
      if (!wasTouch.current) onOpen(event)
    },
    onPointerDown: pointerDown,
    onPointerMove: pointerMove,
    onPointerUp: pointerUp,
    onPointerCancel: stopPress,
    // A long press would open the system's own menu over the selection.
    onContextMenu: (event: ReactMouseEvent) => {
      if (wasTouch.current) event.preventDefault()
    },
    title: file.path,
  } as const
  const checkbox = (
    <button
      type="button"
      tabIndex={-1}
      aria-label={selected ? `${file.name} abwählen` : `${file.name} auswählen`}
      onClick={(event) => {
        event.stopPropagation()
        // A long press on the tick has already switched it.
        if (press.current?.long) {
          press.current = null
          return
        }
        press.current = null
        onToggle()
      }}
      className="press grid place-items-center rounded-pill"
    >
      <Check on={selected} />
    </button>
  )

  if (list) {
    return (
      <div
        {...common}
        className={`cv-row grid cursor-default grid-cols-[28px_minmax(0,1fr)_auto] [@media(pointer:coarse)]:select-none [@media(pointer:coarse)]:[-webkit-touch-callout:none] items-center gap-[10px] border-t border-line px-[10px] py-[7px] outline-none first:border-t-0 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ink sm:grid-cols-[28px_minmax(0,1fr)_90px_90px_90px_80px] ${
          selected ? 'bg-panel-mid' : 'hover:bg-panel-soft'
        }`}
      >
        {checkbox}
        <span className="flex min-w-0 items-center gap-[8px]">
          <span className="shrink-0 text-ink">
            <KindGlyph kind={file.kind} className="h-[18px] w-[18px]" />
          </span>
          <span className="value min-w-0 truncate text-small text-ink">{file.name}</span>
          {episode ? <EpisodeMark episode={episode} /> : null}
        </span>
        <span className="hidden text-small text-prose sm:inline">{KIND_LABEL[file.kind]}</span>
        <span className="value hidden text-small text-prose sm:inline">{formatBytes(file.size)}</span>
        <span className="value hidden text-small text-prose sm:inline">{dateOf(file.modified)}</span>
        <span className="value text-right text-small text-prose">{duration ?? '—'}</span>
      </div>
    )
  }

  return (
    <div
      {...common}
      className={`cv-tile group relative flex cursor-default flex-col [@media(pointer:coarse)]:select-none [@media(pointer:coarse)]:[-webkit-touch-callout:none] overflow-hidden rounded-card text-left outline-none transition-colors duration-[var(--dur-fast)] focus-visible:ring-2 focus-visible:ring-ink ${
        selected ? 'bg-panel-strong ring-2 ring-inset ring-ink' : 'bg-panel-mid ring-1 ring-inset ring-line hover:bg-panel-strong'
      }`}
    >
      <span className="relative grid aspect-[16/10] place-items-center overflow-hidden bg-panel-strong text-ink">
        {previewSrc ? (
          <img src={previewSrc} alt="" draggable={false} className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]" />
        ) : (
          <span className="flex flex-col items-center gap-[4px] text-ink">
            <KindGlyph kind={file.kind} className="h-[34px] w-[34px]" />
            <span className="value text-micro uppercase tracking-wider text-prose">{ext || KIND_LABEL[file.kind]}</span>
          </span>
        )}
        {episode ? (
          <span className="absolute left-[8px] top-[8px]">
            <EpisodeMark episode={episode} />
          </span>
        ) : null}
        {!selecting && (file.kind === 'video' || file.kind === 'audio') ? (
          // A finger plays with a tap: say so on the picture. A mouse has its double click and no need of this.
          <span aria-hidden className="pointer-events-none absolute bottom-[8px] left-[8px] hidden [@media(pointer:coarse)]:grid">
            <span className="grid h-[32px] w-[32px] place-items-center rounded-pill bg-ink/80 text-on-ink">
              <svg viewBox="0 0 16 16" className="h-[13px] w-[13px] translate-x-[1px]" fill="currentColor">
                <path d="M5 3.6c0-.6.7-1 1.2-.7l6.6 4.1c.5.3.5 1.1 0 1.4L6.2 12.5c-.5.3-1.2-.1-1.2-.7z" />
              </svg>
            </span>
          </span>
        ) : null}
        {duration ? (
          <span className="value absolute bottom-[8px] right-[8px] rounded-nav bg-ink/85 px-[6px] py-[2px] text-micro text-on-ink">{duration}</span>
        ) : null}
        <span
          className={`absolute right-[8px] top-[8px] transition-opacity duration-[var(--dur-fast)] ${
            selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 [@media(pointer:coarse)]:opacity-100'
          }`}
        >
          {checkbox}
        </span>
      </span>
      <span className="flex flex-col gap-[3px] px-[12px] pb-[12px] pt-[9px]">
        <span className="line-clamp-2 text-small font-semibold leading-[1.3] text-ink [overflow-wrap:anywhere]">{file.name}</span>
        <span className="value text-micro text-prose">
          {KIND_LABEL[file.kind]} · {formatBytes(file.size)} · {dateOf(file.modified)}
        </span>
      </span>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* A series' season, as the folder sets it apart                               */
/* -------------------------------------------------------------------------- */

/** The heading over one season's episodes: whose, how many are here, how far along — with a thin line for it. */
function SeriesHeader({ group, list }: { group: SeriesGroup; list: boolean }) {
  const setPanel = useSession((state) => state.setPanel)
  const progress = group.here > 0 ? group.seenHere / group.here : 0
  // „von n“ only where the season has its number; else what the Merkliste has seen, and no more.
  const meta = group.total ? `${group.here} hier · ${group.seen} von ${group.total} gesehen` : `${group.here} hier · ${group.seen} gesehen`
  return (
    <div role="presentation" className={list ? 'flex flex-col gap-[6px] border-t border-line bg-panel-soft px-[10px] py-[9px] first:border-t-0' : 'flex flex-col gap-[6px]'}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-[12px] gap-y-[2px]">
        <span className="min-w-0 truncate text-body font-semibold text-ink">
          <button
            type="button"
            onClick={() => {
              requestOpenSeries(group.item.id)
              setPanel('merkliste')
            }}
            title={`„${group.item.title}“ in „Serien“ öffnen`}
            className="press text-left decoration-rule underline-offset-[3px] hover:underline"
          >
            {group.item.title}
          </button>
          <span className="font-normal text-prose"> · {seasonFolderName(group.season)}</span>
        </span>
        <span className="value shrink-0 text-micro text-prose">{meta}</span>
      </div>
      <div aria-hidden className="h-[3px] overflow-hidden rounded-pill bg-line">
        <div className="h-full rounded-pill bg-ink" style={{ width: `${Math.round(progress * 100)}%` }} />
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* The folders before this one                                                 */
/* -------------------------------------------------------------------------- */

/** „Zuletzt“: the few folders looked at before, to open again with a click — the browser asks again for each. */
function RecentMenu({ folders, onOpen }: { folders: DirectoryHandle[]; onOpen: (handle: DirectoryHandle) => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return undefined
    const away = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
    }
    document.addEventListener('mousedown', away)
    window.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('mousedown', away)
      window.removeEventListener('keydown', escape, true)
    }
  }, [open])
  if (folders.length === 0) return null
  return (
    <span ref={box} className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)} className={`${linkClass} text-small`}>
        Zuletzt
      </button>
      {open ? (
        <div role="menu" aria-label="Zuletzt geöffnete Ordner" className="drop elevate-lift absolute right-0 top-full z-30 mt-[6px] flex min-w-[200px] max-w-[320px] flex-col rounded-card bg-raised p-[6px] ring-1 ring-inset ring-rule">
          {folders.map((handle, index) => (
            <button
              key={`${handle.name}-${index}`}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                onOpen(handle)
              }}
              className="press truncate rounded-nav px-[10px] py-[7px] text-left text-small text-ink hover:bg-panel-soft"
            >
              {handle.name}
            </button>
          ))}
        </div>
      ) : null}
    </span>
  )
}

/* -------------------------------------------------------------------------- */
/* The sheet a phone gets for what the bar no longer has room for              */
/* -------------------------------------------------------------------------- */

/**
 * Episodes lying loose in Drive that the Merkliste knows by name: one click
 * puts them where they belong — „Sondra/Serien/<Titel>/Staffel n“, each
 * noted with its episode — so nobody has to open a dialog, pick a series and
 * number the files. What the names do not make clear stays where it is.
 */
function FilingOffer({ files, onDone }: { files: FolderFile[]; onDone: (where: string, count: number) => void }) {
  const merk = useMerkView()
  const groups = useMemo(() => unfiledEpisodes(files, merk), [files, merk])
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const total = groups.reduce((sum, group) => sum + group.files.length, 0)
  if (total === 0 && !busy) return null

  const run = async () => {
    setProblem(null)
    let done = 0
    setBusy({ done, total })
    try {
      for (const group of groups) {
        await fileIntoSeason(
          group.files.map((entry) => ({ id: entry.file.drive!.id, parent: entry.file.drive!.parent, hint: { series: group.item.id, season: group.season, episode: entry.episode } })),
          { title: group.item.title, season: group.season, onProgress: (count) => setBusy({ done: done + count, total }) },
        )
        done += group.files.length
      }
      onDone('Sondra/Serien', done)
    } catch (error) {
      setProblem(error instanceof DriveError ? DRIVE_PROBLEM[error.code] : error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(null)
    }
  }

  return (
    <section aria-labelledby="ordner-einordnen" className="flex flex-col gap-[10px] rounded-card bg-panel-soft p-[14px] sm:p-[16px]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-[16px] gap-y-[6px]">
        <h3 id="ordner-einordnen" className="m-0 text-body font-semibold text-ink">
          {total} {total === 1 ? 'Folge liegt' : 'Folgen liegen'} noch lose
        </h3>
        <Button type="button" size="sm" disabled={busy !== null} onClick={() => void run()}>
          {busy ? `Ordnet ein … ${busy.done} von ${busy.total}` : 'Einordnen'}
        </Button>
      </div>
      <p className="m-0 text-small text-prose">
        {groups.map((group) => `${group.item.title}${group.season === 0 ? ' (Filme)' : `, Staffel ${group.season}`}: ${group.files.length}`).join('; ')}. Sie kommen nach „Sondra/Serien/Titel/Staffel“ in Ihrem Drive, nichts wird umbenannt.
      </p>
      {problem ? (
        <p role="alert" className="m-0 text-small text-danger">
          {problem}
        </p>
      ) : null}
    </section>
  )
}

/* -------------------------------------------------------------------------- */
/* Series the folder holds that the Merkliste does not know                    */
/* -------------------------------------------------------------------------- */

const IGNORED_KEY = 'sondra:ordner:ignoriert'

function readIgnored(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(IGNORED_KEY) ?? '[]') as unknown
    return new Set(Array.isArray(raw) ? raw.filter((entry): entry is string => typeof entry === 'string') : [])
  } catch {
    return new Set()
  }
}

function describeSeries(series: FoundSeries): string {
  const episodes = series.seasons.reduce((sum, season) => sum + season.episodes.length, 0)
  const seasons = series.seasons.length > 1 ? `, ${series.seasons.length} Staffeln` : ''
  return `${episodes} ${episodes === 1 ? 'Folge' : 'Folgen'}${seasons}`
}

/**
 * The series that lie in the folder and are not on the Merkliste: one click
 * puts them there, so nobody has to type a name, a season or a count. A „no“
 * is kept (by title), and what was just added says so, with the way to it.
 */
function NewSeriesOffer({ files }: { files: FolderFile[] }) {
  const merk = useMerkliste()
  const setPanel = useSession((state) => state.setPanel)
  const [ignored, setIgnored] = useState(readIgnored)
  const [added, setAdded] = useState<{ id: string; title: string }[]>([])
  const { hidden } = useVault()
  // With the list locked every series would look new.
  const found = useMemo(() => (hidden ? [] : findNewSeries(files, merk, ignored)), [files, merk, ignored, hidden])

  const add = (list: FoundSeries[]) => {
    const created = list.map((series) => createMerkItem(seriesToMerkItem(series)))
    setMerkItems((current) => [...created, ...current])
    noteMerkAdded(created.map((item) => item.id))
    setAdded(created.map((item) => ({ id: item.id, title: item.title })))
  }
  const ignore = (series: FoundSeries) => {
    const next = new Set(ignored).add(series.key)
    setIgnored(next)
    try {
      localStorage.setItem(IGNORED_KEY, JSON.stringify([...next]))
    } catch {
      // Private window: the answer holds until the page closes.
    }
  }

  if (found.length === 0 && added.length === 0) return null
  return (
    <section aria-labelledby="ordner-neu" className="flex flex-col gap-[10px] rounded-card bg-panel-soft p-[14px] sm:p-[16px]">
      {found.length > 0 ? (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-x-[16px] gap-y-[6px]">
            <h3 id="ordner-neu" className="m-0 text-body font-semibold text-ink">
              {found.length === 1 ? 'Eine Serie erkannt' : `${found.length} Serien erkannt`}
            </h3>
            {found.length > 1 ? (
              <Button type="button" size="sm" onClick={() => add(found)}>
                Alle zu meinen Serien
              </Button>
            ) : null}
          </div>
          <p className="m-0 text-small text-prose">An den Dateinamen erkannt. Unter „Serien“ weiss Sondra, wie weit Sie sind, und spielt die nächste Folge.</p>
          <ul className="m-0 flex list-none flex-col divide-y divide-line p-0">
            {found.map((series) => (
              <li key={series.key} className="flex flex-wrap items-center justify-between gap-x-[16px] gap-y-[6px] py-[8px] first:pt-0 last:pb-0">
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-body font-semibold text-ink">{series.title}</span>
                  <span className="value text-small text-prose">{describeSeries(series)}</span>
                </span>
                <span className="flex shrink-0 items-center gap-[12px]">
                  <button type="button" onClick={() => ignore(series)} className="press rounded-nav text-small text-prose underline decoration-rule underline-offset-[3px] hover:text-ink">
                    Nicht fragen
                  </button>
                  <Button type="button" size="sm" variant={found.length > 1 ? 'quiet' : 'primary'} onClick={() => add([series])}>
                    Zu meinen Serien
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {added.length > 0 ? (
        <p role="status" className="rise m-0 flex flex-wrap items-center gap-x-[12px] text-small text-prose">
          <span>{added.length === 1 ? `„${added[0].title}“ steht jetzt unter „Serien“.` : `${added.length} Serien hinzugefügt.`}</span>
          <button
            type="button"
            onClick={() => {
              if (added.length === 1) requestOpenSeries(added[0].id)
              setPanel('merkliste')
            }}
            className="press rounded-nav font-semibold text-ink underline decoration-rule underline-offset-[3px]"
          >
            Ansehen
          </button>
        </p>
      ) : null}
    </section>
  )
}

/**
 * A bottom sheet, phones only: the rest of the bar — which kind, which order,
 * the other folders — behind one button, so the files start higher on a small
 * screen. Beside a mouse, from `sm`, all of it stays in the bar and this is
 * never drawn. It keeps focus inside, closes on Escape and on the backdrop,
 * and gives focus back to what opened it.
 */
function FolderSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const focusable = () => [...(box.current?.querySelectorAll<HTMLElement>('button, select, input, [href]') ?? [])].filter((node) => !node.hasAttribute('disabled'))
    focusable()[0]?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
        return
      }
      if (event.key !== 'Tab') return
      const nodes = focusable()
      if (nodes.length === 0) return
      const first = nodes[0]
      const last = nodes[nodes.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      before?.focus?.()
    }
  }, [onClose])
  return createPortal(
    <div className="sm:hidden">
      <div className="fixed inset-0 z-40 bg-ink/50" onClick={onClose} aria-hidden />
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="sheet fixed inset-x-0 bottom-0 z-50 flex max-h-[82vh] flex-col overflow-hidden rounded-t-[20px] bg-canvas text-prose shadow-2xl ring-1 ring-rule/70"
      >
        <div className="flex items-center justify-between gap-[12px] border-b border-rule/60 px-[18px] py-[12px]">
          <p className="display-sm">{title}</p>
          <button type="button" onClick={onClose} aria-label="Schliessen" className="press grid h-[32px] w-[32px] place-items-center rounded-pill text-muted hover:text-ink">
            <svg viewBox="0 0 16 16" className="h-[14px] w-[14px]" fill="none" aria-hidden>
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-[18px] py-[16px] pb-[calc(18px+var(--edge-bottom))]">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

/* -------------------------------------------------------------------------- */
/* „Weiterschauen“                                                             */
/* -------------------------------------------------------------------------- */

function ContinueRow({ files, onPlay }: { files: FolderFile[]; onPlay: (queue: FolderEpisode[]) => void }) {
  const merk = useMerkView()
  const setPanel = useSession((state) => state.setPanel)
  const series = useMemo(() => folderSeries(files, merk), [files, merk])
  if (series.length === 0) return null
  return (
    <section aria-labelledby="ordner-weiter" className="flex flex-col gap-[10px]">
      <h3 id="ordner-weiter" className="m-0 text-body font-semibold text-ink">
        Weiterschauen
      </h3>
      <div className="grid grid-cols-1 gap-[10px] sm:grid-cols-2 lg:grid-cols-3">
        {series.slice(0, 6).map((entry) => {
          const next = entry.next!
          const total = episodesInSeason(entry.item, next.season)
          const more = entry.queue.length - 1
          return (
            <div key={entry.item.id} className="flex flex-row items-center justify-between gap-[12px] rounded-card bg-panel-mid p-[12px] ring-1 ring-inset ring-line sm:flex-col sm:items-stretch sm:justify-start sm:gap-[10px] sm:p-[14px]">
              <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
                <button
                  type="button"
                  onClick={() => {
                    requestOpenSeries(entry.item.id)
                    setPanel('merkliste')
                  }}
                  title={`„${entry.item.title}“ in „Serien“ öffnen`}
                  className="press truncate text-left text-body font-semibold text-ink decoration-rule underline-offset-[3px] hover:underline"
                >
                  {entry.item.title}
                </button>
                <span className="text-small text-prose">
                  Staffel <span className="value">{next.season}</span> · Folge <span className="value">{next.episode}</span>
                  {total ? (
                    <>
                      {' '}
                      von <span className="value">{total}</span>
                    </>
                  ) : null}
                </span>
                <span className="value hidden truncate text-micro text-prose sm:block" title={next.file.path}>
                  {next.file.name}
                </span>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-x-[12px] gap-y-[6px]">
                <Button type="button" size="sm" onClick={() => onPlay(entry.queue)}>
                  <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="currentColor" aria-hidden>
                    <path d="M5 3.6c0-.6.7-1 1.2-.7l6.6 4.1c.5.3.5 1.1 0 1.4L6.2 12.5c-.5.3-1.2-.1-1.2-.7z" />
                  </svg>
                  Abspielen
                </Button>
                <span className="hidden text-small text-prose sm:inline">{more > 0 ? `danach ${more} weitere aus dem Ordner` : 'die letzte ungesehene hier'}</span>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

/* -------------------------------------------------------------------------- */
/* „Doppelte finden“                                                           */
/* -------------------------------------------------------------------------- */

function DuplicatesSection({
  state,
  onCancel,
  onSelect,
  onClose,
}: {
  state: { running: { done: number; total: number } | null; report: DuplicateReport | null; error: string | null }
  onCancel: () => void
  onSelect: () => void
  onClose: () => void
}) {
  const [open, setOpen] = useState(false)
  const { running, report, error } = state
  return (
    <section aria-labelledby="ordner-doppelt" className="flex flex-col gap-[10px] border-t border-line pt-[14px]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-[16px] gap-y-[4px]">
        <h3 id="ordner-doppelt" className="m-0 text-body font-semibold text-ink">
          Doppelte Dateien
        </h3>
        {!running ? (
          <button type="button" onClick={onClose} className={`${linkClass} text-small`}>
            Schliessen
          </button>
        ) : null}
      </div>
      {running ? (
        <div role="status" className="flex flex-wrap items-center gap-x-[14px] gap-y-[6px] text-small text-prose">
          <span>
            Vergleicht <span className="value">{running.done}</span> von <span className="value">{running.total}</span> Dateien gleicher Grösse …
          </span>
          <button type="button" onClick={onCancel} className={`${linkClass} text-small`}>
            Abbrechen
          </button>
        </div>
      ) : error ? (
        <Notice tone="error" title="Vergleich nicht fertig">
          {error}
        </Notice>
      ) : report && report.groups.length === 0 ? (
        <p role="status" className="text-small text-prose">
          Keine doppelten Dateien{report.read ? ` — ${report.read} Dateien gleicher Grösse verglichen, alle verschieden` : ''}.
        </p>
      ) : report ? (
        <div className="flex flex-col gap-[10px]">
          <p role="status" className="text-small text-prose">
            <span className="font-semibold text-ink">
              {copiesOf(report).length} {copiesOf(report).length === 1 ? 'Kopie' : 'Kopien'}
            </span>{' '}
            in {report.groups.length} {report.groups.length === 1 ? 'Gruppe' : 'Gruppen'}, zusammen{' '}
            <span className="value">{formatBytes(report.spare)}</span>. Behalten wird je Gruppe die Datei ohne „(1)“ oder „Kopie“ im
            Namen, sonst die älteste.
          </p>
          <div className="flex flex-wrap items-center gap-x-[14px] gap-y-[6px]">
            <Button type="button" size="sm" variant="quiet" onClick={onSelect}>
              Kopien auswählen
            </Button>
            <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} className={`${linkClass} text-small`}>
              {open ? 'Gruppen verbergen' : 'Gruppen zeigen'}
            </button>
          </div>
          <Fold open={open}>
            <ul className="flex flex-col">
              {report.groups.map((group) => (
                <li key={group.files[0].path} className="flex flex-col gap-[2px] border-t border-line py-[8px] first:border-t-0">
                  <span className="text-micro text-prose">
                    <span className="value">{formatBytes(group.size)}</span> · {group.whole ? 'Byte für Byte gleich' : 'an 32 Stellen gleich'}
                  </span>
                  {group.files.map((file, index) => (
                    <span key={file.path} className="flex items-baseline gap-[8px] text-small">
                      <span className={`shrink-0 text-micro ${index === 0 ? 'font-semibold text-ink' : 'text-prose'}`}>{index === 0 ? 'Behalten' : 'Kopie'}</span>
                      <span className={`value min-w-0 truncate ${index === 0 ? 'text-ink' : 'text-prose'}`} title={file.path}>
                        {file.path}
                      </span>
                    </span>
                  ))}
                </li>
              ))}
            </ul>
          </Fold>
        </div>
      ) : null}
    </section>
  )
}

/* -------------------------------------------------------------------------- */
/* The page                                                                    */
/* -------------------------------------------------------------------------- */

export function FolderPanel() {
  const { scan, dir, selected, anchor } = useFolder()
  const setPanel = useSession((state) => state.setPanel)
  const log = useSession((state) => state.log)
  const { ingest } = useIngestFiles()
  const merk = useMerkView()
  const drive = useDrive((state) => driveLinked(state))
  const driveConfigured = useDrive((state) => state.configured)
  const fromDrive = scan?.source === 'drive'

  const [prefs, setPrefs] = useState<Preferences>(readPrefs)
  const [filter, setFilter] = useState<KindFilter>('alle')
  /** Hide what the Merkliste has seen; show only what came since the visit before this one. */
  const [onlyUnseen, setOnlyUnseen] = useState(false)
  const [onlyNew, setOnlyNew] = useState(false)
  /** When the folder was looked at last time, before this visit; null on a first one. */
  const [since, setSince] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [focusIndex, setFocusIndex] = useState(0)
  const scanning = useFolder((state) => state.scanning)
  const remembered = useFolder((state) => state.remembered)
  const recent = useFolder((state) => state.recent)
  const [problem, setProblem] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [dupes, setDupes] = useState<{ running: { done: number; total: number } | null; report: DuplicateReport | null; error: string | null } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<FolderFile[] | null>(null)
  /** What went into the bin last, to take back with one click. */
  const [binned, setBinned] = useState<Binned[] | null>(null)
  /** The bin to look into, and how many files lie in the one of this folder. */
  const [binOpen, setBinOpen] = useState(false)
  const [binCount, setBinCount] = useState(0)
  const [subtitling, setSubtitling] = useState<FolderFile[] | null>(null)
  /** The phone's sheet for kind, order and the other folders; and the Drive note, folded on a phone. */
  const [sheetOpen, setSheetOpen] = useState(false)
  const [noteOpen, setNoteOpen] = useState(false)
  /** „Weitere … zeigen“ presses itself when it comes into view: a long folder is one list to scroll, not pages to click through. */
  const moreRef = useRef<HTMLButtonElement | null>(null)
  useEffect(() => setBinned(null), [scan?.handle])
  useEffect(() => {
    setBinCount(0)
    if (!scan?.handle || scan.source === 'drive') return
    let current = true
    void countBin(scan.handle).then((count) => current && setBinCount(count)).catch(() => undefined)
    return () => {
      current = false
    }
  }, [scan?.handle, scan?.source])
  const [deleting, setDeleting] = useState(false)
  const [zipping, setZipping] = useState(false)
  /** Files on their way from Drive for the session or a ZIP. */
  const [fetchingFiles, setFetchingFiles] = useState<string | null>(null)
  /** Episodes in Drive being filed into a series' season. */
  const [filing, setFiling] = useState<FolderFile[] | null>(null)
  /** File currently open in the inline/modal preview. */
  const pickerRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  /** A folder remembers how it was set, and when it was last looked at. */
  const memoryKey = scan ? folderKey(scan.name, scan.source) : null
  useEffect(() => {
    if (!memoryKey) return
    try {
      setPrefs(prefsFor(DEFAULT_PREFS, memoryKey, localStorage))
      setSince(lastVisit(memoryKey, Date.now(), localStorage))
    } catch {
      /* storage blocked: the settings of the moment */
    }
    setOnlyUnseen(false)
    setOnlyNew(false)
  }, [memoryKey])

  const updatePrefs = (patch: Partial<Preferences>) =>
    setPrefs((current) => {
      const next = { ...current, ...patch }
      try {
        savePrefs(memoryKey, next, localStorage)
      } catch {
        /* only a convenience */
      }
      return next
    })

  // Automatically load Drive or remembered folder when connected or already permitted — once each. A folder
  // that has since gone, or a Drive that does not answer, ends the attempt with `scanning` back to null, which
  // runs this effect again: without the note of what was tried it would go on trying for good.
  const triedHandle = useRef<unknown>(null)
  const triedDrive = useRef(false)
  useEffect(() => {
    if (scan || scanning) return
    if (drive) {
      if (!triedDrive.current) {
        triedDrive.current = true
        void readDriveFolder().catch(() => {})
      }
      return
    }
    triedDrive.current = false
    if (canPickFolder) {
      void lookUpRemembered().then(async (handle) => {
        if (!handle || triedHandle.current === handle) return
        triedHandle.current = handle
        if (await allowed(handle, 'read', false)) void readFolder(handle).catch(() => {})
      })
    }
  }, [scan, scanning, drive])

  useEffect(() => {
    setLimit(PAGE)
    setFocusIndex(0)
  }, [dir, filter, query, prefs.deep, prefs.sort, prefs.descending, prefs.group, onlyUnseen, onlyNew])

  const read = async (handle: DirectoryHandle) => {
    setProblem(null)
    setNote(null)
    setDupes(null)
    try {
      await readFolder(handle)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Der Ordner liess sich nicht lesen.')
    }
  }

  const choose = async () => {
    if (!canPickFolder) {
      pickerRef.current?.click()
      return
    }
    try {
      const handle = await pickFolder()
      if (handle) await read(handle)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Der Ordner liess sich nicht öffnen.')
    }
  }

  /** Sondra's folder in Drive. On the website the click may sign in first. */
  const chooseDrive = async () => {
    setProblem(null)
    setNote(null)
    setDupes(null)
    try {
      await readDriveFolder()
    } catch (error) {
      setProblem(error instanceof DriveError ? DRIVE_PROBLEM[error.code] : error instanceof Error ? error.message : 'Google Drive liess sich nicht lesen.')
    }
  }

  /** The files on this device, fetched from Drive first where they lie there. */
  const filesHere = async (files: FolderFile[]): Promise<File[] | null> => {
    if (files.every((file) => file.file)) return files.map((file) => file.file!)
    const total = files.reduce((sum, file) => sum + file.size, 0)
    let before = 0
    const out: File[] = []
    try {
      for (const file of files) {
        setFetchingFiles(`Lädt aus Drive … ${total ? Math.round((before / total) * 100) : 0} %`)
        out.push(
          await fileHere(file, (loaded) => setFetchingFiles(`Lädt aus Drive … ${total ? Math.round(((before + loaded) / total) * 100) : 0} %`)),
        )
        before += file.size
      }
      return out
    } catch (error) {
      setProblem(error instanceof DriveError ? DRIVE_PROBLEM[error.code] : error instanceof Error ? error.message : 'Aus Drive nicht geladen.')
      return null
    } finally {
      setFetchingFiles(null)
    }
  }

  const reopen = async (handle: DirectoryHandle) => {
    if (!(await allowed(handle, 'read', true))) {
      setProblem(`Für „${handle.name}“ hat der Browser den Zugriff nicht erlaubt. Wählen Sie den Ordner neu.`)
      return
    }
    await read(handle)
  }

  /* -- what is shown -------------------------------------------------------- */

  const view = useMemo(
    () =>
      scan
        ? listing(scan, { dir, deep: prefs.deep, filter, query, sort: prefs.sort, descending: prefs.descending })
        : { dirs: [], files: [], counts: { alle: 0, video: 0, audio: 0, image: 0, andere: 0 } },
    [scan, dir, prefs.deep, prefs.sort, prefs.descending, filter, query],
  )
  // The whole view set into series — for the headings, the badges and the counts of the two pills.
  const everything = useMemo(() => groupBySeries(view.files, merk), [view.files, merk])
  const seenHere = useMemo(() => view.files.filter((file) => everything.episodes.get(file.path)?.seen).length, [view.files, everything])
  const newHere = useMemo(() => (since === null ? 0 : view.files.filter((file) => file.modified > since).length), [view.files, since])
  // Then what the two pills leave: „Ungesehen“ hides the episodes the Merkliste has seen — and only those,
  // so a file it cannot tell about is still there — and „Neu“ keeps what came after the last visit.
  const kept = useMemo(
    () =>
      view.files.filter((file) => {
        if (onlyUnseen && everything.episodes.get(file.path)?.seen) return false
        if (onlyNew && since !== null && file.modified <= since) return false
        return true
      }),
    [view.files, everything, onlyUnseen, onlyNew, since],
  )
  /** The one order the page draws, selects a range in and moves through: under series, or as sorted. */
  const grouped = useMemo(() => (prefs.group ? (kept === view.files ? everything : groupBySeries(kept, merk)) : null), [prefs.group, kept, view.files, everything, merk])
  const listed = grouped && grouped.groups.length > 0 ? grouped.ordered : kept
  const shownFiles = listed.slice(0, limit)
  const hasMore = listed.length > limit
  useEffect(() => {
    const button = moreRef.current
    if (!hasMore || !button || typeof IntersectionObserver === 'undefined') return undefined
    const watch = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setLimit((value) => value + PAGE)
      },
      { rootMargin: '900px 0px' },
    )
    watch.observe(button)
    return () => watch.disconnect()
  }, [hasMore, limit])
  const order = useMemo(() => listed.map((file) => file.path), [listed])
  const episodes = everything.episodes
  const byPath = useMemo(() => new Map((scan?.files ?? []).map((file) => [file.path, file])), [scan])
  const chosen = useMemo(() => [...selected].map((path) => byPath.get(path)).filter((file): file is FolderFile => Boolean(file)), [selected, byPath])
  const chosenSize = chosen.reduce((sum, file) => sum + file.size, 0)
  const items = view.dirs.length + shownFiles.length

  const select = (next: Set<string>, nextAnchor: string | null) => useFolder.setState({ selected: next, anchor: nextAnchor })
  /**
   * A folder opens on one click, a file on two — so a double click on a
   * folder, out of habit, landed its second click on whatever took the
   * folder's place, and a film started playing. The rest of the double click
   * that changed the view is not counted; any click of its own is — a first
   * click ends the wait.
   */
  const movedAt = useRef(0)
  const settled = (event?: { detail?: number }) => {
    if ((event?.detail ?? 1) < 2) {
      movedAt.current = 0
      return true
    }
    return performance.now() - movedAt.current > 600
  }
  const goTo = (path: string) => {
    movedAt.current = performance.now()
    useFolder.setState({ dir: path })
    setQuery('')
  }

  /* -- what can be done ----------------------------------------------------- */

  const media = (files: FolderFile[]) => files.filter((file) => file.kind === 'video' || file.kind === 'audio')

  const play = (files: FolderFile[], replace: boolean) => playFiles(files, replace)

  const open = async (file: FolderFile) => {
    if (file.kind === 'video' || file.kind === 'audio') return play([file], false)
    const here = await filesHere([file])
    if (!here) return
    const count = await ingest(here, fromDrive ? 'aus Google Drive geöffnet' : 'aus dem Ordner geöffnet')
    if (count > 0 && file.kind === 'image') setPanel('images')
    else if (count > 0) setNote(`${file.name} ist jetzt in der Sitzung.`)
  }

  const intoSession = async (files: FolderFile[]) => {
    const here = await filesHere(files)
    if (!here) return
    const count = await ingest(here, fromDrive ? 'aus Google Drive geöffnet' : 'aus dem Ordner geöffnet')
    setNote(count > 0 ? `${count} ${count === 1 ? 'Datei' : 'Dateien'} in der Sitzung — oben rechts im Dateimenü.` : 'Keine davon lässt sich in der Sitzung bearbeiten.')
  }

  const saveZip = async (files: FolderFile[]) => {
    setZipping(true)
    try {
      const here = await filesHere(files)
      if (!here) return
      const entries = await Promise.all(here.map(async (file, index) => ({ name: files[index].path, data: new Uint8Array(await file.arrayBuffer()) })))
      saveBytes(createZip(uniqueEntryNames(entries)), `${scan?.name ?? 'ordner'}-auswahl.zip`, 'application/zip')
    } catch (error) {
      setProblem(error instanceof Error ? `ZIP nicht erstellt: ${error.message}` : 'ZIP nicht erstellt.')
    } finally {
      setZipping(false)
    }
  }

  const reallyDelete = async (files: FolderFile[], intoBin = false) => {
    if (scan?.source === 'drive') {
      setDeleting(true)
      try {
        const byId = new Map(files.flatMap((file) => (file.drive ? [[file.drive.id, file] as const] : [])))
        const { trashed, failed } = await trashDriveFiles([...byId.keys()])
        const gone = new Set(trashed.map((id) => byId.get(id)!.path))
        useFolder.setState((state) => ({
          scan: state.scan ? withoutFiles(state.scan, gone) : null,
          selected: new Set([...state.selected].filter((path) => !gone.has(path))),
        }))
        log('ordner', `${trashed.length} ${trashed.length === 1 ? 'Datei' : 'Dateien'} in Drive in den Papierkorb gelegt`)
        if (failed.length > 0) setProblem(`${failed.length} nicht gelöscht: ${byId.get(failed[0].id)?.name ?? ''} — ${failed[0].reason}`)
        else setNote(`${trashed.length} ${trashed.length === 1 ? 'Datei' : 'Dateien'} im Papierkorb von Google Drive.`)
      } catch (error) {
        setProblem(error instanceof DriveError ? DRIVE_PROBLEM[error.code] : error instanceof Error ? error.message : String(error))
      } finally {
        setDeleting(false)
        setConfirmDelete(null)
      }
      return
    }
    if (!scan?.handle) return
    setDeleting(true)
    try {
      if (!(await allowed(scan.handle, 'readwrite', true))) {
        setProblem('Der Browser hat das Ändern des Ordners nicht erlaubt — es wurde nichts gelöscht.')
        return
      }
      if (intoBin) {
        const result = await binFiles(scan.handle, files)
        const gone = new Set(result.binned.map((item) => item.file.path))
        useFolder.setState((state) => ({
          scan: state.scan ? withoutFiles(state.scan, gone) : null,
          selected: new Set([...state.selected].filter((path) => !gone.has(path))),
        }))
        setDupes(null)
        setBinned(result.binned.length > 0 ? result.binned : null)
        setBinCount((count) => count + result.binned.length)
        log('ordner', `${result.binned.length} ${result.binned.length === 1 ? 'Datei' : 'Dateien'} in den Papierkorb „${BIN_NAME}“ gelegt`)
        if (result.failed.length > 0) setProblem(`${result.failed.length} nicht verschoben: ${result.failed[0].file.name} — ${result.failed[0].reason}`)
        else setNote(`${result.binned.length} ${result.binned.length === 1 ? 'Datei' : 'Dateien'} im Ordner „${BIN_NAME}“.`)
        return
      }
      const { deleted, failed } = await deleteFiles(files)
      const gone = new Set(deleted.map((file) => file.path))
      useFolder.setState((state) => ({
        scan: state.scan ? withoutFiles(state.scan, gone) : null,
        selected: new Set([...state.selected].filter((path) => !gone.has(path))),
      }))
      setDupes(null)
      log('ordner', `${deleted.length} ${deleted.length === 1 ? 'Datei' : 'Dateien'} gelöscht (${formatBytes(deleted.reduce((sum, file) => sum + file.size, 0))})`)
      if (failed.length > 0) setProblem(`${failed.length} nicht gelöscht: ${failed[0].file.name} — ${failed[0].reason}`)
      else setNote(`${deleted.length} ${deleted.length === 1 ? 'Datei' : 'Dateien'} gelöscht.`)
    } finally {
      setDeleting(false)
      setConfirmDelete(null)
    }
  }

  /** The files of the last „In den Papierkorb“ back where they lay, and the folder read again. */
  const undoBin = async () => {
    if (!scan?.handle || !binned) return
    setDeleting(true)
    try {
      const { restored, failed } = await restoreBinned(scan.handle, binned)
      setBinned(failed.length > 0 ? failed.map((entry) => entry.item) : null)
      setBinCount((count) => Math.max(0, count - restored.length))
      log('ordner', `${restored.length} ${restored.length === 1 ? 'Datei' : 'Dateien'} aus dem Papierkorb zurückgelegt`)
      // Read again, but stay in the folder one was in.
      const here = useFolder.getState().dir
      await read(scan.handle)
      useFolder.setState({ dir: here })
      if (failed.length > 0) setProblem(`${failed.length} nicht zurückgelegt: ${failed[0].item.file.name} — ${failed[0].reason}`)
      else setNote(`${restored.length} ${restored.length === 1 ? 'Datei' : 'Dateien'} zurückgelegt.`)
    } finally {
      setDeleting(false)
    }
  }

  const runDuplicates = async () => {
    if (!scan) return
    const controller = new AbortController()
    abortRef.current = controller
    setDupes({ running: { done: 0, total: 0 }, report: null, error: null })
    try {
      const report = await findDuplicates(scan.files, {
        signal: controller.signal,
        onProgress: (done, total) => setDupes({ running: { done, total }, report: null, error: null }),
      })
      setDupes({ running: null, report, error: null })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') setDupes(null)
      else setDupes({ running: null, report: null, error: error instanceof Error ? error.message : String(error) })
    }
  }

  /* -- keys ------------------------------------------------------------------- */

  const columns = useCallback(() => {
    const options = listRef.current?.querySelectorAll<HTMLElement>('[role=option]')
    if (!options || options.length === 0) return 1
    const top = options[0].offsetTop
    let count = 0
    for (const option of options) {
      if (option.offsetTop !== top) break
      count += 1
    }
    return Math.max(1, count)
  }, [])

  const fileAt = (index: number) => (index >= view.dirs.length ? shownFiles[index - view.dirs.length] : null)

  const onKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (items === 0) return
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns(), ArrowUp: -columns() }[event.key]
    if (step !== undefined) {
      event.preventDefault()
      const next = Math.min(items - 1, Math.max(0, focusIndex + (prefs.view === 'liste' && Math.abs(step) !== 1 ? Math.sign(step) : step)))
      setFocusIndex(next)
      const file = fileAt(next)
      if (event.shiftKey && file) select(clickSelect(selected, order, anchor ?? file.path, file.path, { toggle: false, range: true }).selected, anchor ?? file.path)
      return
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      setFocusIndex(event.key === 'Home' ? 0 : items - 1)
      return
    }
    if (event.key === ' ') {
      event.preventDefault()
      const file = fileAt(focusIndex)
      if (file) select(clickSelect(selected, order, anchor, file.path, { toggle: true, range: event.shiftKey }).selected, file.path)
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      const file = fileAt(focusIndex)
      if (file) void open(file)
      else if (view.dirs[focusIndex]) goTo(view.dirs[focusIndex].path)
      return
    }
    if ((event.key === 'a' || event.key === 'A') && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      select(new Set(order), order[0] ?? null)
      return
    }
    if (event.key === 'Escape' && selected.size > 0) {
      event.preventDefault()
      event.stopPropagation()
      select(new Set(), null)
      return
    }
    if (event.key === 'Backspace' && dir) {
      event.preventDefault()
      goTo(dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : '')
    }
  }

  /* -- before a folder ---------------------------------------------------------- */

  const fallbackInput = (
    <input
      ref={pickerRef}
      type="file"
      multiple
      hidden
      {...{ webkitdirectory: '' }}
      onChange={(event) => {
        const list = event.target.files
        if (list && list.length > 0) takeFileList(list)
        event.target.value = ''
      }}
    />
  )

  if (!scan) {
    return (
      <div className="flex flex-col gap-[20px]">
        {fallbackInput}
        <ToolHead panel="folder" title="Ordner" line="Ihre Dateien, aus einem Ordner auf diesem Gerät oder aus Google Drive — ansehen, auswählen, weiterschauen." />
        <EmptyState shapes={['cookie5', 'flower', 'clover']} glyph={<path d="M3.5 18.5v-12h6l2 2.5h9v9.5zM3.5 11.5h17" />} title="Womit fangen wir an?">
          <p className="m-0 text-body leading-[1.55] text-prose">
            Wählen Sie einen Ordner auf diesem Gerät. Sondra zeigt, was darin liegt — Filme und Fotos mit Vorschaubild, Folgen Ihrer
            Serien mit Staffel und Folge — und Sie wählen aus, was abgespielt, bearbeitet oder gespeichert wird. Gelesen wird nur, was Sie
            ansehen; gesendet wird nichts.
            {driveConfigured
              ? ' Oder den Ordner „Sondra“ in Ihrem Google Drive: von dort abspielen, und was Sie schauen, wird unter „Serien“ abgehakt.'
              : ''}
          </p>
          {scanning ? (
            <div role="status" className="flex flex-wrap items-center gap-x-[14px] gap-y-[6px] text-small text-prose">
              <span>
                Liest den Ordner … <span className="value">{scanning.files}</span> Dateien
              </span>
              <button type="button" onClick={stopReading} className={`${linkClass} text-small`}>
                Abbrechen
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-[10px]">
              <Button type="button" onClick={() => void choose()}>
                <FolderGlyph className="h-[18px] w-[18px]" />
                Ordner wählen
              </Button>
              {remembered ? (
                <Button type="button" variant="quiet" onClick={() => void reopen(remembered)}>
                  „{remembered.name}“ wieder öffnen
                </Button>
              ) : null}
              {recent
                .filter((handle, at) => !(at === 0 && remembered && handle.name === remembered.name))
                .slice(0, 4)
                .map((handle, at) => (
                  <Button key={`${handle.name}-${at}`} type="button" variant="quiet" onClick={() => void reopen(handle)}>
                    „{handle.name}“ öffnen
                  </Button>
                ))}
              {driveConfigured ? (
                <Button type="button" variant="quiet" onClick={() => void chooseDrive()}>
                  <DriveIcon />
                  Aus Google Drive
                </Button>
              ) : null}
            </div>
          )}
          {!canPickFolder ? (
            <p className="text-small leading-[1.5] text-prose">
              In diesem Browser liest Sondra den Ordner einmal ein. Ihn beim nächsten Mal mit einem Klick wieder öffnen und Dateien darin
              löschen geht in Edge, Chrome und der Sondra-App.
            </p>
          ) : null}
          {problem ? (
            <Notice tone="error" title="Hat nicht geklappt">
              {problem}
            </Notice>
          ) : null}
        </EmptyState>
      </div>
    )
  }

  /* -- with a folder ---------------------------------------------------------------- */

  // The folders before this one — not the one open now.
  const otherRecent = recent.filter((handle) => fromDrive || !scan.handle || handle.name !== scan.name)
  const steps = crumbs(scan.name, dir)
  const selectedMedia = media(chosen)
  const empty = view.dirs.length === 0 && listed.length === 0

  /** The shown files in runs of one series' season — null when nothing is set under series. */
  const segments = (() => {
    if (!grouped || grouped.groups.length === 0) return null
    const out: { key: string | null; files: FolderFile[]; start: number }[] = []
    shownFiles.forEach((file, at) => {
      const key = grouped.keyOf.get(file.path) ?? null
      const last = out[out.length - 1]
      if (last && last.key === key) last.files.push(file)
      else out.push({ key, files: [file], start: at })
    })
    return out
  })()
  const groupOf = new Map(everything.groups.map((group) => [group.key, group]))
  const segmentHead = (segment: { key: string | null }, list: boolean) => {
    const group = segment.key ? groupOf.get(segment.key) : null
    if (group) return <SeriesHeader group={group} list={list} />
    return (
      <div role="presentation" className={list ? 'flex items-baseline justify-between border-t border-line bg-panel-soft px-[10px] py-[9px]' : 'flex items-baseline justify-between'}>
        <span className="text-small font-semibold text-ink">Weitere Dateien</span>
        <span className="value text-micro text-prose">{grouped?.rest.length ?? 0}</span>
      </div>
    )
  }
  const fileItem = (file: FolderFile, at: number, list: boolean) => {
    const index = view.dirs.length + at
    const pick = () => select(clickSelect(selected, order, anchor, file.path, { toggle: true, range: false }).selected, file.path)
    return (
      <FileItem
        key={file.path}
        file={file}
        list={list}
        selected={selected.has(file.path)}
        selecting={selected.size > 0}
        episode={episodes.get(file.path) ?? null}
        focused={focusIndex === index}
        onFocus={() => setFocusIndex(index)}
        onClick={(event) => {
          if (!settled(event)) return
          const next = clickSelect(selected, order, anchor, file.path, { toggle: event.ctrlKey || event.metaKey, range: event.shiftKey })
          select(next.selected, next.anchor)
        }}
        onToggle={() => (haptic('tick'), pick())}
        onLongPress={pick}
        onOpen={(event?: ReactMouseEvent) => {
          if (settled(event)) void open(file)
        }}
      />
    )
  }

  // What the bar shows beside a mouse is what the sheet shows on a phone: written once.
  const kindPills = (
    <div role="radiogroup" aria-label="Art" className="flex flex-wrap gap-[6px]">
      {FILTERS.map((entry) => {
        const on = filter === entry.id
        const count = view.counts[entry.id]
        if (entry.id !== 'alle' && count === 0 && !on) return null
        return (
          <button
            key={entry.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => setFilter(entry.id)}
            className={`press rounded-pill px-[12px] py-[6px] text-small font-medium transition-colors duration-[var(--dur-fast)] ${
              on ? 'bg-ink font-semibold text-on-ink' : 'bg-panel-soft text-prose ring-1 ring-inset ring-line hover:bg-panel-mid hover:text-ink'
            }`}
          >
            {entry.label} <span className="value">{count}</span>
          </button>
        )
      })}
    </div>
  )
  const sortControl = (
    <>
      <label className="flex items-center gap-[6px] text-prose">
        Sortieren
        <select
          value={prefs.sort}
          onChange={(event) => updatePrefs({ sort: event.target.value as SortKey })}
          className="sondra-select cursor-pointer appearance-none rounded-nav bg-raised py-[5px] pl-[10px] pr-[28px] text-small text-ink outline-none ring-1 ring-inset ring-line focus:ring-ink"
        >
          {SORTS.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.label}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        onClick={() => updatePrefs({ descending: !prefs.descending })}
        aria-label={prefs.descending ? 'Absteigend — umkehren' : 'Aufsteigend — umkehren'}
        title={prefs.descending ? 'Absteigend' : 'Aufsteigend'}
        className="press grid h-[30px] w-[30px] place-items-center rounded-nav text-ink ring-1 ring-inset ring-line hover:bg-panel-soft"
      >
        <svg viewBox="0 0 16 16" className={`h-4 w-4 transition-transform ${prefs.descending ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M8 3v10M4.5 9.5L8 13l3.5-3.5" />
        </svg>
      </button>
    </>
  )
  const viewToggle = (
    <div role="radiogroup" aria-label="Ansicht" className="flex rounded-pill bg-panel-soft p-[2px] ring-1 ring-inset ring-line">
      {(['kacheln', 'liste'] as const).map((entry) => (
        <button
          key={entry}
          type="button"
          role="radio"
          aria-checked={prefs.view === entry}
          onClick={() => updatePrefs({ view: entry })}
          className={`press rounded-pill px-[12px] py-[4px] text-small ${prefs.view === entry ? 'bg-ink font-semibold text-on-ink' : 'text-prose hover:text-ink'}`}
        >
          {entry === 'kacheln' ? 'Kacheln' : 'Liste'}
        </button>
      ))}
    </div>
  )
  const deepToggle = (
    <label className="flex cursor-pointer items-center gap-[8px] text-prose">
      <input type="checkbox" checked={prefs.deep} onChange={(event) => updatePrefs({ deep: event.target.checked })} className="h-[16px] w-[16px] accent-[var(--color-ink)]" />
      Mit Unterordnern
    </label>
  )
  const pill = (on: boolean) =>
    `press rounded-pill px-[12px] py-[6px] text-small font-medium transition-colors duration-[var(--dur-fast)] ${
      on ? 'bg-ink font-semibold text-on-ink' : 'bg-panel-soft text-prose ring-1 ring-inset ring-line hover:bg-panel-mid hover:text-ink'
    }`
  // Two more ways to look, and only where they mean something: „Ungesehen“ once a seen episode is in view,
  // „Neu“ once there is a file that came after the last visit. Switched on they stay, to be switched off.
  const statePills = (
    <>
      {seenHere > 0 || onlyUnseen ? (
        <button
          type="button"
          aria-pressed={onlyUnseen}
          onClick={() => setOnlyUnseen((value) => !value)}
          title="Was unter „Serien“ als gesehen abgehakt ist, ausblenden"
          className={pill(onlyUnseen)}
        >
          Ungesehen <span className="value">{view.files.length - seenHere}</span>
        </button>
      ) : null}
      {newHere > 0 || onlyNew ? (
        <button
          type="button"
          aria-pressed={onlyNew}
          onClick={() => setOnlyNew((value) => !value)}
          title="Dateien, die seit Ihrem letzten Besuch dazugekommen sind"
          className={pill(onlyNew)}
        >
          Neu <span className="value">{newHere}</span>
        </button>
      ) : null}
    </>
  )
  const groupToggle =
    everything.groups.length > 0 || !prefs.group ? (
      <label className="flex cursor-pointer items-center gap-[8px] text-prose">
        <input type="checkbox" checked={prefs.group} onChange={(event) => updatePrefs({ group: event.target.checked })} className="h-[16px] w-[16px] accent-[var(--color-ink)]" />
        Nach Serie
      </label>
    ) : null
  /** How many of the settings behind „Ansicht“ differ from the usual, for the badge on the phone's button. */
  const changedSettings =
    Number(filter !== 'alle') +
    Number(prefs.sort !== DEFAULT_PREFS.sort) +
    Number(prefs.descending) +
    Number(prefs.view !== DEFAULT_PREFS.view) +
    Number(prefs.deep) +
    Number(!prefs.group) +
    Number(onlyUnseen) +
    Number(onlyNew)

  return (
    <div className="flex flex-col gap-[18px]">
      {fallbackInput}

      {/* Where we are, and the folder itself. */}
      <div className="flex flex-wrap items-center justify-between gap-x-[20px] gap-y-[8px]">
        <nav aria-label="Ordnerpfad" className="flex min-w-0 flex-wrap items-center gap-x-[6px] gap-y-[2px]">
          {steps.map((step, index) => (
            <span key={step.path} className="flex items-center gap-[6px]">
              {index > 0 ? (
                <span aria-hidden className="text-prose">
                  /
                </span>
              ) : null}
              {index === steps.length - 1 ? (
                <h2 aria-current="page" className="m-0 flex items-center gap-[8px] text-subheading font-semibold text-ink">
                  {index === 0 ? fromDrive ? <DriveIcon className="h-[22px] w-[22px]" /> : <FolderGlyph className="h-[22px] w-[22px]" /> : null}
                  {step.label}
                </h2>
              ) : (
                <button type="button" onClick={() => goTo(step.path)} className={`${linkClass} text-body`}>
                  {index === 0 ? fromDrive ? <DriveIcon className="h-[18px] w-[18px]" /> : <FolderGlyph className="h-[18px] w-[18px]" /> : null}
                  {step.label}
                </button>
              )}
            </span>
          ))}
        </nav>
        <span className="flex flex-wrap items-center gap-x-[16px] gap-y-[4px] text-small">
          <span className="value text-prose">
            {scan.files.length} Dateien{scan.truncated ? ' (gekürzt)' : ''}
          </span>
          {/* A phone keeps the bin in sight here and has the rest behind „Ansicht“. */}
          {scan.handle || fromDrive ? (
            <button type="button" onClick={() => setBinOpen(true)} className={`${linkClass} text-small sm:hidden`}>
              Papierkorb{binCount > 0 ? ` (${binCount})` : ''}
            </button>
          ) : null}
          <span className="hidden items-center gap-x-[16px] sm:flex">
            {scan.handle || fromDrive ? (
              <button
                type="button"
                onClick={() => void (fromDrive ? chooseDrive() : reopen(scan.handle!))}
                disabled={Boolean(scanning)}
                className={`${linkClass} text-small`}
              >
                {scanning ? `Liest … ${scanning.files}` : 'Neu einlesen'}
              </button>
            ) : null}
            <button type="button" onClick={() => void choose()} className={`${linkClass} text-small`}>
              {fromDrive ? 'Ordner auf diesem Gerät' : 'Anderer Ordner'}
            </button>
            <RecentMenu folders={otherRecent} onOpen={(handle) => void reopen(handle)} />
            {driveConfigured && !fromDrive ? (
              <button type="button" onClick={() => void chooseDrive()} className={`${linkClass} text-small`}>
                Google Drive
              </button>
            ) : null}
          </span>
        </span>
      </div>

      {fromDrive ? (
        <p className="max-w-[72ch] text-small leading-[1.5] text-prose">
          Der Ordner „Sondra“ in Ihrem Google Drive.
          <span className={noteOpen ? '' : 'hidden sm:inline'}>
            {' '}
            Sondra sieht dort nur, was es selbst abgelegt hat — Heruntergeladenes, Dateien, Projekte. Filme spielen direkt aus Drive; was Sie zu
            Ende schauen, wird unter „Serien“ abgehakt. Gelöschtes landet im Papierkorb von Drive.
          </span>
          <button type="button" aria-expanded={noteOpen} onClick={() => setNoteOpen((value) => !value)} className={`${linkClass} ml-[8px] text-small sm:hidden`}>
            {noteOpen ? 'Weniger' : 'Mehr'}
          </button>
        </p>
      ) : null}

      {scan.truncated ? (
        <Notice tone="warn" title="Sehr grosser Ordner">
          Sondra hat die ersten {scan.files.length} Dateien gelesen und dann aufgehört. Ein Unterordner davon ist schneller.
        </Notice>
      ) : null}

      {fromDrive && dir === '' && !query ? (
        <FilingOffer
          files={scan.files}
          onDone={(where, count) => {
            setNote(`${count} ${count === 1 ? 'Folge' : 'Folgen'} eingeordnet (${where}).`)
            void readDriveFolder().catch(() => undefined)
          }}
        />
      ) : null}

      {dir === '' && !query ? <NewSeriesOffer files={scan.files} /> : null}

      {dir === '' && !query ? <ContinueRow files={scan.files} onPlay={(queue) => play(queue.map((entry) => entry.file), true)} /> : null}

      {/* Find, show, order. A phone gets the search and one button for the rest. */}
      <div className="flex flex-col gap-[10px] border-t border-line pt-[14px]">
        <div className="flex flex-wrap items-center gap-[8px]">
          <div className="hidden flex-wrap items-center gap-[6px] sm:flex">
            {kindPills}
            {statePills}
          </div>
          <span className="hidden flex-1 sm:block" />
          <label className="relative flex min-w-0 flex-1 items-center sm:w-[240px] sm:flex-none">
            <svg viewBox="0 0 16 16" aria-hidden className="pointer-events-none absolute left-[12px] h-4 w-4 text-prose" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
              <circle cx="7" cy="7" r="4.5" />
              <path d="M10.4 10.4L14 14" />
            </svg>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Im Ordner suchen…"
              aria-label="Dateinamen im Ordner und seinen Unterordnern durchsuchen"
              className="w-full rounded-pill border-0 bg-panel-soft py-[7px] pl-[34px] pr-[14px] text-small text-ink outline-none ring-1 ring-inset ring-line placeholder:text-prose hover:bg-panel-mid focus:bg-raised focus:ring-2 focus:ring-ink"
            />
          </label>
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => setSheetOpen(true)}
            className="press inline-flex shrink-0 items-center gap-[6px] rounded-pill bg-panel-soft px-[14px] py-[7px] text-small font-medium text-ink ring-1 ring-inset ring-line hover:bg-panel-mid sm:hidden"
          >
            Ansicht
            {changedSettings > 0 ? <span className="value rounded-pill bg-ink px-[6px] text-micro text-on-ink">{changedSettings}</span> : null}
          </button>
        </div>
        {filter !== 'alle' || onlyUnseen || onlyNew ? (
          <div className="flex flex-wrap gap-[6px] sm:hidden">
            {[
              filter !== 'alle' ? { label: `Nur ${FILTERS.find((entry) => entry.id === filter)?.label}`, off: () => setFilter('alle') } : null,
              onlyUnseen ? { label: 'Nur Ungesehenes', off: () => setOnlyUnseen(false) } : null,
              onlyNew ? { label: 'Nur Neues', off: () => setOnlyNew(false) } : null,
            ].map((chip) =>
              chip ? (
                <button
                  key={chip.label}
                  type="button"
                  onClick={chip.off}
                  aria-label={`${chip.label}: aufheben`}
                  className="press inline-flex items-center gap-[6px] rounded-pill bg-ink px-[12px] py-[5px] text-small font-semibold text-on-ink"
                >
                  {chip.label} <span aria-hidden>✕</span>
                </button>
              ) : null,
            )}
          </div>
        ) : null}
        <div className="hidden flex-wrap items-center gap-x-[16px] gap-y-[8px] text-small sm:flex">
          {sortControl}
          {viewToggle}
          {deepToggle}
          {groupToggle}
          <span className="flex-1" />
          {scan?.handle || fromDrive ? (
            <button type="button" onClick={() => setBinOpen(true)} className={`${linkClass} text-small`}>
              Papierkorb{binCount > 0 ? ` (${binCount})` : ''}
            </button>
          ) : null}
          {!dupes && !fromDrive ? (
            <button type="button" onClick={() => void runDuplicates()} className={`${linkClass} text-small`}>
              Doppelte finden
            </button>
          ) : null}
        </div>
      </div>

      {sheetOpen ? (
        <FolderSheet title="Ansicht und Ordner" onClose={() => setSheetOpen(false)}>
          <div className="flex flex-col gap-[18px]">
            <section className="flex flex-col gap-[8px]">
              <h3 className="m-0 text-small font-semibold text-ink">Zeigen</h3>
              <div className="flex flex-wrap items-center gap-[6px]">
                {kindPills}
                {statePills}
              </div>
            </section>
            <section className="flex flex-col gap-[10px]">
              <h3 className="m-0 text-small font-semibold text-ink">Ordnen</h3>
              <div className="flex flex-wrap items-center gap-x-[16px] gap-y-[10px] text-small">{sortControl}</div>
              <div className="flex flex-wrap items-center gap-x-[16px] gap-y-[10px] text-small">
                {viewToggle}
                {deepToggle}
                {groupToggle}
              </div>
            </section>
            <section className="flex flex-col items-start gap-[12px] border-t border-line pt-[14px]">
              <h3 className="m-0 text-small font-semibold text-ink">Dieser Ordner</h3>
              {scan.handle || fromDrive ? (
                <button
                  type="button"
                  disabled={Boolean(scanning)}
                  onClick={() => {
                    setSheetOpen(false)
                    void (fromDrive ? chooseDrive() : reopen(scan.handle!))
                  }}
                  className={`${linkClass} text-small`}
                >
                  Neu einlesen
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setSheetOpen(false)
                  void choose()
                }}
                className={`${linkClass} text-small`}
              >
                {fromDrive ? 'Ordner auf diesem Gerät' : 'Anderer Ordner'}
              </button>
              {driveConfigured && !fromDrive ? (
                <button
                  type="button"
                  onClick={() => {
                    setSheetOpen(false)
                    void chooseDrive()
                  }}
                  className={`${linkClass} text-small`}
                >
                  Google Drive
                </button>
              ) : null}
              {otherRecent.length > 0 ? (
                <div className="flex flex-col items-start gap-[8px]">
                  <span className="text-small text-prose">Zuletzt geöffnet</span>
                  {otherRecent.map((handle, index) => (
                    <button
                      key={`${handle.name}-${index}`}
                      type="button"
                      onClick={() => {
                        setSheetOpen(false)
                        void reopen(handle)
                      }}
                      className={`${linkClass} text-small`}
                    >
                      „{handle.name}“ öffnen
                    </button>
                  ))}
                </div>
              ) : null}
              {!dupes && !fromDrive ? (
                <button
                  type="button"
                  onClick={() => {
                    setSheetOpen(false)
                    void runDuplicates()
                  }}
                  className={`${linkClass} text-small`}
                >
                  Doppelte finden
                </button>
              ) : null}
            </section>
          </div>
        </FolderSheet>
      ) : null}

      {dupes ? (
        <DuplicatesSection
          state={dupes}
          onCancel={() => abortRef.current?.abort()}
          onClose={() => setDupes(null)}
          onSelect={() => {
            const copies = dupes.report ? copiesOf(dupes.report) : []
            // Shown wherever they are: all files, every subfolder.
            setFilter('alle')
            setQuery('')
            updatePrefs({ deep: true })
            useFolder.setState({ dir: '', selected: new Set(copies.map((file) => file.path)), anchor: copies[0]?.path ?? null })
          }}
        />
      ) : null}

      {note ? (
        <p role="status" className="flex flex-wrap items-baseline gap-x-[12px] text-small text-prose">
          {note}
          {binned && scan?.handle ? (
            <button type="button" disabled={deleting} onClick={() => void undoBin()} className={`${linkClass} text-small`}>
              Rückgängig
            </button>
          ) : null}
          {binned && scan?.handle ? (
            <button type="button" disabled={deleting} onClick={() => setBinOpen(true)} className={`${linkClass} text-small`}>
              Papierkorb ansehen
            </button>
          ) : null}
        </p>
      ) : null}
      {problem ? (
        <Notice tone="error" title="Hat nicht geklappt">
          {problem}
        </Notice>
      ) : null}

      {dir !== '' ? (
        <div className="flex flex-wrap items-center justify-between gap-[8px] border-b border-line pb-[8px]">
          <button
            type="button"
            onClick={() => {
              const parentDir = dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : ''
              goTo(parentDir)
            }}
            className={`${linkClass} inline-flex items-center gap-[6px] text-small font-medium`}
          >
            ← Zurück zu {steps.at(-2)?.label ?? scan.name}
          </button>
          <span className="value text-micro text-prose">
            {view.dirs.length > 0 ? `${view.dirs.length} Ordner · ` : ''}
            {listed.length} {listed.length === 1 ? 'Datei' : 'Dateien'}
          </span>
        </div>
      ) : null}

      {/* The files. */}
      {empty ? (
        <div className="flex flex-col items-start gap-[8px] border-t border-line pt-[16px]">
          <p className="text-body text-prose">
            {query
              ? `Keine Datei heisst wie „${query}“.`
              : filter !== 'alle'
                ? `Hier ist keine Datei der Art „${FILTERS.find((entry) => entry.id === filter)?.label}“.`
                : onlyUnseen
                  ? 'Hier ist nichts Ungesehenes mehr.'
                  : onlyNew
                    ? 'Seit Ihrem letzten Besuch ist hier nichts dazugekommen.'
                    : 'Dieser Ordner ist leer.'}
          </p>
          {query || filter !== 'alle' || onlyUnseen || onlyNew ? (
            <button
              type="button"
              onClick={() => {
                setQuery('')
                setFilter('alle')
                setOnlyUnseen(false)
                setOnlyNew(false)
              }}
              className={`${linkClass} text-small`}
            >
              Alles zeigen
            </button>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col">
          <div
            ref={listRef}
            role="listbox"
            aria-multiselectable
            aria-label={`Dateien in ${steps.at(-1)?.label ?? scan.name}`}
            onKeyDown={onKey}
            className={`touch-manipulation ${
              prefs.view === 'kacheln'
                ? 'flex flex-col gap-[18px]'
                : 'rise-list flex flex-col overflow-hidden rounded-card ring-1 ring-inset ring-line'
            }`}
          >
            {prefs.view === 'kacheln' ? (
              <>
                {view.dirs.length > 0 ? (
                  <div className="flex flex-col gap-[8px]">
                    {shownFiles.length > 0 ? (
                      <div className="flex items-baseline justify-between">
                        <span className="text-small font-semibold text-ink">Ordner</span>
                        <span className="value text-micro text-prose">{view.dirs.length}</span>
                      </div>
                    ) : null}
                    <div className="rise-list grid grid-cols-1 gap-[10px] sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                      {view.dirs.map((entry, index) => (
                        <DirTile
                          key={entry.path}
                          name={entry.name}
                          count={entry.count}
                          size={entry.size}
                          list={false}
                          focused={focusIndex === index}
                          onFocus={() => setFocusIndex(index)}
                          onOpen={(event?: ReactMouseEvent) => {
                            if (settled(event)) goTo(entry.path)
                          }}
                        />
                      ))}
                    </div>
                  </div>
                ) : null}

                {shownFiles.length > 0 ? (
                  segments ? (
                    segments.map((segment) => (
                      <div key={`${segment.key ?? 'rest'}-${segment.start}`} className="flex flex-col gap-[8px]">
                        {segmentHead(segment, false)}
                        <div className="rise-list grid grid-cols-2 gap-[12px] sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                          {segment.files.map((file, at) => fileItem(file, segment.start + at, false))}
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="flex flex-col gap-[8px]">
                      {view.dirs.length > 0 ? (
                        <div className="flex items-baseline justify-between">
                          <span className="text-small font-semibold text-ink">Dateien</span>
                          <span className="value text-micro text-prose">{listed.length}</span>
                        </div>
                      ) : null}
                      <div className="rise-list grid grid-cols-2 gap-[12px] sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                        {shownFiles.map((file, at) => fileItem(file, at, false))}
                      </div>
                    </div>
                  )
                ) : null}
              </>
            ) : (
              <>
                <div
                  aria-hidden
                  className="hidden grid-cols-[28px_minmax(0,1fr)_90px_90px_90px_80px] items-center gap-[10px] bg-panel-soft px-[10px] py-[7px] text-micro font-semibold text-prose sm:grid"
                >
                  <span />
                  <span>Name</span>
                  <span>Art</span>
                  <span>Grösse</span>
                  <span>Geändert</span>
                  <span className="text-right">Dauer</span>
                </div>
                {view.dirs.map((entry, index) => (
                  <DirTile
                    key={entry.path}
                    name={entry.name}
                    count={entry.count}
                    size={entry.size}
                    list
                    focused={focusIndex === index}
                    onFocus={() => setFocusIndex(index)}
                    onOpen={(event?: ReactMouseEvent) => {
                      if (settled(event)) goTo(entry.path)
                    }}
                  />
                ))}
                {segments
                  ? segments.map((segment) => (
                      <Fragment key={`${segment.key ?? 'rest'}-${segment.start}`}>
                        {segmentHead(segment, true)}
                        {segment.files.map((file, at) => fileItem(file, segment.start + at, true))}
                      </Fragment>
                    ))
                  : shownFiles.map((file, at) => fileItem(file, at, true))}
              </>
            )}
          </div>

        </div>
      )}
      {listed.length > limit ? (
        <button
          ref={moreRef}
          type="button"
          onClick={() => setLimit((value) => value + PAGE)}
          className={`${linkClass} self-start text-small`}
        >
          Weitere {Math.min(PAGE, listed.length - limit)} von {listed.length - limit} zeigen
        </button>
      ) : null}
      {!empty ? (
        <p className="text-small text-prose">
          <span className="hidden [@media(hover:hover)_and_(pointer:fine)]:inline">
            Klick wählt, Strg oder ⌘ dazu, Umschalt einen Bereich; Doppelklick oder Enter öffnet. Pfeiltasten und Leertaste gehen auch.
          </span>
          <span className="[@media(hover:hover)_and_(pointer:fine)]:hidden">
            Antippen spielt ab. Das Häkchen oder langes Drücken wählt aus; danach wählt jedes Antippen.
          </span>
        </p>
      ) : null}

      {/* What is selected, and what can be done with it. */}
      {chosen.length > 0 ? (
        <div
          role="region"
          aria-label="Auswahl"
          className="dock elevate-lift sticky bottom-[12px] z-20 flex flex-wrap items-center gap-x-[12px] gap-y-[8px] rounded-card bg-raised px-[14px] py-[10px] ring-1 ring-inset ring-rule"
        >
          <span className="text-small text-ink">
            <span className="font-semibold">{chosen.length} ausgewählt</span> · <span className="value">{formatBytes(chosenSize)}</span>
          </span>
          <span className="flex-1" />
          {selectedMedia.length > 0 ? (
            <Button type="button" size="sm" onClick={() => play(chosen, true)}>
              Abspielen{selectedMedia.length < chosen.length ? ` (${selectedMedia.length})` : ''}
            </Button>
          ) : null}
          {selectedMedia.some((file) => file.file) ? (
            <Button
              type="button"
              size="sm"
              variant="quiet"
              onClick={() => setSubtitling(selectedMedia.filter((file) => file.file))}
              title="Das Sprachmodell hört die Dateien ab und schreibt Name.srt daneben"
            >
              Untertitel erzeugen
            </Button>
          ) : null}
          <PlayOnDeviceButton media={selectedMedia} />
          {fromDrive ? null : <SendToDevicesButton items={chosen.map((file) => ({ file: file.file, path: file.path }))} root={scan.name} />}
          {fromDrive && selectedMedia.length > 0 ? (
            <Button type="button" size="sm" variant="quiet" onClick={() => setFiling(selectedMedia)}>
              In Staffel einordnen{selectedMedia.length < chosen.length ? ` (${selectedMedia.length})` : ''}
            </Button>
          ) : null}
          {fetchingFiles ? (
            <span role="status" className="value text-small text-prose">
              {fetchingFiles}
            </span>
          ) : null}
          <Button type="button" size="sm" variant="quiet" disabled={Boolean(fetchingFiles)} onClick={() => void intoSession(chosen)}>
            In die Sitzung
          </Button>
          <Button type="button" size="sm" variant="quiet" disabled={zipping || Boolean(fetchingFiles)} onClick={() => void saveZip(chosen)}>
            {zipping ? 'Packt …' : 'Als ZIP'}
          </Button>
          {drive && !fromDrive ? (
            <Button
              type="button"
              size="sm"
              variant="quiet"
              onClick={() => saveFilesToDrive(chosen.flatMap((file) => (file.file ? [{ file: file.file, kind: file.kind }] : [])))}
            >
              In Drive
            </Button>
          ) : null}
          {!fromDrive ? (
            <Button type="button" size="sm" variant="quiet" onClick={() => (waitForSafe(chosen.flatMap((file) => (file.file ? [file.file] : []))), setPanel('safe'))}>
              In den Tresor
            </Button>
          ) : null}
          {scan.handle || fromDrive ? (
            <Button type="button" size="sm" variant="quiet" onClick={() => setConfirmDelete(chosen)}>
              Löschen …
            </Button>
          ) : null}
          <button type="button" onClick={() => select(new Set(), null)} className={`${linkClass} text-small`}>
            Auswahl aufheben
          </button>
        </div>
      ) : null}

      {filing ? (
        <SeasonFilingDialog
          files={filing}
          onClose={() => setFiling(null)}
          onFiled={(where, count, path) => {
            setFiling(null)
            setNote(`${count} ${count === 1 ? 'Folge' : 'Folgen'} in ${where}.`)
            // Read again, and show the season's folder with what went there.
            void readDriveFolder().then(() => {
              useFolder.setState({ dir: path, selected: new Set(), anchor: null })
              setNote(`${count} ${count === 1 ? 'Folge' : 'Folgen'} in ${where}.`)
            }, () => undefined)
          }}
        />
      ) : null}

      {subtitling ? (
        <FolderSubtitles
          files={subtitling}
          onClose={() => setSubtitling(null)}
          onWritten={() => {
            // Read again, so the new files turn up beside their films, and stay in the folder one was in.
            const here = useFolder.getState().dir
            if (scan?.handle) void read(scan.handle).then(() => useFolder.setState({ dir: here }))
          }}
        />
      ) : null}

      {binOpen && (scan?.handle || fromDrive) ? (
        <FolderBin
          handle={fromDrive ? undefined : scan?.handle}
          drive={fromDrive}
          onClose={() => setBinOpen(false)}
          onChanged={() => {
            // Read again, so what came back turns up in the list, and stay in the folder one was in.
            const here = useFolder.getState().dir
            if (fromDrive) void readDriveFolder().then(() => useFolder.setState({ dir: here })).catch(() => undefined)
            else if (scan?.handle) {
              void countBin(scan.handle).then(setBinCount).catch(() => undefined)
              void read(scan.handle).then(() => useFolder.setState({ dir: here }))
            }
          }}
        />
      ) : null}

      {confirmDelete ? (
        <DeleteDialog
          files={confirmDelete}
          toBin={fromDrive}
          canBin={!fromDrive && Boolean(scan?.handle)}
          busy={deleting}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={(intoBin) => void reallyDelete(confirmDelete, intoBin)}
        />
      ) : null}

    </div>
  )
}

function DeleteDialog({
  files,
  toBin = false,
  canBin = false,
  busy,
  onCancel,
  onConfirm,
}: {
  files: FolderFile[]
  /** Drive: into its bin, restorable there for 30 days. */
  toBin?: boolean
  /** A folder of this device the browser let us into: Sondra's own bin inside it. */
  canBin?: boolean
  busy: boolean
  onCancel: () => void
  onConfirm: (intoBin: boolean) => void
}): ReactNode {
  const total = files.reduce((sum, file) => sum + file.size, 0)
  return (
    <Dialog open onClose={busy ? () => undefined : onCancel} title={files.length === 1 ? 'Datei löschen?' : `${files.length} Dateien löschen?`} size="md">
      <div className="flex flex-col gap-[16px]">
        <p className="text-body leading-[1.55] text-prose">
          {toBin ? (
            <>
              {files.length === 1 ? 'Sie kommt' : 'Sie kommen'} in den <span className="font-semibold text-ink">Papierkorb von Google Drive</span> und{' '}
              {files.length === 1 ? 'lässt' : 'lassen'} sich dort 30 Tage lang wiederherstellen. Zusammen <span className="value">{formatBytes(total)}</span>.
            </>
          ) : canBin ? (
            <>
              {files.length === 1 ? 'Sie kommt' : 'Sie kommen'} in den Ordner <span className="font-semibold text-ink">{BIN_NAME}</span> in diesem Ordner und{' '}
              {files.length === 1 ? 'lässt' : 'lassen'} sich gleich mit „Rückgängig“ und später unter „Papierkorb“ zurücklegen. Weg ist es erst, wenn Sie es dort endgültig löschen. Zusammen{' '}
              <span className="value">{formatBytes(total)}</span>.
            </>
          ) : (
            <>
              {files.length === 1 ? 'Sie wird' : 'Sie werden'} endgültig aus dem Ordner gelöscht —{' '}
              <span className="font-semibold text-ink">nicht in den Papierkorb</span>. Zusammen <span className="value">{formatBytes(total)}</span>.
            </>
          )}
        </p>
        <ul className="flex max-h-[240px] flex-col overflow-y-auto">
          {files.slice(0, 12).map((file) => (
            <li key={file.path} className="value truncate border-t border-line py-[5px] text-small text-ink first:border-t-0" title={file.path}>
              {file.path}
            </li>
          ))}
          {files.length > 12 ? <li className="border-t border-line py-[5px] text-small text-prose">und {files.length - 12} weitere</li> : null}
        </ul>
        <div className="flex flex-wrap items-center gap-[10px]">
          <Button type="button" disabled={busy} onClick={() => onConfirm(canBin)}>
            {busy ? 'Löscht …' : toBin || canBin ? 'In den Papierkorb' : 'Endgültig löschen'}
          </Button>
          {canBin ? (
            <Button type="button" variant="quiet" disabled={busy} onClick={() => onConfirm(false)}>
              Endgültig löschen
            </Button>
          ) : null}
          <Button type="button" variant="quiet" disabled={busy} onClick={onCancel}>
            Abbrechen
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
