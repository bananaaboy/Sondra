/**
 * The Merkliste tab: what someone is watching, season by season.
 *
 * Each series is a section — its name, where you are, how much of it is
 * seen, and „Weiter mit Folge n" — and its seasons are tiles: a cover, the
 * season's name, a bar for what is seen. Hovering (or focusing) a tile says
 * the rest — how many seen, how many left, which one is next — and a click
 * opens the season itself: every episode as a number to tick off, how many
 * there are, a name and a cover of its own.
 *
 * Nothing here loads anything. „Weiter" hands the entry to the downloader,
 * which looks the episode up the way its own field would; an entry without an
 * address is followed all the same, only without the loading.
 */

import { PAGE_GLYPHS, ShapeArt, ShapeMark, stateShape } from '../ShapeArt'
import { MAIN, merkView, setShown, useActiveProfile, useCoversShown, useMerkView, useLockedCount } from '../../lib/profiles'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import {
  ANYTYPE_PROBLEM,
  anytype,
  anytypeAvailable,
  inStepWithAnytype,
  loadFromAnytype,
  resetAnytypeCache,
  syncMerkliste,
  type AnytypeError,
  type AnytypeStatus,
  type FoundNote,
} from '../../lib/anytype'
import { buildUrlWithEpisode, deriveLinkTitle, parseLinkEpisodeInfo, saveBytes, sourceBadgeForUrl } from '../../lib/download'
import {
  connectDrive,
  DRIVE_PROBLEM,
  DriveError,
  driveLinked,
  openDriveDialog,
  setDriveSetting,
  syncMerklisteNow,
  syncMerklisteWithDrive,
  useDrive,
} from '../../lib/googleDrive'
import { DriveIcon, merkSyncProblemText } from '../GoogleDrive'
import { haptic } from '../../lib/haptics'
import { getLanguageOrder, LANG_LABELS, upgradeWhere } from '../../lib/languages'
import {
  advance,
  calculateBingePlan,
  calculateMerklisteStats,
  caughtUp,
  createMerkItem,
  durationOfEpisode,
  exportMerklisteSqlite,
  allHistory,
  allTags,
  checkLanguageUpgrades,
  checkOnlineUpdates,
  fetchLinkMetadata,
  ignoreUpgrades,
  normalizeAiring,
  onlineNews,
  resetMerkItemFromLink,
  syncMerkItemCanonicalUrl,
  takeOnlineNews,
  type Airing,
  type OnlineNews,
  itemProgress,
  markRange,
  importMerkliste,
  noteMerkAdded,
  noteRemoved,
  partName,
  partOfEpisode,
  partProgress,
  partsOf,
  pickRandomCandidate,
  readMerklisteFile,
  requestBatchLookup,
  requestLookup,
  OPEN_SERIES_EVENT,
  restoreMerkItem,
  revertImport,
  seasonName,
  seasonProgress,
  seasonsOf,
  setMerkItems,
  settle,
  sortMerkItems,
  SORT_OPTIONS,
  takePendingOpen,
  splitSeason,
  storedParts,
  toggleWatched,
  undoWatchHistory,
  updateMerkItem,
  watchedUpTo,
  withParts,
  withSeason,
  type BatchLookupItem,
  type CoverFrame,
  type MerklisteSortOption,
  type MerkPart,
  type MerkSeason,
  type SeasonPart,
  type TileFormat,
  type SavedLinkItem,
  type SavedLinkStatus,
  itemRemainingMinutes,
} from '../../lib/merkliste'
import { REMIND_OPTIONS, WEEKDAY_NAMES } from '../../lib/calendar'
import { APP_BRIDGE, isDiscordRpcEnabled, setDiscordRpcEnabled, updateDiscordPresence } from '../../lib/desktop'
import { newEpisodesAvailable, newEpisodesOn, setNewEpisodesOn } from '../../lib/newEpisodes'
import { canPickFolder, pickFolder, type FolderEpisode } from '../../lib/folder'
import { includeRemembered, playEpisode, readFolder, takeFileList, useEpisodesInFolder, useFolder, useSeriesInFolderCount } from '../../lib/folderLibrary'
import { isAniworldUrl } from '../../lib/download'
import { sendStreamToPlayer } from '../../lib/player'
import { isHlsStream, resolveViaService } from '../../lib/studio'
import {
  fetchAniListCollection,
  getAniListSettings,
  onAniListSettings,
  searchAniListMedia,
  setAniListSettings,
  verifyAniListToken,
  type AniListSettings,
} from '../../lib/anilist'
import { sendAppNotification } from '../../lib/notifications'
import { useSession } from '../../state/store'
import { ChoiceRow } from '../editor/EditorShell'
import { CoverField, CoverWithFormat, Group, ratioOf } from '../CoverField'
import { BulkDock, Pickable, useBulkPick } from '../BulkEdit'
import { ProfileBulk, ProfileSwitch } from '../Profiles'
import { openSettings } from '../Settings'
import { PinDialog } from '../PinDialog'
import { ContinueCard, Figures, KachelFrame, MenuItem, MoreMenu, NamePoster, PageHead, ProgressBar, Rating, SeriesStage, ShelfDivider, StarIcon, StatePills, Stars, TagPills, ViewChoice, SortHead, MoreRows, useGrowingRows, asMerkView, pillClass, type MerkView } from '../MerkParts'
import { archivedBy, useArchiveRules, REASON_TEXT, type ArchiveRules } from '../../lib/archive'
import { ArchiveRulesPanel } from '../ArchiveRules'
import { Button, Dialog, Notice, Reveal, RowMark, Select, TextInput, Toggle } from '../ui/primitives'
import { leftLabel, standLabel, statusOf } from '../../lib/merkRows'
import { goalState, lengthLabel, parseDay } from '../../lib/watchPlan'
import { CoverImage } from '../CoverImage'
import { MerklisteRecap } from './MerklisteRecap'
import { ShareDialog } from '../MerklisteShare'
import { goalSentence, WatchPlanner } from './WatchPlanner'
import type { AudioFilePref, AudioOutputFormat, VideoFilePref } from './DownloaderPanel'
import {
  AUDIO_QUALITY_OPTIONS,
  LANGUAGE_OPTIONS,
  STATUS_OPTIONS,
  Stepper,
  VIDEO_QUALITY_OPTIONS,
  episodeKindOf,
  whenLabel,
} from './merklisteShared'
import { useVault } from '../../lib/useVault'
import { PrivateLine, LockBulk, LockItem } from '../VaultGate'
import { SequelOffer } from './SequelOffer'

const AUDIO_FORMATS: { id: AudioOutputFormat; label: string }[] = [
  { id: 'original', label: 'Original' },
  { id: 'mp3', label: 'MP3' },
  { id: 'wav', label: 'WAV' },
  { id: 'm4a', label: 'M4A' },
  { id: 'flac', label: 'FLAC' },
  { id: 'opus', label: 'Opus' },
]


/* -------------------------------------------------------------------------- */
/* Small pieces                                                                */
/* -------------------------------------------------------------------------- */

/** A thin bar for what is seen; striped-free, one colour, the total as its track. */
function PlusIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-[14px]" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
      <path d="M8 3v10M3 8h10" />
    </svg>
  )
}


function DiceIcon({ className = 'size-[15px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="2" y="2" width="12" height="12" rx="2.5" />
      <circle cx="5.5" cy="5.5" r="0.75" fill="currentColor" />
      <circle cx="10.5" cy="5.5" r="0.75" fill="currentColor" />
      <circle cx="8" cy="8" r="0.75" fill="currentColor" />
      <circle cx="5.5" cy="10.5" r="0.75" fill="currentColor" />
      <circle cx="10.5" cy="10.5" r="0.75" fill="currentColor" />
    </svg>
  )
}

function ImageIcon({ className = 'size-[15px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="2" y="2.5" width="12" height="11" rx="2" />
      <circle cx="5.5" cy="6" r="1.25" fill="currentColor" />
      <path d="M14 10.5l-3.5-3.5-5 5" />
    </svg>
  )
}

function ClipboardIcon({ className = 'size-[15px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3.5" y="4" width="9" height="10" rx="1.5" />
      <path d="M6 3a1 1 0 011-1h2a1 1 0 011 1v1H6V3z" />
      <path d="M6 8h4M6 10.5h2.5" />
    </svg>
  )
}

function CheckIcon({ className = 'size-[14px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3.5 8.5l3 3 6-7" />
    </svg>
  )
}

function SmallFilmIcon({ className = 'size-[14px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden>
      <rect x="2" y="3" width="12" height="10" rx="1.5" />
      <path d="M5 3v10M11 3v10M2 6.5h3M2 9.5h3M11 6.5h3M11 9.5h3" />
    </svg>
  )
}

function FilmIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-[44px]" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" aria-hidden>
      <path d="M2.4 3.2h11.2v9.6H2.4zM4.6 3.2v9.6M11.4 3.2v9.6M2.4 6.4h2.2M2.4 9.6h2.2M11.4 6.4h2.2M11.4 9.6h2.2" />
    </svg>
  )
}

const textAreaClass =
  'min-h-[84px] w-full rounded-nav border-0 bg-raised px-[12px] py-[8px] text-small leading-[1.5] text-prose outline-none ring-1 ring-inset ring-rule hover:ring-muted focus:ring-2 focus:ring-ink'

/* -------------------------------------------------------------------------- */
/* Actions                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * „Folge 5 gesehen": the episode the entry stands at counts as seen, and the
 * entry moves on to the next one — the one „Hier sind Sie" then names.
 */
function markSeen(item: SavedLinkItem) {
  const next = advance(item)
  // The last episode is a small event of its own; every other +1 a tick.
  haptic(next.status === 'done' && item.status !== 'done' ? 'success' : 'tick')
  const url = item.url.trim() ? buildUrlWithEpisode(item.url, next.season, next.episode) : item.url
  updateMerkItem(item.id, { ...next, url, lastOpenedAt: Date.now() })
}

/** Opens the current episode in the downloader without moving on. */
function useOpenHere() {
  const setPanel = useSession((state) => state.setPanel)
  return (item: SavedLinkItem) => {
    if (!item.url.trim()) return
    const ep = item.episode ?? 1
    const targetUrl = buildUrlWithEpisode(item.url, item.season, ep)
    updateMerkItem(item.id, { url: targetUrl, episode: ep, lastOpenedAt: Date.now() })
    requestLookup({ ...item, url: targetUrl, episode: ep })
    setPanel('downloader')
  }
}

/** Resolves the current episode stream and opens it directly in the Player tab without downloading first. */
function useStreamHere() {
  const setPanel = useSession((state) => state.setPanel)
  const [streamingId, setStreamingId] = useState<string | null>(null)
  const [streamError, setStreamError] = useState<string | null>(null)

  const streamHere = async (item: SavedLinkItem) => {
    if (!item.url.trim() || streamingId) return
    setStreamingId(item.id)
    setStreamError(null)
    try {
      const ep = item.episode ?? 1
      const targetUrl = buildUrlWithEpisode(item.url, item.season, ep)
      updateMerkItem(item.id, { url: targetUrl, episode: ep, lastOpenedAt: Date.now() })
      const res = await resolveViaService(targetUrl, undefined, {
        language: item.language,
      })
      const liveCanonical = res.kind === 'playlist' ? res.canonicalUrl : (res.canonicalSeriesUrl || res.canonicalUrl)
      if (liveCanonical) syncMerkItemCanonicalUrl(item.id, liveCanonical)
      if (res.kind === 'playlist') {
        setStreamError('Diese Adresse verweist auf eine Playlist statt auf eine einzelne Folge.')
        return
      }
      // A picture whose sound lies apart would play silent.
      const playableVideo = res.streams.filter((s) => s.hasVideo && !s.sound && (s.directUrl || s.token))
      const best =
        playableVideo.find((s) => !isHlsStream(s)) ??
        playableVideo[0] ??
        res.streams.find((s) => s.sound) ??
        res.streams.find((s) => s.directUrl || s.token) ??
        res.streams[0]
      if (!best) {
        setStreamError('Kein direkter Stream für diese Folge gefunden. Bitte „Laden“ nutzen.')
        return
      }
      const streamUrl =
        best.directUrl ||
        (best.token ? `/api/stream?t=${encodeURIComponent(best.token)}` : '') ||
        (best.job?.tunnels?.length === 1 ? best.job.tunnels[0] : '') ||
        ''
      if (!streamUrl || best.sound) {
        setStreamError(
          best.sound || (best.job?.tunnels?.length ?? 0) > 1
            ? 'Bild und Ton liegen dort getrennt und müssen erst zusammengefügt werden. Bitte „Laden“ nutzen.'
            : 'Stream-Adresse konnte nicht aufgelöst werden.',
        )
        return
      }
      sendStreamToPlayer({
        name: res.title || `${item.title} - S${String(item.season).padStart(2, '0')}E${String(ep).padStart(2, '0')}`,
        directUrl: streamUrl,
        kind: best.hasVideo ? 'video' : 'audio',
        size: best.bytes ?? 0,
        isHls: isHlsStream(best),
        token: best.token || undefined,
        hint: { series: item.id, season: item.season, episode: ep },
      })
      setPanel('player')
    } catch (err) {
      setStreamError(err instanceof Error ? err.message : 'Direkt-Stream fehlgeschlagen.')
    } finally {
      setStreamingId(null)
    }
  }

  return { streamHere, streamingId, streamError }
}

/** „Folge 5", „Film 2", „Nr. 12" — the episode the entry stands at. */
const hereLabel = (item: SavedLinkItem) => {
  const kind = episodeKindOf(item.url) ?? 'series'
  if (kind === 'list') return `Nr. ${item.episode ?? 1}`
  return item.season === 0 ? `Film ${item.episode ?? 1}` : `Folge ${item.episode ?? 1}`
}

/* -------------------------------------------------------------------------- */
/* Episodes in the folder                                                      */
/* -------------------------------------------------------------------------- */

/** The episode the entry stands at, when its file lies in the folder. */
function hereInFolder(item: SavedLinkItem, episodes: FolderEpisode[]): FolderEpisode | null {
  if (item.season === null || item.episode === null) return null
  return episodes.find((entry) => entry.season === item.season && entry.episode === item.episode) ?? null
}

/** „Staffel 1: 1–3, 10 · Staffel 2: 1“ — what of a series lies in the folder. */
function folderSummary(episodes: FolderEpisode[]): string {
  const bySeason = new Map<number, number[]>()
  for (const entry of episodes) bySeason.set(entry.season, [...(bySeason.get(entry.season) ?? []), entry.episode])
  return [...bySeason]
    .map(([season, numbers]) => {
      const runs: string[] = []
      let start = numbers[0]
      for (let index = 1; index <= numbers.length; index += 1) {
        if (numbers[index] === numbers[index - 1] + 1) continue
        const end = numbers[index - 1]
        runs.push(end === start ? String(start) : `${start}–${end}`)
        start = numbers[index]
      }
      return `${season === 0 ? 'Filme' : `Staffel ${season}`}: ${runs.join(', ')}`
    })
    .join(' · ')
}

function FolderIcon({ className = 'size-[14px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden>
      <path d="M2 4.6c0-.6.5-1.1 1.1-1.1h3l1.4 1.5h5.4c.6 0 1.1.5 1.1 1.1v5.8c0 .6-.5 1.1-1.1 1.1H3.1c-.6 0-1.1-.5-1.1-1.1z" />
    </svg>
  )
}

function PlayGlyph({ className = 'size-[12px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={`shrink-0 ${className}`} fill="currentColor" aria-hidden>
      <path d="M5 3.6c0-.6.7-1 1.2-.7l6.6 4.1c.5.3.5 1.1 0 1.4L6.2 12.5c-.5.3-1.2-.1-1.2-.7z" />
    </svg>
  )
}

/**
 * The folder the episodes are in, as one pill in the toolbar: which folder
 * and how many series it holds, or one click to bring it in — the one kept
 * from last time, or a new one. Read by itself only when the browser still
 * allows the kept one.
 */
function FolderPill() {
  const scan = useFolder((state) => state.scan)
  const folderShut = useVault().closed.has('folder')
  const scanning = useFolder((state) => state.scanning)
  const remembered = useFolder((state) => state.remembered)
  const source = useFolder((state) => state.source)
  const series = useSeriesInFolderCount()
  const setPanel = useSession((state) => state.setPanel)
  const pickerRef = useRef<HTMLInputElement>(null)
  const [problem, setProblem] = useState<string | null>(null)

  const choose = async () => {
    setProblem(null)
    if (!canPickFolder) {
      pickerRef.current?.click()
      return
    }
    try {
      const handle = await pickFolder()
      if (handle) await readFolder(handle)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Der Ordner liess sich nicht öffnen.')
    }
  }
  const include = async () => {
    setProblem(null)
    const result = await includeRemembered(true).catch((error: unknown) => {
      if (error instanceof DriveError) setProblem(DRIVE_PROBLEM[error.code])
      return 'none' as const
    })
    if (result === 'needs-click') setProblem('Der Browser hat den Zugriff nicht erlaubt.')
  }

  const pill = 'press flex items-center gap-[6px] rounded-pill px-[10px] py-[5px] text-small text-prose hover:bg-panel-soft hover:text-ink'
  // The folder page is locked: neither its name nor what lies in it stands here.
  if (folderShut) return null
  return (
    <>
      <input ref={pickerRef} type="file" multiple hidden {...{ webkitdirectory: '' }} onChange={(event) => {
        if (event.target.files?.length) takeFileList(event.target.files)
        event.target.value = ''
      }} />
      {scanning ? (
        <span role="status" className="flex items-center gap-[6px] px-[10px] py-[5px] text-small text-prose">
          <FolderIcon />
          Liest den Ordner … <span className="value">{scanning.files}</span>
        </span>
      ) : scan ? (
        <button type="button" onClick={() => setPanel('folder')} className={pill} title="Den Ordner im Reiter „Ordner“ ansehen">
          {scan.source === 'drive' ? <DriveIcon className="size-[14px]" /> : <FolderIcon />}
          <span>
            „{scan.name}“ · {series} {series === 1 ? 'Serie' : 'Serien'} darin
          </span>
        </button>
      ) : source === 'drive' ? (
        <button type="button" onClick={() => void include()} className={pill} title="Folgen aus dem Ordner „Sondra“ in Google Drive direkt aus der Merkliste abspielen">
          <DriveIcon className="size-[14px]" />
          <span>Google Drive einbeziehen</span>
        </button>
      ) : remembered ? (
        <button type="button" onClick={() => void include()} className={pill} title="Folgen daraus direkt aus der Merkliste abspielen">
          <FolderIcon />
          <span>„{remembered.name}“ einbeziehen</span>
        </button>
      ) : (
        <button type="button" onClick={() => void choose()} className={pill} title="Folgen daraus direkt aus der Merkliste abspielen">
          <FolderIcon />
          <span>Ordner mit Folgen wählen</span>
        </button>
      )}
      {problem ? <span className="text-small text-prose">! {problem}</span> : null}
    </>
  )
}

/* -------------------------------------------------------------------------- */
/* The tab                                                                     */
/* -------------------------------------------------------------------------- */

export function MerklistePanel() {
  const items = useMerkView()
  const setPanel = useSession((state) => state.setPanel)
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [season, setSeason] = useState<{ id: string; number: number; part: number } | null>(null)
  /** `hid`: in a profile other than the main, „Entfernen“ takes a series out of the profile, not off the list. */
  const [removed, setRemoved] = useState<{ item: SavedLinkItem; index: number; hid?: string } | null>(null)
  const [removedMany, setRemovedMany] = useState<{ item: SavedLinkItem; index: number; hid?: string }[] | null>(null)
  const profile = useActiveProfile()
  const lockedCount = useLockedCount('merk')
  const [anytypeOpen, setAnytypeOpen] = useState(false)
  const [statsOpen, setStatsOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [shuffleOpen, setShuffleOpen] = useState(false)
  const [sortBy, setSortBy] = useState<MerklisteSortOption>('recent')
  const [filterStatus, setFilterStatus] = useState<'all' | SavedLinkStatus | 'archive'>('all')
  const [archiveOpen, setArchiveOpen] = useState(false)
  const archiveRules = useArchiveRules((state) => state.merk)
  const [filterTag, setFilterTag] = useState<string | null>(null)
  const [onlyOpen, setOnlyOpen] = useState(false)
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const [view, setView] = useState<MerkView>(readView)
  const chooseView = (next: MerkView) => {
    setView(next)
    try {
      localStorage.setItem(VIEW_KEY, next)
    } catch {
      // Only a convenience: posters again next time.
    }
  }
  const [discordRpcOn, setDiscordRpcOn] = useState(() => isDiscordRpcEnabled())
  const [newEpisodesWatch, setNewEpisodesWatch] = useState(() => newEpisodesOn())
  const anytypeLink = useAnytype(items)

  // The file in Drive may hold what another device changed since: a round on arrival.
  useEffect(() => {
    void syncMerklisteWithDrive({ quiet: true })
  }, [])

  // The folder kept from last time, read by itself only while the browser
  // still allows it; else the pill in the toolbar offers it.
  // Google Drive last time: read as soon as the sign-in is there (in the app a moment after start).
  const driveReady = useDrive((state) => state.connected)
  useEffect(() => {
    const { scan, scanning, source } = useFolder.getState()
    if (scan || scanning) return
    if (canPickFolder || (source === 'drive' && driveReady)) void includeRemembered(false).catch(() => undefined)
  }, [driveReady])

  // The series that is open, if one is. It has a history entry of its own,
  // so back — the browser's, the mouse's, a swipe on a phone — returns to
  // the overview instead of leaving the tab; and coming back to the tab
  // through history opens it again.
  const [openId, setOpenId] = useState<string | null>(() => openFromHistory(window.history.state))
  const scrollBack = useRef(0)
  useEffect(() => {
    const onPop = () => {
      // The entry that stands now, not the event's: an address `#merkliste/<id>` (`lib/openPart.ts`) opens its series
      // while the same event is still being told.
      const id = openFromHistory(window.history.state)
      setOpenId(id)
      if (!id) requestAnimationFrame(() => window.scrollTo({ top: scrollBack.current }))
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const openSeries = (id: string) => {
    scrollBack.current = window.scrollY
    const state: unknown = window.history.state
    window.history.pushState({ ...(state && typeof state === 'object' ? state : {}), merkliste: id }, '')
    setOpenId(id)
    window.scrollTo({ top: 0 })
  }
  const closeSeries = () => {
    if (openFromHistory(window.history.state)) window.history.back()
    else setOpenId(null)
  }
  // A series asked for from elsewhere — the player, a notice of a new episode.
  const openSeriesRef = useRef(openSeries)
  openSeriesRef.current = openSeries
  useEffect(() => {
    const take = () => {
      const id = takePendingOpen()
      if (id) openSeriesRef.current(id)
    }
    take()
    window.addEventListener(OPEN_SERIES_EVENT, take)
    return () => window.removeEventListener(OPEN_SERIES_EVENT, take)
  }, [])

  const stats = useMemo(() => calculateMerklisteStats(items), [items])
  const [sharing, setSharing] = useState(false)
  const [pinOpen, setPinOpen] = useState(false)
  const availableTags = useMemo(() => allTags(items), [items])

  // 1.3.3: what the rules or a hand put into the archive stands only under „Archiv“.
  const archivedIds = useMemo(() => new Set(items.filter((item) => merkArchived(item, archiveRules)).map((item) => item.id)), [items, archiveRules])
  const shelfItems = useMemo(() => items.filter((item) => !archivedIds.has(item.id)), [items, archivedIds])

  const filteredItems = useMemo(() => {
    let list = filterStatus === 'archive' ? items.filter((item) => archivedIds.has(item.id)) : shelfItems
    const needle = query.trim().toLowerCase()
    if (needle) {
      list = list.filter(
        (item) =>
          item.title.toLowerCase().includes(needle) ||
          (item.notes ?? '').toLowerCase().includes(needle) ||
          (item.tags ?? []).some((t) => t.toLowerCase().includes(needle)),
      )
    }
    if (filterStatus !== 'all' && filterStatus !== 'archive') {
      list = list.filter((item) => statusOf(item) === filterStatus)
    }
    if (filterTag) {
      list = list.filter((item) => (item.tags ?? []).includes(filterTag))
    }
    if (onlyOpen) {
      list = list.filter((item) => !caughtUp(seasonsOf(item)))
    }
    return list
  }, [items, shelfItems, archivedIds, query, filterStatus, filterTag, onlyOpen])

  // Grouped by where each entry stands, sorted according to sortBy within each.
  const groups = useMemo(() => {
    return STATUS_OPTIONS.map((option) => {
      const entries = filteredItems.filter((item) => statusOf(item) === option.value)
      return {
        ...option,
        entries: sortMerkItems(entries, sortBy),
      }
    }).filter((group) => group.entries.length > 0)
  }, [filteredItems, sortBy])

  const allVisibleItems = useMemo(() => groups.flatMap((g) => g.entries), [groups])

  // Global keyboard shortcuts in overview
  useEffect(() => {
    if (openId || adding || editing || season || statsOpen || shuffleOpen || historyOpen || anytypeOpen) return

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return
      }

      if (e.key === 'ArrowRight' || e.key === 'j') {
        e.preventDefault()
        setFocusedId((current) => {
          if (!current) return allVisibleItems[0]?.id ?? null
          const idx = allVisibleItems.findIndex((i) => i.id === current)
          const next = allVisibleItems[Math.min(allVisibleItems.length - 1, idx + 1)]
          return next?.id ?? current
        })
      } else if (e.key === 'ArrowLeft' || e.key === 'k') {
        e.preventDefault()
        setFocusedId((current) => {
          if (!current) return allVisibleItems[0]?.id ?? null
          const idx = allVisibleItems.findIndex((i) => i.id === current)
          const prev = allVisibleItems[Math.max(0, idx - 1)]
          return prev?.id ?? current
        })
      } else if (e.key === 'Enter') {
        if (focusedId) {
          const focused = allVisibleItems.find((i) => i.id === focusedId)
          if (focused) {
            e.preventDefault()
            openSeries(focused.id)
          }
        }
      } else if (e.key === '+' || e.key === ' ') {
        if (focusedId) {
          const focused = allVisibleItems.find((i) => i.id === focusedId)
          if (focused && focused.episode !== null && !caughtUp(seasonsOf(focused))) {
            e.preventDefault()
            markSeen(focused)
          }
        }
      } else if (e.key === 'Escape') {
        setFocusedId(null)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [allVisibleItems, focusedId, openId, adding, editing, season, statsOpen, shuffleOpen, historyOpen, anytypeOpen])

  // Overview Discord presence
  useEffect(() => {
    if (openId) return
    updateDiscordPresence({
      details: 'Merkliste',
      state: `${items.length} ${items.length === 1 ? 'Serie' : 'Serien'} (${stats.watchingCount} aktiv)`,
      assets: {
        large_image: 'sondra',
        large_text: 'Sondra Studio',
      },
    })
    return () => {
      updateDiscordPresence(null)
    }
  }, [items.length, stats.watchingCount, openId])

  // Many at once: the ids as they stand on the page (Shift's runs, Ctrl+A).
  // The table is one list across the groups, in the order of its column heads.
  const [reversed, setReversed] = useState(false)
  const tableRows = useMemo(() => {
    if (view !== 'tabelle') return []
    const sorted = sortMerkItems(groups.flatMap((group) => group.entries), sortBy)
    return reversed ? sorted.reverse() : sorted
  }, [groups, sortBy, reversed, view])
  const sortTable = (next: MerklisteSortOption) => {
    if (next === sortBy) setReversed((was) => !was)
    else {
      setSortBy(next)
      setReversed(false)
    }
  }
  const order = useMemo(
    () => (view === 'tabelle' ? tableRows.map((item) => item.id) : groups.flatMap((group) => group.entries.map((item) => item.id))),
    [groups, tableRows, view],
  )
  const pick = useBulkPick(openId ? [] : order)
  const chosenTags = useMemo(() => allTags(items.filter((item) => pick.chosen.has(item.id))), [items, pick.chosen])
  // One write for all of them; each changed series counts as changed now, so a
  // copy elsewhere (Drive, Anytype) does not win the next round with the old state.
  const changeChosen = (change: (item: SavedLinkItem) => Partial<SavedLinkItem> | null) => {
    if (profile.id !== MAIN && profile.merk.state === 'own') {
      // A profile with progress of its own: each change through `updateMerkItem`, which hands progress to the profile.
      for (const item of items) {
        if (!pick.chosen.has(item.id)) continue
        const patch = change(item)
        if (patch) updateMerkItem(item.id, patch)
      }
      return
    }
    const now = Date.now()
    setMerkItems((current) =>
      current.map((item) => {
        if (!pick.chosen.has(item.id)) return item
        const patch = change(item)
        return patch ? { ...item, ...patch, updatedAt: now } : item
      }),
    )
  }
  const removeChosen = () => {
    const gone = items.map((item, index) => ({ item, index })).filter(({ item }) => pick.chosen.has(item.id))
    if (profile.id !== MAIN) {
      setShown(profile.id, 'merk', gone.map(({ item }) => item.id), false)
      setRemovedMany(gone.map((entry) => ({ ...entry, hid: profile.id })))
    } else {
      for (const { item } of gone) noteRemoved(item.id)
      setMerkItems((current) => current.filter((entry) => !pick.chosen.has(entry.id)))
      setRemovedMany(gone)
    }
    setRemoved(null)
    pick.stop()
  }

  const openItem = openId ? (items.find((item) => item.id === openId) ?? null) : null
  const editingItem = items.find((item) => item.id === editing) ?? null
  const seasonItem = season ? (items.find((item) => item.id === season.id) ?? null) : null

  const remove = (item: SavedLinkItem) => {
    setEditing(null)
    setSeason(null)
    if (profile.id !== MAIN) {
      // Out of this profile only; the main and the other profiles keep it.
      setShown(profile.id, 'merk', [item.id], false)
      setRemoved({ item, index: items.findIndex((entry) => entry.id === item.id), hid: profile.id })
      if (openId === item.id) closeSeries()
      return
    }
    setRemoved({ item, index: items.findIndex((entry) => entry.id === item.id) })
    // Remembered, so the copy in Anytype does not bring it back.
    noteRemoved(item.id)
    setMerkItems((current) => current.filter((entry) => entry.id !== item.id))
    if (openId === item.id) closeSeries()
  }

  const dialogs = (
    <>
      <AddDialog open={adding} onClose={() => setAdding(false)} />
      {statsOpen ? <StatsDialog items={items} onClose={() => setStatsOpen(false)} /> : null}
      {sharing ? <ShareDialog items={items} onClose={() => setSharing(false)} /> : null}
      {historyOpen ? <WatchHistoryDialog items={items} onClose={() => setHistoryOpen(false)} /> : null}
      {shuffleOpen ? (
        <ShuffleDialog
          items={items}
          open={shuffleOpen}
          onClose={() => setShuffleOpen(false)}
          onOpenSeries={(id) => {
            setShuffleOpen(false)
            openSeries(id)
          }}
        />
      ) : null}
      {editingItem ? (
        <SeriesDialog item={editingItem} onClose={() => setEditing(null)} onRemove={() => remove(editingItem)} />
      ) : null}
      {seasonItem && season ? (
        <SeasonDialog
          item={seasonItem}
          number={season.number}
          part={season.part}
          onPart={(part) => setSeason({ ...season, part })}
          onClose={() => setSeason(null)}
        />
      ) : null}
      {anytypeOpen ? <AnytypeDialog link={anytypeLink} count={items.length} onClose={() => setAnytypeOpen(false)} /> : null}
    </>
  )

  if (openItem) {
    return (
      <>
        <SeriesPage
          item={openItem}
          onBack={closeSeries}
          onEdit={() => setEditing(openItem.id)}
          onSeason={(number, part) => setSeason({ id: openItem.id, number, part })}
        />
        {dialogs}
      </>
    )
  }

  return (
    <div className="flex flex-col gap-[32px]">
      <header className="flex flex-col gap-[16px]">
        <PageHead
          art={<ShapeArt shapes={['cookie9', 'squircle', 'flower']} glyph={PAGE_GLYPHS.merkliste} onTint />}
          title="Merkliste"
          line={items.length === 0 ? 'Serien, Staffeln und Listen, die Sie schauen — mit dem, was Sie schon gesehen haben.' : 'Was Sie schauen, wie weit Sie sind und was als Nächstes kommt.'}
          facts={
            items.length > 0
              ? [
                  { value: String(stats.watchingCount), label: 'am Schauen' },
                  { value: String(stats.seenTotal), label: stats.seenTotal === 1 ? 'Folge gesehen' : 'Folgen gesehen' },
                  ...(stats.watchTime.short ? [{ value: stats.watchTime.short, label: 'geschaut' }] : []),
                  ...(stats.openEpisodesCount > 0 ? [{ value: String(stats.openEpisodesCount), label: 'Folgen noch offen' }] : []),
                ]
              : undefined
          }
          actions={
          <>
            <ProfileSwitch />
            <Button type="button" size="sm" onClick={() => setAdding(true)}>
              Serie hinzufügen
            </Button>
            {items.length > 0 ? (
              <MoreMenu>
                <MenuItem onClick={() => setHistoryOpen(true)}>Verlauf</MenuItem>
                <MenuItem onClick={() => setShuffleOpen(true)}>Zufällige Serie würfeln</MenuItem>
                <MenuItem onClick={() => setStatsOpen(true)}>Statistiken</MenuItem>
                <MenuItem onClick={() => setSharing(true)}>Liste teilen</MenuItem>
                <MenuItem onClick={() => setPinOpen(true)}>Sperre …</MenuItem>
                <MenuItem onClick={() => openSettings('profile')}>Profile …</MenuItem>
                <MenuItem onClick={() => setArchiveOpen(true)}>Archiv …</MenuItem>
                {items.length > 1 ? <MenuItem onClick={pick.start}>Mehrere auswählen</MenuItem> : null}
                {items.length > 1 ? (
                  <div className="mt-[4px] flex flex-col items-start gap-[8px] border-t border-line px-[10px] pb-[6px] pt-[10px]">
                    <span className="text-micro font-semibold text-prose">Ansicht</span>
                    <ViewChoice value={view} onChange={chooseView} />
                    <Select
                      value={sortBy}
                      onChange={(event) => setSortBy(event.target.value as MerklisteSortOption)}
                      aria-label="Merkliste sortieren"
                      className="w-full! text-small font-sans"
                    >
                      {SORT_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                ) : null}
                {newEpisodesAvailable || APP_BRIDGE?.setDiscordPresence ? (
                  <div className="mt-[4px] flex flex-col gap-[2px] border-t border-line pt-[6px]">
                    {/* Only in the app, where the check runs in the background and Windows shows the notice (lib/newEpisodes.ts). */}
                    {newEpisodesAvailable ? (
                      <MenuItem
                        pressed={newEpisodesWatch}
                        onClick={() => {
                          const next = !newEpisodesWatch
                          setNewEpisodesWatch(next)
                          setNewEpisodesOn(next)
                        }}
                      >
                        Neue Folgen melden
                      </MenuItem>
                    ) : null}
                    {/* Only in the app: a web page cannot reach Discord on this computer. */}
                    {APP_BRIDGE?.setDiscordPresence ? (
                      <MenuItem
                        pressed={discordRpcOn}
                        onClick={() => {
                          const next = !discordRpcOn
                          setDiscordRpcOn(next)
                          setDiscordRpcEnabled(next)
                        }}
                      >
                        In Discord zeigen
                      </MenuItem>
                    ) : null}
                  </div>
                ) : null}
              </MoreMenu>
            ) : null}
          </>
          }
        />
        <PinDialog open={pinOpen} onClose={() => setPinOpen(false)} />
        <Dialog open={archiveOpen} onClose={() => setArchiveOpen(false)} title="Archiv" size="md">
          {archiveOpen ? <ArchiveRulesPanel part="merk" archived={archivedIds.size} onShow={() => (setArchiveOpen(false), setFilterStatus('archive'))} /> : null}
        </Dialog>

        {removedMany ? (
          <p role="status" className="rise flex flex-wrap items-center gap-x-[12px] text-small text-prose">
            <span>
              {removedMany.length} {removedMany.length === 1 ? 'Serie ist' : 'Serien sind'} {removedMany[0]?.hid ? `nicht mehr in „${profile.name}“` : 'von der Merkliste'}.
            </span>
            <button
              type="button"
              onClick={() => {
                const hid = removedMany[0]?.hid
                if (hid) setShown(hid, 'merk', removedMany.map(({ item }) => item.id), true, false)
                else for (const { item, index } of removedMany) restoreMerkItem(item, index)
                setRemovedMany(null)
              }}
              className={`${linkClass} font-semibold`}
            >
              Rückgängig
            </button>
          </p>
        ) : null}
        {removed ? (
          <p role="status" className="rise flex flex-wrap items-center gap-x-[12px] text-small text-prose">
            <span>„{removed.item.title}“ ist {removed.hid ? `nicht mehr in „${profile.name}“` : 'von der Merkliste'}.</span>
            <button
              type="button"
              onClick={() => {
                if (removed.hid) setShown(removed.hid, 'merk', [removed.item.id], true, false)
                else restoreMerkItem(removed.item, removed.index)
                setRemoved(null)
              }}
              className={`${linkClass} font-semibold`}
            >
              Rückgängig
            </button>
          </p>
        ) : null}
      </header>

      {items.length > 0 ? (
        <div className="-mt-[12px] flex flex-col gap-[10px]">
          {/* One bar: states (and the archive), then search and the switches. */}
          <div className="flex flex-wrap items-center justify-between gap-x-[16px] gap-y-[8px] text-small">
            <StatePills<'all' | SavedLinkStatus | 'archive'>
              value={filterStatus}
              onChange={setFilterStatus}
              options={[
                { value: 'all', label: 'Alle', count: shelfItems.length },
                ...STATUS_OPTIONS.map((option) => ({ value: option.value, label: option.label, count: shelfItems.filter((i) => statusOf(i) === option.value).length })),
                { value: 'archive', label: 'Archiv', count: archivedIds.size, quiet: true },
              ]}
            />
            <div className="flex w-full flex-wrap items-center gap-[8px] sm:w-auto">
              {items.length > 5 ? (
                <TextInput
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Suchen"
                  aria-label="In der Merkliste suchen"
                  className="min-w-0 flex-1 font-sans sm:w-[200px] sm:flex-none"
                />
              ) : null}
              <FolderPill />
              <button type="button" aria-pressed={onlyOpen} onClick={() => setOnlyOpen((prev) => !prev)} className={pillClass(onlyOpen)} title="Nur Serien mit noch ungesehenen Folgen anzeigen">
                <span>Nur offene Folgen</span>
              </button>
            </div>
          </div>
          <TagPills tags={availableTags} value={filterTag} onChange={setFilterTag} />
          {filterStatus === 'archive' ? (
            <p className="m-0 flex flex-wrap items-center gap-x-[10px] text-small text-prose" data-archive-note>
              Was hier steht, ist aus der Liste genommen, nicht gelöscht.
              <button type="button" onClick={() => setArchiveOpen(true)} className="press font-semibold text-ink underline underline-offset-[3px]">
                Wann archiviert wird …
              </button>
            </p>
          ) : null}
        </div>
      ) : null}
      <PrivateLine count={lockedCount} one="Eine Serie ist einzeln gesperrt." many="Serien sind einzeln gesperrt." />

      <div {...pick.capture} className="contents">
      {items.length === 0 ? (
        <EmptyState onAdd={() => setAdding(true)} onFolder={() => setPanel('folder')} />
      ) : groups.length === 0 ? (
        <p className="text-small text-prose">Keine Serien gefunden für die gewählten Filter.</p>
      ) : view === 'tabelle' ? (
        <MerkTable rows={tableRows} sortBy={sortBy} reversed={reversed} onSort={sortTable} onOpen={openSeries} chosen={pick.chosen} />
      ) : view === 'kacheln' ? (
        <div onPointerDown={() => setFocusedId(null)} data-merk-tiles className="rise-list grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-[12px] sm:grid-cols-[repeat(auto-fill,minmax(190px,1fr))] sm:gap-[14px]">
          {groups.flatMap((group) => group.entries).map((item) => (
            <Pickable key={item.id} id={item.id} chosen={pick.chosen.has(item.id)}>
              <MerkKachel item={item} onOpen={() => openSeries(item.id)} />
            </Pickable>
          ))}
        </div>
      ) : view === 'kompakt' ? (
        <div onPointerDown={() => setFocusedId(null)} data-merk-compact className="grid grid-cols-[repeat(auto-fill,minmax(98px,1fr))] items-end gap-x-[10px] gap-y-[18px] sm:grid-cols-[repeat(auto-fill,minmax(112px,1fr))] sm:gap-x-[12px]">
          {groups.map((group) => (
            <section key={group.value} aria-label={group.label} className="contents">
              <ShelfDivider label={group.label} count={group.entries.length} status={group.value} />
              {group.entries.map((item) => (
                <Pickable key={item.id} id={item.id} chosen={pick.chosen.has(item.id)}>
                  <SeriesTile
                    item={item}
                    dense
                    onOpen={() => openSeries(item.id)}
                    isFocused={focusedId === item.id}
                    onFocus={(event) => {
                      if ((event.target as HTMLElement).matches(':focus-visible')) setFocusedId(item.id)
                    }}
                  />
                </Pickable>
              ))}
            </section>
          ))}
        </div>
      ) : view === 'liste' ? (
        groups.map((group) => (
          <section key={group.value} aria-label={group.label} className="flex flex-col gap-[14px]">
            <h3 className="flex items-center gap-[10px] border-b border-line pb-[10px] text-subheading text-ink">
              <ShapeMark shape={stateShape(group.value)} tint={(["reading", "watching"] as string[]).includes(group.value) ? "bg-ink" : "bg-panel-mid"} />
              {group.label}
              <span className="value text-small text-muted">{group.entries.length}</span>
            </h3>
            <ul className="rise-list flex flex-col" onPointerDown={() => setFocusedId(null)}>
              {group.entries.map((item) => (
                <SeriesRow key={item.id} item={item} onOpen={() => openSeries(item.id)} isFocused={focusedId === item.id} chosen={pick.chosen.has(item.id)} />
              ))}
            </ul>
          </section>
        ))
      ) : (
        <>
          {/* What one is in the middle of comes first, as cards wide enough to say where one stands
              and to take the next step; the rest stand on one shelf, group after group. */}
          {groups
            .filter((group) => group.value === 'watching')
            .map((group) => (
              <section key={group.value} aria-label={group.label} className="flex flex-col gap-[14px]">
                <h3 className="flex items-center gap-[10px] text-subheading text-ink">
                  <ShapeMark shape={stateShape(group.value)} tint={(["reading", "watching"] as string[]).includes(group.value) ? "bg-ink" : "bg-panel-mid"} />
                  {group.label}
                  <span className="value text-small text-muted">{group.entries.length}</span>
                </h3>
                <div
                  onPointerDown={() => setFocusedId(null)}
                  className="rise-list grid grid-cols-[repeat(auto-fill,minmax(min(100%,340px),1fr))] gap-[12px]"
                >
                  {group.entries.map((item) => (
                    <Pickable key={item.id} id={item.id} chosen={pick.chosen.has(item.id)}>
                      <WatchingCard
                        item={item}
                        onOpen={() => openSeries(item.id)}
                        isFocused={focusedId === item.id}
                        onFocus={(event) => {
                          if ((event.target as HTMLElement).matches(':focus-visible')) setFocusedId(item.id)
                        }}
                      />
                    </Pickable>
                  ))}
                </div>
              </section>
            ))}
          {groups.some((group) => group.value !== 'watching') ? (
            <div className="flex flex-col gap-[14px]">
              {groups.some((group) => group.value === 'watching') ? (
                <h3 className="m-0 border-t border-line pt-[20px] text-subheading text-ink">Weitere Serien</h3>
              ) : null}
              {/* Posters stand on one line at their foot, like books on a shelf, whatever their shape. */}
              <div
                onPointerDown={() => setFocusedId(null)}
                className="grid grid-cols-[repeat(auto-fill,minmax(136px,1fr))] items-end gap-x-[14px] gap-y-[24px] sm:grid-cols-[repeat(auto-fill,minmax(156px,1fr))] sm:gap-x-[18px]"
              >
                {groups
                  .filter((group) => group.value !== 'watching')
                  .map((group) => (
                    <section key={group.value} aria-label={group.label} className="rise-list contents">
                      <ShelfDivider label={group.label} count={group.entries.length} status={group.value} />
                      {group.entries.map((item) => (
                        <Pickable key={item.id} id={item.id} chosen={pick.chosen.has(item.id)}>
                          <SeriesTile
                            item={item}
                            onOpen={() => openSeries(item.id)}
                            isFocused={focusedId === item.id}
                            onFocus={(event) => {
                              // Tab sets the keyboard's place; a click does not.
                              if ((event.target as HTMLElement).matches(':focus-visible')) setFocusedId(item.id)
                            }}
                          />
                        </Pickable>
                      ))}
                    </section>
                  ))}
              </div>
            </div>
          ) : null}
        </>
      )}

      </div>

      <BulkDock
        pick={pick}
        total={order.length}
        statuses={STATUS_OPTIONS}
        onStatus={(status) => status && changeChosen(() => ({ status }))}
        onRating={(rating) => changeChosen(() => ({ rating: rating || undefined }))}
        tags={chosenTags}
        onTag={(tag, on) =>
          changeChosen((item) => {
            const have = item.tags ?? []
            const has = have.some((entry) => entry.toLowerCase() === tag.toLowerCase())
            if (on === has) return null
            return { tags: on ? [...have, tag] : have.filter((entry) => entry.toLowerCase() !== tag.toLowerCase()) }
          })
        }
        onRemove={removeChosen}
        removeLabel="von der Merkliste nehmen"
        extra={
          <>
            <Button size="sm" variant="quiet" disabled={pick.chosen.size === 0} onClick={() => changeChosen(() => ({ archive: { state: filterStatus === 'archive' ? 'out' : 'in', at: Date.now() } }))}>
              {filterStatus === 'archive' ? 'Aus dem Archiv holen' : 'Archivieren'}
            </Button>
            <LockBulk disabled={pick.chosen.size === 0} onLock={(locked) => changeChosen(() => ({ locked: locked || undefined }))} />
            <ProfileBulk part="merk" hide ids={[...pick.chosen]} />
          </>
        }
      />

      <Transfer items={items} link={anytypeLink} onAnytype={() => setAnytypeOpen(true)} />
      {dialogs}
    </div>
  )
}

/** When anything last happened to an entry: changed, opened, an episode ticked off. */
function merkActivity(item: SavedLinkItem): number {
  let at = Math.max(item.updatedAt || 0, item.lastOpenedAt ?? 0)
  for (const entry of item.history ?? []) if (typeof entry.at === 'number' && entry.at > at) at = entry.at
  return at
}

/** Why an entry is in the archive, or `null` (1.3.3). */
export const merkArchived = (item: SavedLinkItem, rules: ArchiveRules) => archivedBy({ status: statusOf(item), activity: merkActivity(item), mark: item.archive }, rules)

/** The series a history entry has open, if any. */
function openFromHistory(state: unknown): string | null {
  const id = state && typeof state === 'object' ? (state as { merkliste?: unknown }).merkliste : null
  return typeof id === 'string' ? id : null
}

/* -------------------------------------------------------------------------- */
/* Anytype                                                                     */
/* -------------------------------------------------------------------------- */

interface AnytypeLink {
  /** In the app; in a browser Anytype cannot be reached at all. */
  available: boolean
  status: AnytypeStatus | null
  connected: boolean
  sync: { running: boolean; at?: number; error?: AnytypeError }
  run: () => Promise<void>
  refresh: () => Promise<AnytypeStatus | null>
}

/**
 * The Merkliste kept in step with Anytype while the tab is open: once on
 * arrival, then a moment after each change. A round is read, merge, write
 * (`syncMerkliste`); a change that only brought the list in step sends
 * nothing.
 */
function useAnytype(items: SavedLinkItem[]): AnytypeLink {
  const [status, setStatus] = useState<AnytypeStatus | null>(null)
  const [sync, setSync] = useState<AnytypeLink['sync']>({ running: false })
  const connected = Boolean(status?.paired && status.space)

  const refresh = async () => {
    const answer = await anytype.status()
    const next = answer.ok ? { reachable: answer.reachable, paired: answer.paired, lasting: answer.lasting, space: answer.space, note: answer.note } : null
    setStatus(next)
    return next
  }
  const run = async () => {
    setSync((current) => ({ ...current, running: true }))
    const answer = await syncMerkliste()
    setSync(answer.ok ? { running: false, at: answer.at } : { running: false, error: answer.error })
    if (!answer.ok && answer.error === 'unauthorized') void refresh()
  }
  const latest = useRef({ refresh, run })
  latest.current = { refresh, run }

  useEffect(() => {
    if (!anytypeAvailable) return
    void latest.current.refresh().then((next) => {
      if (next?.paired && next.space) void latest.current.run()
    })
  }, [])

  useEffect(() => {
    if (!connected || inStepWithAnytype(items)) return
    const timer = window.setTimeout(() => void latest.current.run(), 2500)
    return () => window.clearTimeout(timer)
  }, [items, connected])

  // Periodic and on-focus background synchronization with Anytype
  useEffect(() => {
    if (!connected) return
    const onFocus = () => void latest.current.run()
    window.addEventListener('focus', onFocus)
    const interval = window.setInterval(() => void latest.current.run(), 30_000)
    return () => {
      window.removeEventListener('focus', onFocus)
      window.clearInterval(interval)
    }
  }, [connected])

  return { available: anytypeAvailable, status, connected, sync, run, refresh }
}

const clock = (at: number) => new Date(at).toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' })

/**
 * Connecting the Merkliste to Anytype, step by step — Anytype open, a code
 * it shows typed in here, a space — and, once connected, the state of it
 * with what can be done.
 */
function AnytypeDialog({ link, count, onClose }: { link: AnytypeLink; count: number; onClose: () => void }) {
  const { status } = link
  const [challenge, setChallenge] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [spaces, setSpaces] = useState<{ id: string; name: string }[] | null>(null)
  const [pick, setPick] = useState('')
  const [choosing, setChoosing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<{ text: string; detail?: string } | null>(null)
  // The space being looked at, the lists found there, and which one is meant.
  const [selectedSpace, setSelectedSpace] = useState<{ id: string; name: string } | null>(null)
  const [foundNotes, setFoundNotes] = useState<FoundNote[] | null>(null)
  const [noteId, setNoteId] = useState('')
  const [creatingNew, setCreatingNew] = useState(false)
  const [newNoteName, setNewNoteName] = useState('Sondra · Merkliste (Gerät 2)')
  /** What „Aus Anytype laden“ replaced, to take it back in. */
  const [loaded, setLoaded] = useState<{ count: number; before: SavedLinkItem[] } | null>(null)

  const failed = (answer: { error: AnytypeError; detail?: string }) => {
    setProblem({ text: ANYTYPE_PROBLEM[answer.error], detail: answer.detail })
    setBusy(false)
  }
  const askCode = async () => {
    setBusy(true)
    setProblem(null)
    setCode('')
    const answer = await anytype.challenge()
    if (!answer.ok) return failed(answer)
    setChallenge(answer.challengeId)
    setBusy(false)
  }
  const pair = async () => {
    if (!challenge) return
    setBusy(true)
    setProblem(null)
    const answer = await anytype.pair(challenge, code)
    if (!answer.ok) {
      if (answer.error === 'wrong-code') setChallenge(null)
      return failed(answer)
    }
    setChallenge(null)
    await link.refresh()
    await loadSpaces()
  }
  const loadSpaces = async () => {
    setBusy(true)
    setProblem(null)
    setSelectedSpace(null)
    setFoundNotes(null)
    setCreatingNew(false)
    const answer = await anytype.spaces()
    if (!answer.ok) return failed(answer)
    setSpaces(answer.spaces)
    setBusy(false)
    // With one space there is nothing to choose.
    if (answer.spaces.length === 1) return loadNotesForSpace(answer.spaces[0])
    setPick((current) => (answer.spaces.some((space) => space.id === current) ? current : (answer.spaces[0]?.id ?? '')))
  }
  const loadNotesForSpace = async (space: { id: string; name: string }) => {
    setBusy(true)
    setProblem(null)
    setSelectedSpace(space)
    setFoundNotes(null)
    setCreatingNew(false)
    const answer = await anytype.listNotes(space.id)
    if (!answer.ok) return failed(answer)
    // The fullest list first: that is the one people mean.
    const notes = [...answer.notes].sort((a, b) => b.itemCount - a.itemCount)
    setFoundNotes(notes)
    setNoteId(notes[0]?.id ?? '')
    setBusy(false)
  }
  const finish = async () => {
    setChoosing(false)
    setSelectedSpace(null)
    setFoundNotes(null)
    setCreatingNew(false)
    await link.refresh()
    setBusy(false)
    await link.run()
  }
  /** Connects to a list in Anytype: loading it here unless asked to keep both. */
  const connect = async (note: FoundNote, mode: 'load' | 'merge') => {
    if (!selectedSpace) return
    setBusy(true)
    setProblem(null)
    resetAnytypeCache()
    const answer = await anytype.useSpace(selectedSpace.id, selectedSpace.name, note.id, note.name)
    if (!answer.ok) return failed(answer)
    setLoaded(null)
    if (mode === 'load') {
      const result = await loadFromAnytype()
      if (!result.ok) return failed(result)
      if (!result.empty) setLoaded({ count: result.loaded, before: result.before })
    }
    await finish()
  }
  const createNote = async (name: string) => {
    if (!selectedSpace) return
    setBusy(true)
    setProblem(null)
    resetAnytypeCache()
    const answer = await anytype.createNote(selectedSpace.id, name, selectedSpace.name)
    if (!answer.ok) return failed(answer)
    setLoaded(null)
    await finish()
  }
  const forget = async () => {
    setBusy(true)
    resetAnytypeCache()
    await anytype.forget()
    setChallenge(null)
    setSpaces(null)
    setSelectedSpace(null)
    setFoundNotes(null)
    setLoaded(null)
    await link.refresh()
    setBusy(false)
  }
  const takeBack = () => {
    if (!loaded) return
    importMerkliste(loaded.before)
    setLoaded(null)
  }
  const chooseAgain = () => {
    setProblem(null)
    setSpaces(null)
    setSelectedSpace(null)
    setFoundNotes(null)
    setChoosing(true)
  }

  // Spaces load by themselves once there is a key and none is chosen.
  const needsSpace = Boolean(status?.paired && (!status.space || choosing))
  useEffect(() => {
    if (needsSpace && spaces === null && !busy) void loadSpaces()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsSpace])

  const otherSpace =
    spaces && spaces.length > 1 ? (
      <button type="button" onClick={() => void loadSpaces()} disabled={busy} className={`${linkClass} text-small`}>
        Anderen Space wählen
      </button>
    ) : null

  let body: ReactNode
  if (!status) {
    body = <p className="text-small text-prose">Sondra fragt bei Anytype nach …</p>
  } else if (!status.reachable) {
    body = (
      <div className="flex flex-col items-start gap-[12px]">
        <p className="max-w-[60ch] text-small leading-[1.55] text-prose">
          Anytype antwortet auf diesem Rechner nicht. Öffnen Sie die Anytype-App (Version 0.46.7 oder neuer) und melden Sie
          sich an.
        </p>
        <Button type="button" size="sm" variant="quiet" disabled={busy} onClick={() => void link.refresh()}>
          Nochmal prüfen
        </Button>
      </div>
    )
  } else if (!status.paired) {
    body = challenge ? (
      <form
        className="flex flex-col items-start gap-[12px]"
        onSubmit={(event) => {
          event.preventDefault()
          if (code.length === 4) void pair()
        }}
      >
        <p className="max-w-[60ch] text-small leading-[1.55] text-prose">
          Anytype zeigt jetzt einen vierstelligen Code. Tippen Sie ihn hier ein.
        </p>
        <div className="flex flex-wrap items-center gap-[10px]">
          <TextInput
            autoFocus
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={4}
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 4))}
            placeholder="0000"
            aria-label="Code aus Anytype"
            className="w-[120px]! text-center tracking-[0.3em]"
          />
          <Button type="submit" size="sm" disabled={busy || code.length !== 4}>
            Verbinden
          </Button>
          <button type="button" onClick={() => void askCode()} disabled={busy} className={`${linkClass} text-small`}>
            Neuen Code anfordern
          </button>
        </div>
      </form>
    ) : (
      <div className="flex flex-col items-start gap-[12px]">
        <p className="max-w-[60ch] text-small leading-[1.55] text-prose">
          Sondra fragt bei Anytype um Zugang. Anytype zeigt dafür einen vierstelligen Code, den Sie hier eintippen.
        </p>
        <Button type="button" size="sm" disabled={busy} onClick={() => void askCode()}>
          Code anfordern
        </Button>
      </div>
    )
  } else if (needsSpace && selectedSpace) {
    const note = foundNotes?.find((entry) => entry.id === noteId) ?? foundNotes?.[0] ?? null
    if (foundNotes === null) {
      body = problem ? (
        <div className="flex flex-wrap items-center gap-x-[18px] gap-y-[8px]">
          <Button type="button" size="sm" variant="quiet" disabled={busy} onClick={() => void loadNotesForSpace(selectedSpace)}>
            Erneut suchen
          </Button>
          {otherSpace}
        </div>
      ) : (
        <p className="text-small text-prose">Sondra sucht in „{selectedSpace.name || 'Ohne Namen'}“ nach einer Merkliste …</p>
      )
    } else if (note) {
      body = (
        <div className="flex flex-col items-start gap-[16px]">
          <div className="flex flex-col gap-[6px]">
            <p className="text-body text-ink">
              In „{selectedSpace.name || 'Ohne Namen'}“ liegt schon eine Merkliste
              {foundNotes.length === 1 ? (
                <>
                  : <span className="font-semibold">„{note.name}“</span> mit {note.itemCount} {note.itemCount === 1 ? 'Serie' : 'Serien'}.
                </>
              ) : (
                '. Welche?'
              )}
            </p>
            {foundNotes.length > 1 ? (
              <ChoiceRow
                value={note.id}
                options={foundNotes.map((entry) => ({ value: entry.id, label: `${entry.name} · ${entry.itemCount}` }))}
                onChange={setNoteId}
              />
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-x-[18px] gap-y-[8px]">
            <Button type="button" size="sm" disabled={busy} onClick={() => void connect(note, 'load')}>
              Aus Anytype laden
            </Button>
            <button type="button" disabled={busy} onClick={() => void connect(note, 'merge')} className={`${linkClass} text-small`}>
              Nicht laden — beide Listen zusammenführen
            </button>
          </div>
          <p className="max-w-[60ch] text-small leading-[1.55] text-prose">
            {count > 0
              ? `„Aus Anytype laden“ ersetzt die ${count} ${count === 1 ? 'Serie' : 'Serien'} auf diesem Gerät durch die Liste aus Anytype; danach lässt sich die bisherige wieder dazunehmen. „Zusammenführen“ behält beide.`
              : 'Auf diesem Gerät ist die Merkliste noch leer.'}
          </p>
          <div className="flex w-full flex-col items-start gap-[10px] border-t border-line pt-[14px]">
            {creatingNew ? (
              <div className="flex w-full flex-wrap items-center gap-[10px]">
                <TextInput
                  autoFocus
                  value={newNoteName}
                  onChange={(event) => setNewNoteName(event.target.value)}
                  aria-label="Name der neuen Notiz"
                  className="min-w-[200px] flex-1"
                />
                <Button type="button" size="sm" disabled={busy || !newNoteName.trim()} onClick={() => void createNote(newNoteName.trim())}>
                  Anlegen und verbinden
                </Button>
                <button type="button" onClick={() => setCreatingNew(false)} className={`${linkClass} text-small`}>
                  Abbrechen
                </button>
              </div>
            ) : (
              <p className="flex flex-wrap items-center gap-x-[18px] gap-y-[6px] text-small text-prose">
                <button type="button" disabled={busy} onClick={() => setCreatingNew(true)} className={linkClass}>
                  Eigene, neue Notiz anlegen
                </button>
                {otherSpace}
              </p>
            )}
          </div>
        </div>
      )
    } else {
      body = (
        <div className="flex flex-col items-start gap-[12px]">
          <p className="max-w-[60ch] text-small leading-[1.55] text-prose">
            In „{selectedSpace.name || 'Ohne Namen'}“ gibt es noch keine Merkliste. Sondra legt die Seite „Sondra · Merkliste“ an
            {count > 0 ? ` — mit den ${count} ${count === 1 ? 'Serie' : 'Serien'} dieses Geräts` : ''}.
          </p>
          <div className="flex flex-wrap items-center gap-x-[18px] gap-y-[8px]">
            <Button type="button" size="sm" disabled={busy} onClick={() => void createNote('Sondra · Merkliste')}>
              Anlegen und verbinden
            </Button>
            {otherSpace}
          </div>
        </div>
      )
    }
  } else if (needsSpace) {
    body = (
      <div className="flex flex-col items-start gap-[12px]">
        <p className="text-small text-prose">In welchem Space soll die Merkliste liegen?</p>
        {spaces === null ? (
          problem ? (
            <Button type="button" size="sm" variant="quiet" disabled={busy} onClick={() => void loadSpaces()}>
              Spaces erneut laden
            </Button>
          ) : (
            <p className="text-small text-prose">Die Spaces werden geladen …</p>
          )
        ) : spaces.length === 0 ? (
          <p className="max-w-[60ch] text-small leading-[1.55] text-prose">
            Anytype zeigt Sondra keinen Space. Legen Sie dort einen an — oder trennen Sie, verbinden Sie neu und geben Sie beim
            Bestätigen in Anytype einen Space frei.
          </p>
        ) : (
          <ChoiceRow value={pick} options={spaces.map((space) => ({ value: space.id, label: space.name || 'Ohne Namen' }))} onChange={setPick} />
        )}
        <div className="flex flex-wrap items-center gap-[12px]">
          {spaces && spaces.length > 0 ? (
            <Button
              type="button"
              size="sm"
              disabled={busy || !pick}
              onClick={() => {
                const space = spaces.find((entry) => entry.id === pick)
                if (space) void loadNotesForSpace(space)
              }}
            >
              Diesen Space nehmen
            </Button>
          ) : null}
          {choosing ? (
            <button type="button" onClick={() => setChoosing(false)} className={`${linkClass} text-small`}>
              Abbrechen
            </button>
          ) : null}
        </div>
      </div>
    )
  } else {
    body = (
      <div className="flex flex-col items-start gap-[14px]">
        <p className="text-body text-prose">
          Verbunden mit „{status.space?.name || 'Ohne Namen'}“
          {status.note?.name ? ` · Notiz „${status.note.name}“` : ''}.
          <span className="text-muted">
            {' '}
            {link.sync.running ? 'Gleicht gerade ab …' : link.sync.at ? `Zuletzt abgeglichen um ${clock(link.sync.at)}.` : ''}
          </span>
        </p>
        {loaded ? (
          <p role="status" className="flex flex-wrap items-center gap-x-[12px] gap-y-[4px] text-small text-prose">
            <span>
              Aus Anytype geladen: {loaded.count} {loaded.count === 1 ? 'Serie' : 'Serien'}.
            </span>
            <button type="button" onClick={takeBack} className={`${linkClass} font-semibold`}>
              Bisherige Liste dieses Geräts dazunehmen
            </button>
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-[18px] gap-y-[8px]">
          <Button type="button" size="sm" disabled={link.sync.running} onClick={() => void link.run()}>
            Jetzt abgleichen
          </Button>
          <button type="button" onClick={chooseAgain} className={`${linkClass} text-small`}>
            Anderen Space oder Notiz wählen
          </button>
          <button type="button" onClick={() => void forget()} disabled={busy} className={`${linkClass} text-small`}>
            Trennen
          </button>
        </div>
        {!status.lasting ? (
          <p className="text-small text-prose">
            Windows kann den Zugang hier nicht verschlüsselt ablegen; nach einem Neustart von Sondra fragt es nach einem neuen
            Code.
          </p>
        ) : null}
      </div>
    )
  }

  return (
    <Dialog open onClose={onClose} title="Merkliste in Anytype" size="md">
      <div className="flex flex-col gap-[18px]">
        <p className="max-w-[60ch] text-small leading-[1.55] text-prose">
          Sondra legt die Merkliste als Seite in Anytype ab und gleicht sie bei jeder Änderung ab — so haben Sie sie auf allen
          Geräten, auch auf dem Handy. Covers aus Dateien bleiben auf diesem Rechner.
        </p>
        <div className="border-t border-line pt-[16px]">{body}</div>
        {problem ? (
          <Notice tone="error" title="Hat nicht geklappt">
            {problem.text}
            {problem.detail ? <span className="mt-[4px] block break-words text-micro text-muted">{problem.detail}</span> : null}
          </Notice>
        ) : null}
      </div>
    </Dialog>
  )
}

/**
 * The list as a file.
 */
function Transfer({ items, link, onAnytype }: { items: SavedLinkItem[]; link: AnytypeLink; onAnytype: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [done, setDone] = useState<{ before: SavedLinkItem[]; message: string } | null>(null)

  const exportFile = () => {
    const day = new Date().toISOString().slice(0, 10)
    saveBytes(exportMerklisteSqlite(items), `Sondra-Merkliste-${day}.sqlite`, 'application/vnd.sqlite3')
  }

  const importFile = async (file: File) => {
    setProblem(null)
    setDone(null)
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const { result, before, saved } = importMerkliste(readMerklisteFile(bytes))
      if (!saved) {
        setProblem('Für die eingelesene Liste reicht der Speicher auf diesem Gerät nicht — meist sind es zu grosse Cover.')
        return
      }
      const parts = [
        result.added ? `${result.added} neu` : null,
        result.updated ? `${result.updated} auf neuerem Stand` : null,
        result.same ? `${result.same} schon gleich` : null,
        result.kept ? `${result.kept} hier neuer, behalten` : null,
      ].filter(Boolean)
      setDone({ before, message: `Eingelesen: ${parts.join(' · ')}.` })
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Die Datei liess sich nicht lesen.')
    }
  }

  const driveConfigured = useDrive((state) => state.configured)
  const driveOn = useDrive((state) => driveLinked(state) && state.settings.merkliste)
  const driveConnected = useDrive((state) => state.connected)
  const driveSync = useDrive((state) => state.merkSync)

  const [anilistOpen, setAnilistOpen] = useState(false)
  const [anilistSettings, setAnilistState] = useState<AniListSettings>(() => getAniListSettings())
  const [tokenDraft, setTokenDraft] = useState(anilistSettings.anilistToken)
  const [verifyingToken, setVerifyingToken] = useState(false)
  const [syncingAnilist, setSyncingAnilist] = useState(false)
  const [anilistMessage, setAnilistMessage] = useState<string | null>(null)

  useEffect(() => {
    return onAniListSettings(() => {
      const next = getAniListSettings()
      setAnilistState(next)
      setTokenDraft(next.anilistToken)
    })
  }, [])

  const handleVerifyToken = async () => {
    const clean = tokenDraft.trim()
    if (!clean) {
      setAniListSettings({ anilistToken: '', anilistUser: null, enabled: false })
      setAnilistMessage('AniList-Verbindung getrennt.')
      return
    }
    setVerifyingToken(true)
    setAnilistMessage(null)
    try {
      const viewer = await verifyAniListToken(clean)
      if (!viewer) {
        setAnilistMessage('Ungültiges AniList-Token. Bitte ein gültiges Personal Access Token einfügen.')
      } else {
        setAniListSettings({
          anilistToken: clean,
          anilistUser: viewer.name,
          enabled: true,
        })
        setAnilistMessage(`Verbunden als „${viewer.name}“. Automatischer Fortschritts-Abgleich ist aktiv.`)
      }
    } finally {
      setVerifyingToken(false)
    }
  }

  const handleImportAniList = async () => {
    setSyncingAnilist(true)
    setAnilistMessage(null)
    try {
      const entries = await fetchAniListCollection()
      if (entries.length === 0) {
        setAnilistMessage('Keine Anime-Einträge auf diesem AniList-Konto gefunden.')
        return
      }
      const mapped = entries.map((e) => {
        const statusMap: Record<string, SavedLinkStatus> = {
          watching: 'watching',
          planned: 'later',
          paused: 'paused',
          dropped: 'paused',
          done: 'done',
        }
        const total = e.totalEpisodes && e.totalEpisodes > 0 ? e.totalEpisodes : Math.max(12, e.progress)
        const watched = Array.from({ length: Math.min(e.progress, total) }, (_, i) => i + 1)
        return createMerkItem({
          title: e.title,
          url: '',
          season: 1,
          episode: Math.min(total, Math.max(1, e.progress + 1)),
          seasons: [{ number: 1, episodes: e.totalEpisodes ?? null, watched }],
          status: statusMap[e.status] ?? 'watching',
          cover: e.coverUrl ?? undefined,
          tags: ['AniList'],
        })
      })
      const { result, before } = importMerkliste(mapped)
      setDone({
        before,
        message: `Von AniList importiert: ${result.added} neu · ${result.updated} aktualisiert.`,
      })
      setAnilistMessage(`${entries.length} Serien von AniList abgeglichen (${result.added} neu, ${result.updated} aktualisiert).`)
    } catch (err) {
      setAnilistMessage(err instanceof Error ? err.message : 'AniList-Import fehlgeschlagen.')
    } finally {
      setSyncingAnilist(false)
    }
  }

  return (
    <div className="flex flex-col gap-[12px] border-t border-line pt-[14px]">
      {anilistOpen ? (
        <Dialog open onClose={() => setAnilistOpen(false)} title="AniList / MyAnimeList Synchronisation" size="md">
          <div className="flex flex-col gap-[16px]">
            <p className="text-small text-prose leading-[1.55]">
              Wenn aktiv, aktualisiert Sondra beim Abhaken einer Folge (oder wenn eine Folge im Player zu Ende läuft)
              automatisch Ihren Fortschritt auf <strong>AniList</strong>. MyAnimeList-XML- und AniList-JSON-Listen
              können zudem jederzeit direkt eingelesen werden.
            </p>
            <Toggle
              label="Fortschritt beim Schauen automatisch mit AniList synchronisieren"
              checked={anilistSettings.enabled}
              onChange={(checked) => setAniListSettings({ enabled: checked })}
            />
            <div className="flex flex-col gap-[6px]">
              <label className="text-small font-medium text-ink">
                AniList Access Token {anilistSettings.anilistUser ? `(Verbunden: ${anilistSettings.anilistUser})` : ''}
              </label>
              <div className="flex items-center gap-[8px]">
                <TextInput
                  type="password"
                  value={tokenDraft}
                  onChange={(e) => setTokenDraft(e.target.value)}
                  placeholder="AniList Personal Access Token einfügen…"
                  className="flex-1 font-mono text-micro"
                />
                <Button type="button" size="sm" onClick={() => void handleVerifyToken()} disabled={verifyingToken}>
                  {verifyingToken ? 'Prüft…' : 'Verbinden'}
                </Button>
              </div>
              <span className="text-micro text-muted">
                Token unter anilist.co → Settings → Developer erstellen oder OAuth-Token einfügen.
              </span>
            </div>
            {anilistSettings.anilistUser ? (
              <div className="flex flex-wrap items-center justify-between gap-[10px] rounded-card border border-line bg-panel-soft/60 px-[12px] py-[10px]">
                <span className="text-small text-ink">
                  Konto <strong>{anilistSettings.anilistUser}</strong> verknüpft
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="quiet"
                  disabled={syncingAnilist}
                  onClick={() => void handleImportAniList()}
                >
                  {syncingAnilist ? 'Lädt Liste…' : 'Anime-Liste von AniList importieren'}
                </Button>
              </div>
            ) : null}
            {anilistMessage ? (
              <p className="text-small text-ink font-medium">{anilistMessage}</p>
            ) : null}
            <div className="flex justify-end border-t border-line pt-[12px]">
              <Button type="button" variant="quiet" onClick={() => setAnilistOpen(false)}>
                Schliessen
              </Button>
            </div>
          </div>
        </Dialog>
      ) : null}
      {driveOn ? (
        <div className="flex flex-wrap items-baseline justify-between gap-x-[20px] gap-y-[6px] text-small">
          <span role="status" className="text-prose">
            {driveSync.running
              ? 'Gleicht mit Google Drive ab …'
              : !driveConnected
                ? 'Über Google Drive abgeglichen — dafür bei Google anmelden.'
                : driveSync.at
                  ? `Über Google Drive abgeglichen · ${clock(driveSync.at)}${driveSync.received ? ` · ${driveSync.received} von dort` : ''}`
                  : 'Über Google Drive abgeglichen.'}
          </span>
          <span className="flex flex-wrap gap-x-[18px] gap-y-[4px]">
            <button type="button" onClick={() => void syncMerklisteNow()} disabled={driveSync.running} className={linkClass}>
              {driveConnected ? 'Jetzt abgleichen' : 'Drive anmelden'}
            </button>
            <button type="button" onClick={openDriveDialog} className={linkClass}>
              Google Drive
            </button>
          </span>
        </div>
      ) : null}
      {driveOn && driveSync.problem && driveSync.problem.code !== 'expired' ? (
        <Notice tone="warn" title="Abgleich mit Google Drive">
          {merkSyncProblemText(driveSync.problem)}
        </Notice>
      ) : null}
      <div className="flex flex-wrap items-baseline justify-between gap-x-[20px] gap-y-[6px] text-small">
        <span className="text-prose">
          {link.connected
            ? link.sync.running
              ? 'Gleicht mit Anytype ab …'
              : `Mit Anytype abgeglichen · „${link.status?.space?.name || 'Ohne Namen'}“${link.sync.at && !link.sync.error ? ` · ${clock(link.sync.at)}` : ''}`
            : driveOn
              ? 'Auf diesem Gerät und in Google Drive.'
              : link.available
                ? 'Nur auf diesem Gerät gespeichert.'
                : driveConfigured
                  ? 'Nur auf diesem Gerät gespeichert. Über Google Drive teilen es alle Ihre Geräte.'
                  : 'Nur auf diesem Gerät gespeichert. Mit Anytype abgleichen geht in der Sondra-App.'}
        </span>
        <span className="flex flex-wrap gap-x-[18px] gap-y-[4px]">
          {items.length > 0 ? (
            <button type="button" onClick={exportFile} className={linkClass}>
              Exportieren (SQLite)
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className={linkClass}
            title="Sondra SQLite / JSON, MyAnimeList XML oder AniList JSON einlesen"
          >
            Aus Datei einlesen (SQLite / JSON / MAL-XML)
          </button>
          {driveConfigured && !driveOn ? (
            <button
              type="button"
              onClick={() => {
                // The switch on; not connected yet, the sign-in opens within this click, the dialog beside it.
                setDriveSetting({ merkliste: true })
                if (!driveConnected) void connectDrive()
                openDriveDialog()
              }}
              className={linkClass}
            >
              Über Google Drive abgleichen
            </button>
          ) : null}
          {link.available ? (
            <button type="button" onClick={onAnytype} className={linkClass}>
              {link.connected ? 'Anytype' : 'Mit Anytype verbinden'}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setAnilistOpen(true)}
            className={linkClass}
            title="Fortschritt automatisch mit AniList / MyAnimeList abgleichen"
          >
            {anilistSettings.enabled && anilistSettings.anilistUser
              ? `AniList (${anilistSettings.anilistUser})`
              : 'AniList / MAL Sync'}
          </button>
        </span>
      </div>
      {link.connected && link.sync.error ? (
        <Notice tone="warn" title="Abgleich mit Anytype">
          {ANYTYPE_PROBLEM[link.sync.error]}
        </Notice>
      ) : null}
      {problem ? (
        <Notice tone="error" title="Nicht eingelesen">
          {problem}
        </Notice>
      ) : null}
      {done ? (
        <p role="status" className="rise flex flex-wrap items-center gap-x-[12px] text-small text-prose">
          <span>{done.message}</span>
          <button
            type="button"
            onClick={() => {
              revertImport(done.before)
              setDone(null)
            }}
            className={`${linkClass} font-semibold`}
          >
            Rückgängig
          </button>
        </p>
      ) : null}
      <input
        ref={fileRef}
        type="file"
        accept=".sqlite,.db,.sqlite3,.json,.xml,application/vnd.sqlite3,application/x-sqlite3,application/json,text/xml,application/xml"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void importFile(file)
        }}
      />
    </div>
  )
}

function EmptyState({ onAdd, onFolder }: { onAdd: () => void; onFolder: () => void }) {
  return (
    <div className="grid gap-[24px] border-t border-line pt-[20px] sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex flex-col gap-[12px]">
        <p className="text-subheading text-ink">Welche Serien schauen Sie?</p>
        <p className="max-w-[60ch] text-small leading-[1.55] text-prose">
          Tippen Sie einen Namen ein — oder wählen Sie einen Ordner mit Folgen, dann erkennt Sondra die Serien an den Dateinamen und merkt sich,
          wie weit Sie sind.
        </p>
        <div className="flex flex-wrap gap-[8px]">
          <Button type="button" onClick={onFolder}>
            Ordner mit Serien wählen
          </Button>
          <Button type="button" variant="quiet" onClick={onAdd}>
            Eine Serie eintippen
          </Button>
        </div>
      </div>
      {/* What it will look like, drawn with the tile itself. */}
      <div aria-hidden className="grid grid-cols-4 gap-[10px] self-start opacity-60">
        {[1, 2, 3].map((n) => (
          <span key={n} className="relative aspect-[2/3] overflow-hidden rounded-card bg-panel-mid">
            <span className="absolute inset-0 flex items-center justify-center text-[36px] leading-none text-ink/30">{n}</span>
            <span className="absolute inset-x-[8px] bottom-[8px]">
              <ProgressBar fraction={n === 1 ? 1 : n === 2 ? 0.45 : 0} label="" />
            </span>
          </span>
        ))}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* One series                                                                  */
/* -------------------------------------------------------------------------- */

/** The nearest cover with its frame: the part's, the season's, the series'. */
function coverOf(item: SavedLinkItem, season: MerkSeason, part: SeasonPart): { src: string; frame?: CoverFrame } | null {
  if (part.cover) return { src: part.cover, frame: part.coverFrame }
  if (season.cover) return { src: season.cover, frame: season.coverFrame }
  if (item.cover) return { src: item.cover, frame: item.coverFrame }
  return null
}

/** A season after the last; a series seen to the end goes on where it starts. */
function addSeasonTo(item: SavedLinkItem) {
  const seasons = seasonsOf(item)
  const highest = seasons.reduce((max, season) => Math.max(max, season.number), 0)
  const next = [...seasons, { number: highest + 1, episodes: null, watched: [] }]
  updateMerkItem(item.id, caughtUp(seasons) ? settle(item, next, highest + 1) : { seasons: next })
}

/** The cover a series is shown with: its own, else that of its first season. */
function seriesCover(item: SavedLinkItem): { src: string; frame?: CoverFrame } | null {
  if (item.cover) return { src: item.cover, frame: item.coverFrame }
  const first = seasonsOf(item)[0]
  return first ? coverOf(item, first, partsOf(first)[0]) : null
}

/**
 * One series in the overview: its poster, its name, where it stands, a bar.
 * Everything else — seasons, buttons — is one click further, on the
 * series' own page. Hover or focus brings up how far and how many seasons.
 */
/** „Staffel 2 mit 12 Folgen“, „Staffel 1, Folgen 29–30“: what is new online, in words. */
function newsLabel(news: OnlineNews): string {
  if (news.newSeason) return `Staffel ${news.season} mit ${news.to} ${news.to === 1 ? 'Folge' : 'Folgen'}`
  if (news.countUnknown) return `Staffel ${news.season} hat ${news.to} Folgen`
  return `Staffel ${news.season}, ${news.from === news.to ? `Folge ${news.from}` : `Folgen ${news.from}–${news.to}`}`
}

/** How the overview shows the series: posters on a shelf, or a list of lines. */
const VIEW_KEY = 'sondra:merkliste:ansicht'

function readView(): MerkView {
  try {
    return asMerkView(localStorage.getItem(VIEW_KEY))
  } catch {
    return 'poster'
  }
}


/**
 * One series as a line of the list: a small poster, the name and where it
 * stands, the bar with its count, what is left, and the step forward. For a
 * long list, where the shelf of posters asks for a lot of scrolling.
 */
function SeriesRow({ item, onOpen, isFocused, chosen = false }: { item: SavedLinkItem; onOpen: () => void; isFocused?: boolean; chosen?: boolean }) {
  const progress = itemProgress(item)
  const cover = seriesCover(item)
  const [broken, setBroken] = useState<string | null>(null)
  const poster = useCoversShown() && cover && cover.src !== broken ? cover : null
  const done = caughtUp(seasonsOf(item))
  const stand = standLabel(item)
  const canAdvance = !done && item.episode !== null
  const inFolder = useEpisodesInFolder(item.id)
  const playable = canAdvance ? hereInFolder(item, inFolder) : null
  const news = onlineNews(item)
  const left = leftLabel(item)
  const goal = item.goal ? goalState(item, item.goal) : null

  return (
    <li
      onClick={onOpen}
      data-pick={item.id}
      data-chosen={chosen ? '' : undefined}
      className={`cv-line group grid max-w-none cursor-pointer ${chosen ? 'bg-panel-soft ring-2 ring-inset ring-ink' : ''} grid-cols-[40px_minmax(0,1fr)_76px] items-center gap-x-[14px] rounded-nav border-t border-line px-[8px] py-[8px] first:border-t-0 hover:bg-panel-soft sm:grid-cols-[44px_minmax(0,1fr)_150px_76px] lg:grid-cols-[44px_minmax(0,1fr)_170px_190px_76px] ${
        isFocused ? 'ring-2 ring-ink' : ''
      }`}
    >
      <span
        aria-hidden
        className={`relative block w-full overflow-hidden rounded-[6px] ${poster ? 'bg-stage' : 'bg-panel-mid'}`}
        style={{ aspectRatio: ratioOf(item.tileFormat) }}
      >
        {poster ? <CoverImage src={poster.src} frame={poster.frame} onError={() => setBroken(poster.src)} /> : null}
      </span>

      <div className="flex min-w-0 flex-col gap-[2px]">
        <span className="flex min-w-0 items-center gap-[8px]">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation()
              onOpen()
            }}
            className="press truncate text-left text-body font-semibold text-ink decoration-rule underline-offset-[3px] hover:underline"
            title={item.title}
          >
            {item.title}
          </button>
          <Stars value={item.rating} size="size-[11px]" />
        </span>
        <span className="flex min-w-0 items-center gap-[6px] text-small text-prose">
          {done ? <RowMark state="done" /> : null}
          <span className="truncate">{stand}</span>
          {news ? (
            <span className="flex shrink-0 items-center gap-[4px] font-medium text-accent-strong" title={`Neu auf AniWorld: ${newsLabel(news)}`}>
              <span aria-hidden className="size-[5px] rounded-pill bg-accent-strong" />
              Neu
            </span>
          ) : null}
        </span>
        {/* Below sm the bar stands here, under the name. */}
        <span className="mt-[4px] block sm:hidden">
          <ProgressBar fraction={progress.fraction ?? (progress.watched > 0 ? null : 0)} label={`${item.title}: gesehen`} />
        </span>
      </div>

      <span className="hidden flex-col gap-[5px] sm:flex">
        <ProgressBar fraction={progress.fraction ?? (progress.watched > 0 ? null : 0)} label={`${item.title}: gesehen`} />
        <span className="value text-micro text-prose">{progress.total ? `${progress.watched}/${progress.total}` : `${progress.watched} gesehen`}</span>
      </span>

      <span className="hidden flex-col text-small text-prose lg:flex">
        <span>{left ?? (done ? 'Alles gesehen' : '—')}</span>
        {goal && !goal.reached ? <span className="text-ink">Ziel: noch {goal.left}</span> : null}
      </span>

      <span className="flex shrink-0 items-center justify-end gap-[6px]">
        {playable ? (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation()
              playEpisode(inFolder, playable.season, playable.episode)
            }}
            aria-label={`${hereLabel(item)} aus dem Ordner abspielen`}
            title={`${hereLabel(item)} aus dem Ordner abspielen — ${playable.file.name}`}
            className="press grid h-[26px] w-[30px] place-items-center rounded-pill bg-ink text-on-ink hover:bg-ink-hover"
          >
            <PlayGlyph className="size-[11px]" />
          </button>
        ) : null}
        {canAdvance ? (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation()
              markSeen(item)
            }}
            aria-label={`${hereLabel(item)} von ${item.title} als gesehen markieren`}
            title={`${hereLabel(item)} als gesehen markieren`}
            className="press rounded-pill bg-raised px-[10px] py-[3px] text-small font-medium text-ink ring-1 ring-inset ring-line hover:bg-ink hover:text-on-ink hover:ring-ink"
          >
            +1
          </button>
        ) : null}
      </span>
    </li>
  )
}

/**
 * A series one is watching, as a card of the band at the top: the poster, the episode that comes next,
 * how far, what is left, and the next step — play it from the folder, or tick it off.
 */
function WatchingCard({
  item,
  onOpen,
  isFocused,
  onFocus,
}: {
  item: SavedLinkItem
  onOpen: () => void
  isFocused?: boolean
  onFocus?: (event: React.FocusEvent<HTMLElement>) => void
}) {
  const progress = itemProgress(item)
  const cover = seriesCover(item)
  const [broken, setBroken] = useState<string | null>(null)
  const poster = useCoversShown() && cover && cover.src !== broken ? cover : null
  const done = caughtUp(seasonsOf(item))
  const canAdvance = !done && item.episode !== null
  const inFolder = useEpisodesInFolder(item.id)
  const playable = canAdvance ? hereInFolder(item, inFolder) : null
  const news = onlineNews(item)
  const left = leftLabel(item)
  const goal = item.goal ? goalState(item, item.goal) : null
  const stand = standLabel(item)
  const counted = progress.total ? `${progress.watched} von ${progress.total} gesehen` : `${progress.watched} gesehen`

  return (
    <ContinueCard
      label={`${item.title}: ${stand}, ${counted}`}
      ratio={ratioOf(item.tileFormat)}
      poster={poster ? <CoverImage src={poster.src} frame={poster.frame} onError={() => setBroken(poster.src)} /> : <NamePoster title={item.title} />}
      title={item.title}
      rating={item.rating}
      line={
        <>
          {done ? <RowMark state="done" /> : null}
          <span>{done ? stand : `Weiter mit ${stand}`}</span>
          {news ? (
            <span className="flex items-center gap-[4px] font-medium text-accent-strong" title={`Neu auf AniWorld: ${newsLabel(news)}`}>
              <span aria-hidden className="size-[5px] rounded-pill bg-accent-strong" />
              Neu
            </span>
          ) : null}
        </>
      }
      fraction={progress.fraction ?? (progress.watched > 0 ? null : 0)}
      progress={counted}
      meta={left ?? undefined}
      note={goal && !goal.reached ? `Ziel: noch ${goal.left}` : undefined}
      onOpen={onOpen}
      focused={isFocused}
      onFocus={onFocus}
      onKeyDown={(event) => {
        if ((event.key === '+' || event.key === ' ') && canAdvance) {
          event.preventDefault()
          markSeen(item)
        }
      }}
      actions={
        <>
          {playable ? (
            <Button
              type="button"
              size="sm"
              onClick={() => playEpisode(inFolder, playable.season, playable.episode)}
              aria-label={`${hereLabel(item)} aus dem Ordner abspielen`}
              title={`${hereLabel(item)} aus dem Ordner abspielen — ${playable.file.name}`}
            >
              <PlayGlyph />
              Abspielen
            </Button>
          ) : null}
          {canAdvance ? (
            <Button
              type="button"
              size="sm"
              variant={playable ? 'quiet' : 'primary'}
              onClick={() => markSeen(item)}
              aria-label={`${hereLabel(item)} von ${item.title} als gesehen markieren`}
              title={`${hereLabel(item)} als gesehen markieren (+ oder Leertaste)`}
            >
              +1 gesehen
            </Button>
          ) : null}
        </>
      }
    />
  )
}

function SeriesTile({
  item,
  onOpen,
  isFocused,
  onFocus,
  dense = false,
}: {
  item: SavedLinkItem
  onOpen: () => void
  isFocused?: boolean
  onFocus?: (event: React.FocusEvent<HTMLDivElement>) => void
  /** 1.3.4 „Kompakt“: the poster, the name and the bar — no source line, no hover text. */
  dense?: boolean
}) {
  const progress = itemProgress(item)
  const news = onlineNews(item)
  const cover = seriesCover(item)
  const [broken, setBroken] = useState<string | null>(null)
  const poster = useCoversShown() && cover && cover.src !== broken ? cover : null
  const count = seasonsOf(item).filter((season) => season.number > 0).length
  const done = caughtUp(seasonsOf(item))
  const stand = standLabel(item)
  const badge = item.url ? sourceBadgeForUrl(item.url) : null
  const canAdvance = !done && item.episode !== null
  const inFolder = useEpisodesInFolder(item.id)
  const playable = canAdvance ? hereInFolder(item, inFolder) : null
  const goal = item.goal ? goalState(item, item.goal) : null

  return (
    <div
      tabIndex={0}
      onFocus={onFocus}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          onOpen()
        } else if ((e.key === '+' || e.key === ' ') && canAdvance) {
          e.preventDefault()
          markSeen(item)
        }
      }}
      className={`group flex min-w-0 flex-col rounded-card text-left outline-none ${dense ? 'gap-[6px]' : 'gap-[10px]'}`}
    >
      <button
        type="button"
        tabIndex={-1}
        onClick={onOpen}
        aria-label={`${item.title}: ${stand}, ${progress.total ? `${progress.watched} von ${progress.total} gesehen` : `${progress.watched} gesehen`}`}
        // The keyboard's place is a ring round the poster, as on the season
        // tiles — not round the whole column, and never after a click.
        className={`press relative block w-full overflow-hidden rounded-card text-left ${poster ? 'bg-stage' : 'bg-panel-mid'} ${
          isFocused ? 'ring-2 ring-ink ring-offset-2 ring-offset-canvas' : 'group-focus-visible:ring-2 group-focus-visible:ring-ink group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-canvas'
        }`}
        style={{ aspectRatio: ratioOf(item.tileFormat) }}
      >
        {poster ? (
          <CoverImage src={poster.src} frame={poster.frame} onError={() => setBroken(poster.src)} />
        ) : (
          <span className="absolute inset-0 transition-opacity duration-[var(--dur-base)] group-hover:opacity-0 group-focus-visible:opacity-0">
            <NamePoster title={item.title} />
          </span>
        )}
        
        {/* Rating badge top-right */}
        {item.rating ? (
          <span className="absolute top-[8px] right-[8px] z-10 flex items-center gap-[3px] rounded-pill bg-stage/90 px-[6px] py-[2px] text-micro font-semibold text-stage-ink ring-1 ring-inset ring-white/15">
            <span className="text-stage-accent">★</span>
            <span>{item.rating}</span>
          </span>
        ) : null}

        {/* Hover overlay */}
        {dense ? null : <span
          aria-hidden
          className={`absolute inset-x-0 bottom-0 flex translate-y-[6px] flex-col gap-[4px] px-[12px] pb-[12px] pt-[52px] opacity-0 transition-[opacity,translate] duration-[var(--dur-base)] ease-[var(--ease-settle)] group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100 ${
            poster ? 'bg-gradient-to-t from-stage/80 via-stage/45 to-transparent text-stage-ink' : 'text-ink'
          }`}
        >
          <span className="text-subheading leading-none">
            {progress.fraction !== null ? `${Math.round(progress.fraction * 100)} %` : progress.watched}
          </span>
          <span className="text-small font-semibold">
            {count} {count === 1 ? 'Staffel' : 'Staffeln'} · öffnen
          </span>
        </span>}
      </button>

      <div className="flex min-w-0 flex-col gap-[4px] px-[1px]">
        <button
          type="button"
          tabIndex={-1}
          onClick={onOpen}
          className={`press truncate text-left font-semibold leading-snug text-ink decoration-rule underline-offset-[3px] hover:underline ${dense ? 'text-small' : 'text-body'}`}
          title={item.title}
        >
          {item.title}
        </button>
        <div className={`flex items-center justify-between gap-[6px] text-prose min-h-[22px] ${dense ? 'text-micro' : 'text-small'}`}>
          <span className="flex items-center gap-[6px] min-w-0 truncate">
            {done ? <RowMark state="done" /> : null}
            <span className="truncate">{stand}</span>
          </span>
          <span className="flex shrink-0 items-center gap-[4px]">
          {playable ? (
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation()
                playEpisode(inFolder, playable.season, playable.episode)
              }}
              aria-label={`${hereLabel(item)} aus dem Ordner abspielen`}
              title={`${hereLabel(item)} aus dem Ordner abspielen — ${playable.file.name}`}
              className="press grid h-[20px] w-[24px] place-items-center rounded-pill bg-ink text-on-ink hover:bg-ink-hover"
            >
              <PlayGlyph className="size-[10px]" />
            </button>
          ) : null}
          {canAdvance ? (
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation()
                markSeen(item)
              }}
              title={`${hereLabel(item)} als gesehen markieren (+ oder Leertaste)`}
              className="press shrink-0 rounded-pill bg-panel-soft px-[8px] py-[1px] text-micro font-medium text-ink ring-1 ring-inset ring-line hover:bg-ink hover:text-on-ink hover:ring-ink"
            >
              +1
            </button>
          ) : null}
          </span>
        </div>
        <ProgressBar fraction={progress.fraction ?? (progress.watched > 0 ? null : 0)} label={`${item.title}: gesehen`} />
        {dense ? null : <div className="flex items-center justify-between gap-[4px] min-h-[1.25em] text-micro">
          <span className="text-muted font-mono truncate">{badge || '\u00A0'}</span>
          {news ? (
            <span
              className="shrink-0 flex items-center gap-[3px] font-sans font-medium text-accent-strong"
              title={`Neu auf AniWorld: ${newsLabel(news)}`}
            >
              <span className="size-[4px] rounded-full bg-accent-strong" />
              <span>Neu</span>
            </span>
          ) : goal && !goal.reached ? (
            <span className="shrink-0 font-sans font-medium text-ink" title={goalSentence(goal, item.goal!, parseDay(item.goal!.by))}>
              Ziel · noch {goal.left}
            </span>
          ) : item.tags && item.tags.length > 0 ? (
            <span className="text-muted/70 font-sans truncate">#{item.tags[0]}</span>
          ) : null}
        </div>}
      </div>
    </div>
  )
}

/**
 * A series as a tile of the „Kacheln“ view (1.3.5): the cover fills the tile, the state is a mark at its top,
 * and a plate at its foot says the name, where one stands, the share seen — with +1 at hand.
 */
function MerkKachel({ item, onOpen }: { item: SavedLinkItem; onOpen: () => void }) {
  const progress = itemProgress(item)
  const cover = seriesCover(item)
  const [broken, setBroken] = useState<string | null>(null)
  const poster = useCoversShown() && cover && cover.src !== broken ? cover : null
  const done = caughtUp(seasonsOf(item))
  const stand = standLabel(item)
  const canAdvance = !done && item.episode !== null
  const status = statusOf(item)
  const stateLabel = STATUS_OPTIONS.find((option) => option.value === status)?.label ?? 'Später'
  const share = progress.fraction !== null ? `${Math.round(progress.fraction * 100)} %` : progress.watched > 0 ? `${progress.watched} gesehen` : ''

  return (
    <KachelFrame
      label={`${item.title}: ${stand}, ${progress.total ? `${progress.watched} von ${progress.total} gesehen` : `${progress.watched} gesehen`}`}
      onOpen={onOpen}
      fallback={item.title}
      cover={poster ? <CoverImage src={poster.src} frame={poster.frame} onError={() => setBroken(poster.src)} /> : null}
      stateLabel={stateLabel}
      stateMark={<ShapeMark shape={stateShape(status)} tint="bg-ink" className="size-[9px]" />}
      rating={item.rating}
      plate={
        <>
          <span className="truncate text-small font-semibold leading-snug text-ink" title={item.title}>
            {item.title}
          </span>
          <span className="flex min-w-0 items-center justify-between gap-[6px] text-micro text-prose">
            <span className="flex min-w-0 items-center gap-[5px]">
              {done ? <RowMark state="done" /> : null}
              <span className="truncate">{stand}</span>
            </span>
            {canAdvance ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  markSeen(item)
                }}
                aria-label={`${hereLabel(item)} von ${item.title} als gesehen markieren`}
                title={`${hereLabel(item)} als gesehen markieren`}
                className="press pointer-events-auto shrink-0 rounded-pill bg-ink px-[8px] py-[1px] text-micro font-semibold text-on-ink hover:bg-ink-hover"
              >
                +1
              </button>
            ) : share ? (
              <span className="value shrink-0">{share}</span>
            ) : null}
          </span>
          <ProgressBar fraction={progress.fraction ?? (progress.watched > 0 ? null : 0)} label={`${item.title}: gesehen`} />
        </>
      }
    />
  )
}

/**
 * One series on its own page: the poster large, where it stands, the next
 * step, and its seasons as tiles. Reached from the overview; back returns to
 * it — the link, or the browser's back.
 */
function SeriesPage({
  item,
  onBack,
  onEdit,
  onSeason,
}: {
  item: SavedLinkItem
  onBack: () => void
  onEdit: () => void
  onSeason: (number: number, part: number) => void
}) {
  const openHere = useOpenHere()
  const { streamHere, streamingId, streamError } = useStreamHere()
  const progress = itemProgress(item)
  const news = onlineNews(item)
  const status = statusOf(item)
  const archived = merkArchived(item, useArchiveRules((state) => state.merk))
  const seasons = seasonsOf(item)
  const kind = episodeKindOf(item.url) ?? 'series'
  const cover = seriesCover(item)
  const [broken, setBroken] = useState<string | null>(null)
  const poster = useCoversShown() && cover && cover.src !== broken ? cover : null
  const last = whenLabel(item.lastOpenedAt)
  const hasUrl = Boolean(item.url.trim())
  const seasonCount = seasons.filter((season) => season.number > 0).length
  const hasFilms = seasons.some((season) => season.number === 0)
  const next = status !== 'done' && item.episode !== null && !caughtUp(seasons)
  const setPanel = useSession((state) => state.setPanel)
  const [batchModalOpen, setBatchModalOpen] = useState(false)
  const [recommending, setRecommending] = useState(false)
  const [checkingUpdates, setCheckingUpdates] = useState(false)
  /** What a check asked for by hand found, when it found no new episode. */
  const [checkNote, setCheckNote] = useState<string | null>(null)

  // Automatic discreet AniWorld update check
  useEffect(() => {
    if (!item.url || !isAniworldUrl(item.url)) return
    const checked = item.onlineAvailable?.checkedAt ?? 0
    if (Date.now() - checked > 4 * 60 * 60 * 1000) {
      void checkOnlineUpdates(item)
    }
  }, [item.url, item.id])

  // Discord Rich Presence update when viewing series
  useEffect(() => {
    updateDiscordPresence({
      details: `Merkliste: ${item.title}`,
      state: item.season === 0 ? `Film ${item.episode ?? 1}` : `Staffel ${item.season} · Folge ${item.episode ?? 1}`,
      assets: {
        large_image: 'sondra',
        large_text: item.title,
      },
    })
    return () => {
      updateDiscordPresence(null)
    }
  }, [item.title, item.season, item.episode])

  /** The better version of an episode, loaded from here: the series with that episode and that language, in the Downloader. */
  const loadUpgrade = (offer: NonNullable<SavedLinkItem['upgrades']>[number]) => {
    const targetUrl = buildUrlWithEpisode(item.url, offer.season, offer.episode)
    requestLookup({ ...item, url: targetUrl, season: offer.season, episode: offer.episode, language: offer.to })
    setPanel('downloader')
  }

  const handleCheckLanguages = async () => {
    setCheckingUpdates(true)
    setCheckNote(null)
    const check = await checkLanguageUpgrades(item, getLanguageOrder(), true)
    setCheckingUpdates(false)
    if (check.asked === 0 && check.unreachable) setCheckNote('AniWorld war nicht zu erreichen. Später noch einmal.')
    else if (check.asked === 0) setCheckNote('Noch keine geladene Folge, für die es eine bessere Fassung geben könnte.')
    else if (check.found.length === 0) setCheckNote('Nichts Besseres: die geladenen Folgen haben die beste Fassung, die es gibt.')
  }

  const handleCheckUpdates = async () => {
    setCheckingUpdates(true)
    setCheckNote(null)
    const info = await checkOnlineUpdates(item)
    setCheckingUpdates(false)
    // A new episode shows itself above; anything else is said here, or the
    // button looked as if it had done nothing.
    if (!info) setCheckNote('AniWorld war nicht zu erreichen. Später noch einmal.')
    else if (!info.hasNew) setCheckNote(`Nichts Neues: online bis Staffel ${info.maxSeason}, Folge ${info.maxEpisode}.`)
    else {
      sendAppNotification({
        title: `Neue Folge: ${item.title}`,
        body: `Online verfügbar bis Staffel ${info.maxSeason}, Folge ${info.maxEpisode}.`,
        kind: 'episode',
      })
    }
  }

  const activeSeason = seasons.find((s) => s.number === item.season) ?? seasons[0]
  const inFolder = useEpisodesInFolder(item.id)
  const folderName = useFolder((state) => state.scan?.name ?? null)
  const playable = next ? hereInFolder(item, inFolder) : null
  const followers = playable ? inFolder.filter((entry) => !entry.seen && (entry.season > playable.season || (entry.season === playable.season && entry.episode > playable.episode))).length : 0

  const leftHere = leftLabel(item)
  const remaining = itemRemainingMinutes(item)

  return (
    <div className="flex flex-col gap-[28px]">
      {recommending ? <ShareDialog items={merkView()} preselect={[item.id]} onClose={() => setRecommending(false)} /> : null}
      {batchModalOpen && activeSeason ? (
        <BatchDownloadModal
          item={item}
          season={activeSeason}
          onClose={() => setBatchModalOpen(false)}
          onTransfer={(batch) => {
            setBatchModalOpen(false)
            requestBatchLookup(batch)
            setPanel('downloader')
          }}
        />
      ) : null}

      <SeriesStage backdrop={poster ? <CoverImage src={poster.src} frame={poster.frame} /> : null}>
          <button type="button" onClick={onBack} className="press inline-flex items-center gap-[6px] rounded-nav text-small text-ink hover:underline">
            <svg viewBox="0 0 16 16" aria-hidden className="size-[14px]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10 3.5L5.5 8l4.5 4.5" />
            </svg>
            Merkliste
          </button>
          <div className="mt-[18px] flex flex-col gap-[20px] sm:flex-row sm:items-end sm:gap-[28px]">
            <span
              className={`relative block w-[132px] shrink-0 overflow-hidden rounded-card sm:w-[176px] lg:w-[208px] ${poster ? 'bg-stage' : 'bg-panel-mid'}`}
              style={{ aspectRatio: ratioOf(item.tileFormat) }}
            >
              {poster ? <CoverImage src={poster.src} frame={poster.frame} onError={() => setBroken(poster.src)} /> : <NamePoster title={item.title} large />}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-[10px]">
              <div className="flex flex-wrap items-center gap-x-[14px] gap-y-[4px]">
                <h2 className="display-lg min-w-0 break-words">{item.title}</h2>
                <Stars value={item.rating} size="size-[16px]" />
              </div>
              <div className="flex max-w-[520px] flex-col gap-[6px]">
                <p className="text-body text-prose">
                  {standLabel(item)}
                  <span className="text-muted">
                    {' · '}
                    {progress.total ? `${progress.watched} von ${progress.total} gesehen` : `${progress.watched} gesehen`}
                  </span>
                </p>
                <ProgressBar fraction={progress.fraction} label={`${item.title}: gesehen`} thick />
                {leftHere ? <p className="text-small text-prose">{leftHere}</p> : null}
                {item.goal ? (
                  <p className="text-small text-ink">
                    {goalSentence(goalState(item, item.goal), item.goal, parseDay(item.goal.by))}
                  </p>
                ) : null}
                <p className="text-small text-muted">
                  {[hasUrl ? sourceBadgeForUrl(item.url) : null, last ? `zuletzt ${last}` : null, STATUS_OPTIONS.find((option) => option.value === status)?.label]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              {item.notes ? <p className="max-w-[72ch] text-small leading-[1.55] text-prose">{item.notes}</p> : null}
              {item.tags && item.tags.length > 0 ? (
                <div className="flex flex-wrap items-center gap-[8px]">
                  {item.tags.map((tag) => (
                    <span key={tag} className="text-micro font-sans font-medium text-muted">
                      #{tag}
                    </span>
                  ))}
                </div>
              ) : null}

              {news ? (
                <div className="mt-[2px] flex flex-wrap items-center justify-between gap-[10px] rounded-card border border-line bg-panel-soft/60 px-[12px] py-[8px]">
                  <div className="flex items-center gap-[8px] text-small text-ink">
                    <span className="size-[6px] shrink-0 rounded-full bg-accent-strong" />
                    <span>
                      Neu auf AniWorld: <strong>{newsLabel(news)}</strong>
                    </span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="quiet"
                    onClick={() => {
                      const taken = takeOnlineNews(item)
                      if (taken) updateMerkItem(item.id, taken)
                    }}
                  >
                    Auf die Merkliste nehmen
                  </Button>
                </div>
              ) : null}

              {!news && kind !== 'list' && (caughtUp(seasons) || status === 'done') ? <SequelOffer item={item} /> : null}

              {item.upgrades && item.upgrades.length > 0 ? (
                <div className="mt-[2px] flex flex-wrap items-center justify-between gap-[10px] rounded-card border border-line bg-panel-soft/60 px-[12px] py-[8px]">
                  <div className="flex items-center gap-[8px] text-small text-ink">
                    <span className="size-[6px] shrink-0 rounded-full bg-accent-strong" />
                    <span>
                      Bessere Sprachfassung: <strong>{upgradeWhere(item.upgrades)}</strong>{' '}
                      {new Set(item.upgrades.map((offer) => offer.to)).size === 1 ? `gibt es jetzt: ${LANG_LABELS[item.upgrades[0].to]}.` : 'gibt es jetzt in besserer Fassung.'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-[8px]">
                    <Button type="button" size="sm" variant="quiet" onClick={() => loadUpgrade(item.upgrades![0])} title="Lädt die Folge in der besseren Fassung; die schon geladene Datei bleibt, wo sie ist">
                      {item.upgrades[0].season === 0 ? `Film ${item.upgrades[0].episode}` : `Folge ${item.upgrades[0].episode}`} laden
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => ignoreUpgrades(item.id)}>
                      Nicht mehr zeigen
                    </Button>
                  </div>
                </div>
              ) : null}

              <div className="mt-[4px] flex flex-wrap items-center gap-[8px]">
                {/* One way forward, the best one there is: from the folder, else streamed, else just ticked off. */}
                {playable ? (
                  <Button
                    type="button"
                    onClick={() => playEpisode(inFolder, playable.season, playable.episode)}
                    title={`Aus „${folderName}“: ${playable.file.name}${followers ? ` — danach ${followers} weitere` : ''}`}
                  >
                    <PlayGlyph />
                    {hereLabel(item)} abspielen
                  </Button>
                ) : hasUrl && next ? (
                  <Button type="button" disabled={streamingId === item.id} onClick={() => void streamHere(item)} title="Folge sofort ohne vorherigen Download im Player abspielen">
                    <PlayGlyph />
                    {streamingId === item.id ? 'Löst Stream auf…' : `${hereLabel(item)} abspielen`}
                  </Button>
                ) : null}
                {next ? (
                  <Button type="button" variant={playable || hasUrl ? 'quiet' : 'primary'} onClick={() => markSeen(item)}>
                    {hereLabel(item)} gesehen
                  </Button>
                ) : null}
                <Button type="button" variant="quiet" onClick={onEdit}>
                  Bearbeiten
                </Button>
                <MoreMenu align="left" size="md">
                  {hasUrl && next ? <MenuItem onClick={() => openHere(item)}>{hereLabel(item)} laden</MenuItem> : null}
                  {hasUrl ? <MenuItem onClick={() => setBatchModalOpen(true)}>Nächste Folgen laden …</MenuItem> : null}
                  {hasUrl && !next ? <MenuItem onClick={() => openHere(item)}>Nachsehen</MenuItem> : null}
                  {hasUrl && isAniworldUrl(item.url) ? (
                    <MenuItem onClick={() => void handleCheckUpdates()}>{checkingUpdates ? 'Prüft …' : 'Online nach Neuem suchen'}</MenuItem>
                  ) : null}
                  {hasUrl && isAniworldUrl(item.url) && item.langs ? (
                    <MenuItem onClick={() => void handleCheckLanguages()}>{checkingUpdates ? 'Prüft …' : 'Nach besserer Sprache suchen'}</MenuItem>
                  ) : null}
                  {hasUrl ? (
                    <MenuItem
                      onClick={async () => {
                        setCheckingUpdates(true)
                        setCheckNote(null)
                        const res = await resetMerkItemFromLink(item.id)
                        setCheckingUpdates(false)
                        setCheckNote(
                          res.fetched
                            ? 'Anpassungen wurden entfernt und Daten direkt vom Link neu geladen (Fortschritt bleibt erhalten).'
                            : 'Eigene Anpassungen wurden entfernt; der Link war gerade nicht erreichbar.',
                        )
                      }}
                    >
                      Anpassungen zurücksetzen
                    </MenuItem>
                  ) : null}
                  <MenuItem onClick={() => setRecommending(true)}>Empfehlen</MenuItem>
                  <MenuItem onClick={() => updateMerkItem(item.id, { archive: { state: archived ? 'out' : 'in', at: Date.now() } })}>{archived ? 'Aus dem Archiv holen' : 'Archivieren'}</MenuItem>
                  <LockItem locked={Boolean(item.locked)} onChange={(locked) => updateMerkItem(item.id, { locked: locked || undefined })} />
                </MoreMenu>
              </div>
              {item.airing ? (
                <p className="m-0 flex flex-wrap items-center gap-x-[8px] gap-y-[2px] text-small text-prose" data-airing-summary>
                  <span>
                    Kalender:{' '}
                    {[
                      typeof item.airing.weekday === 'number'
                        ? `${WEEKDAY_NAMES[item.airing.weekday]}${item.airing.time ? ` ${item.airing.time}` : ''}`
                        : null,
                      item.airing.from ? `ab ${item.airing.from.split('-').reverse().join('.')}` : null,
                      item.airing.until ? `bis ${item.airing.until.split('-').reverse().join('.')} (danach Pause)` : null,
                      item.airing.returnDate
                        ? `weiter am ${item.airing.returnDate.split('-').reverse().join('.')}${item.airing.returnNote ? ` (${item.airing.returnNote})` : ''}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </p>
              ) : null}
              {archived ? (
                <p className="m-0 flex flex-wrap items-center gap-x-[10px] text-small text-prose" data-archived>
                  Im Archiv — {REASON_TEXT[archived]}.
                  <button type="button" onClick={() => updateMerkItem(item.id, { archive: { state: 'out', at: Date.now() } })} className="press font-semibold text-ink underline underline-offset-[3px]">
                    Zurückholen
                  </button>
                </p>
              ) : null}
              {checkNote ? (
                <p role="status" className="text-small text-prose">
                  {checkNote}
                </p>
              ) : null}
              {streamError ? (
                <p role="alert" className="text-small text-danger">
                  {streamError}
                </p>
              ) : null}
              {inFolder.length > 0 ? (
                <p className="flex flex-wrap items-center gap-x-[8px] gap-y-[2px] text-small text-prose">
                  <FolderIcon />
                  <span>
                    Im Ordner „{folderName}“: <span className="value">{folderSummary(inFolder)}</span>
                    {next && !playable ? ` — ${hereLabel(item)} liegt nicht darin.` : ''}
                  </span>
                </p>
              ) : null}
            </div>
            {/* The series in figures, beside it on a wide screen: the tint is the room for them. */}
            <div className="hidden shrink-0 self-stretch border-l border-line pl-[28px] lg:flex lg:w-[240px] lg:flex-col lg:justify-end xl:w-[280px]">
              <Figures
                items={[
                  { value: progress.total ? `${progress.watched}/${progress.total}` : String(progress.watched), label: 'Folgen gesehen' },
                  ...(remaining.remainingCount ? [{ value: String(remaining.remainingCount), label: remaining.remainingCount === 1 ? 'Folge offen' : 'Folgen offen' }] : []),
                  ...(remaining.remainingCount ? [{ value: `${lengthLabel(remaining.minutes)}${remaining.known ? '' : ' +'}`, label: 'bis zum Ende' }] : []),
                  { value: String(seasonCount), label: seasonCount === 1 ? 'Staffel' : 'Staffeln' },
                ]}
              />
            </div>
          </div>
      </SeriesStage>

      <div className="grid grid-cols-1 gap-[32px] xl:grid-cols-[minmax(0,1fr)_400px] xl:gap-x-[40px]">
        <section aria-label="Staffeln" className="flex min-w-0 flex-col gap-[14px]">
          <div className="flex flex-wrap items-baseline justify-between gap-x-[20px] gap-y-[6px] border-b border-line pb-[10px]">
            <h3 className="flex items-baseline gap-[10px] text-subheading text-ink">
              {kind === 'list' ? 'Liste' : 'Staffeln'}
              <span className="value text-small text-muted">{seasonCount}</span>
            </h3>
            {kind === 'series' ? (
              <span className="flex flex-wrap gap-x-[18px] gap-y-[4px] text-small">
                <button type="button" onClick={() => addSeasonTo(item)} className={linkClass}>
                  <PlusIcon />
                  Staffel hinzufügen
                </button>
                {!hasFilms ? (
                  <button
                    type="button"
                    onClick={() => updateMerkItem(item.id, { seasons: [...seasons, { number: 0, episodes: null, watched: [] }] })}
                    className={linkClass}
                  >
                    <PlusIcon />
                    Filme hinzufügen
                  </button>
                ) : null}
              </span>
            ) : null}
          </div>
          <SeasonTiles item={item} onSeason={onSeason} large />
        </section>

        {/* Beside the seasons from xl on, under them below that. */}
        {kind !== 'list' ? (
          <div>
            <div className="xl:sticky xl:top-[24px]">
              <WatchPlanner item={item} onSeason={onSeason} />
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}

/**
 * The seasons of a series as posters — a part of a season is a poster of its
 * own — as many to a row as fit.
 */
function SeasonTiles({
  item,
  onSeason,
  large = false,
}: {
  item: SavedLinkItem
  onSeason: (number: number, part: number) => void
  large?: boolean
}) {
  const status = statusOf(item)
  const tiles = seasonsOf(item).flatMap((season) => partsOf(season).map((part) => ({ season, part })))
  return (
    <div
      className={`rise-list grid gap-[10px] sm:gap-[14px] ${
        large
          ? 'grid-cols-[repeat(auto-fill,minmax(100px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))]'
          : 'grid-cols-[repeat(auto-fill,minmax(100px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(124px,1fr))]'
      }`}
    >
      {tiles.map(({ season, part }) => (
        <SeasonTile
          key={`${season.number}-${part.index}`}
          season={season}
          part={part}
          cover={coverOf(item, season, part)}
          format={item.tileFormat}
          current={status !== 'done' && season.number === item.season && partOfEpisode(season, item.episode).index === part.index}
          onOpen={() => onSeason(season.number, part.index)}
        />
      ))}
    </div>
  )
}

/**
 * One season as a poster, showing the part of the cover someone chose
 * (`CoverImage`), with nothing laid over it — under it the name, then a bar
 * and the count. The current one wears a ring; where exactly it stands is
 * said once, above the shelf. Hover or focus brings up the numbers; a click
 * opens the season.
 */
function SeasonTile({
  season,
  part,
  cover,
  format,
  current,
  onOpen,
}: {
  season: MerkSeason
  part: SeasonPart
  cover: { src: string; frame?: CoverFrame } | null
  format?: TileFormat
  current: boolean
  onOpen: () => void
}) {
  const progress = partProgress(season, part)
  const name = partName(season, part)
  const unit = season.number === 0 ? 'Film' : 'Folge'
  const counted = progress.total ? `${progress.watched} von ${progress.total}` : `${progress.watched} gesehen`
  const split = (season.parts?.length ?? 0) > 1
  // An address that does not answer leaves the number, not a broken image.
  const [broken, setBroken] = useState<string | null>(null)
  const poster = useCoversShown() && cover && cover.src !== broken ? cover : null
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${name}: ${counted}${progress.complete ? ', alles gesehen' : `, weiter mit ${unit} ${progress.next}`}${current ? ', hier sind Sie' : ''}`}
      className="press group flex min-w-0 flex-col gap-[8px] rounded-card text-left"
    >
      <span
        className={`relative block w-full overflow-hidden rounded-card ${poster ? 'bg-stage' : 'bg-panel-mid'} ${
          current ? 'ring-2 ring-ink ring-offset-2 ring-offset-canvas' : ''
        }`}
        style={{ aspectRatio: ratioOf(format) }}
      >
        {poster ? (
          <CoverImage src={poster.src} frame={poster.frame} onError={() => setBroken(poster.src)} />
        ) : (
          <span
            aria-hidden
            className="absolute inset-0 flex flex-col items-center justify-center gap-[4px] text-ink/30 transition-opacity duration-[var(--dur-base)] group-hover:opacity-0 group-focus-visible:opacity-0"
          >
            {season.number === 0 ? <FilmIcon /> : <span className="text-[44px] leading-none">{season.number}</span>}
            {split ? <span className="text-small font-semibold text-ink/45">Teil {part.index + 1}</span> : null}
          </span>
        )}

        {/* The numbers, on hover and on keyboard focus: a shade rising from
            the bottom, so the picture stays in view above them. */}
        <span
          aria-hidden
          className={`absolute inset-x-0 bottom-0 flex translate-y-[6px] flex-col gap-[4px] px-[10px] pb-[10px] pt-[44px] opacity-0 transition-[opacity,translate] duration-[var(--dur-base)] ease-[var(--ease-settle)] group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100 ${
            poster ? 'bg-gradient-to-t from-stage/80 via-stage/45 to-transparent text-stage-ink' : 'text-ink'
          }`}
        >
          <span className="text-subheading leading-none">
            {progress.fraction !== null ? `${Math.round(progress.fraction * 100)} %` : progress.watched}
          </span>
          <span className="text-small font-semibold leading-snug text-balance">
            {progress.complete ? 'Alles gesehen' : `Weiter mit ${unit} ${progress.next}`}
          </span>
        </span>
      </span>

      <span className="flex min-w-0 flex-col gap-[5px] px-[1px]">
        <span className="truncate text-small font-semibold text-ink">{name}</span>
        <span className="flex items-center gap-[8px]">
          <span className="min-w-0 flex-1">
            <ProgressBar fraction={progress.fraction ?? (progress.watched > 0 ? null : 0)} label={`${name}: gesehen`} />
          </span>
          <span className="value flex shrink-0 items-center gap-[2px] text-small text-prose">
            {progress.complete ? <RowMark state="done" /> : null}
            {progress.total ? `${progress.watched}/${progress.total}` : `${progress.watched}/?`}
          </span>
        </span>
      </span>
    </button>
  )
}

/* -------------------------------------------------------------------------- */
/* A season, opened                                                            */
/* -------------------------------------------------------------------------- */


function SeasonDurationExceptions({
  item,
  seasonNumber,
  unit,
  update,
}: {
  item: SavedLinkItem
  seasonNumber: number
  unit: string
  update: (patch: Partial<SavedLinkItem>) => void
}) {
  const [episodeInput, setEpisodeInput] = useState('')
  const [minutesInput, setMinutesInput] = useState('')
  const standard = seasonNumber === 0 ? (item.filmDuration ?? 90) : (item.episodeDuration ?? 24)

  const durations = item.durations || {}
  const prefix = `${seasonNumber}:`
  const seasonExceptions = Object.entries(durations)
    .filter(([key]) => key.startsWith(prefix))
    .map(([key, min]) => ({
      key,
      episode: Number(key.slice(prefix.length)),
      minutes: min,
    }))
    .sort((a, b) => a.episode - b.episode)

  const addException = () => {
    const ep = parseInt(episodeInput, 10)
    const min = parseInt(minutesInput, 10)
    if (isNaN(ep) || ep <= 0 || isNaN(min) || min <= 0) return
    update({
      durations: {
        ...durations,
        [`${seasonNumber}:${ep}`]: min,
      },
    })
    setEpisodeInput('')
    setMinutesInput('')
  }

  const removeException = (key: string) => {
    const next = { ...durations }
    delete next[key]
    update({
      durations: Object.keys(next).length > 0 ? next : undefined,
    })
  }

  return (
    <div className="flex flex-col gap-[8px]">
      {seasonExceptions.length > 0 ? (
        <div className="flex flex-wrap gap-[6px]">
          {seasonExceptions.map((exc) => (
            <span
              key={exc.key}
              className="inline-flex items-center gap-[6px] rounded-nav bg-panel-soft px-[8px] py-[3px] text-small ring-1 ring-inset ring-rule text-ink"
            >
              <span>{unit} {exc.episode}:</span>
              <span className="value font-semibold">{exc.minutes} Min.</span>
              <button
                type="button"
                onClick={() => removeException(exc.key)}
                aria-label={`Ausnahme für ${unit} ${exc.episode} entfernen`}
                className="press flex h-[16px] w-[16px] items-center justify-center rounded-nav text-muted hover:bg-panel-mid hover:text-ink"
              >
                ×
              </button>
            </span>
          ))}
        </div>
      ) : (
        <p className="text-micro text-muted">
          Alle {seasonNumber === 0 ? 'Filme' : 'Folgen'} dieser Staffel nutzen die Standarddauer ({standard} Min.).
        </p>
      )}

      <div className="flex flex-wrap items-center gap-[8px] pt-[2px]">
        <div className="flex items-center gap-[4px]">
          <span className="text-small text-muted">{unit}:</span>
          <TextInput
            type="number"
            min={1}
            value={episodeInput}
            onChange={(e) => setEpisodeInput(e.target.value)}
            className="w-[60px] font-sans"
            placeholder="Nr."
          />
        </div>
        <div className="flex items-center gap-[4px]">
          <span className="text-small text-muted">Dauer:</span>
          <TextInput
            type="number"
            min={1}
            value={minutesInput}
            onChange={(e) => setMinutesInput(e.target.value)}
            className="w-[70px] font-sans"
            placeholder="Min."
          />
          <span className="text-small text-muted">Min.</span>
        </div>
        <Button type="button" size="sm" variant="quiet" onClick={addException}>
          + Ausnahme
        </Button>
      </div>
    </div>
  )
}

function SeasonDialog({
  item,
  number,
  part: partIndex,
  onPart,
  onClose,
}: {
  item: SavedLinkItem
  number: number
  /** Which part of the season is open; 0 when it is one piece. */
  part: number
  onPart: (part: number) => void
  onClose: () => void
}) {
  const openHere = useOpenHere()
  const { streamHere, streamingId } = useStreamHere()
  const inFolder = useEpisodesInFolder(item.id)
  const season = seasonsOf(item).find((entry) => entry.number === number)
  if (!season) return null
  const parts = partsOf(season)
  const split = parts.length > 1
  const part = parts[Math.min(partIndex, parts.length - 1)]
  const last = part.index === parts.length - 1
  const progress = partProgress(season, part)
  const name = partName(season, part)
  const unit = number === 0 ? 'Film' : 'Folge'
  const units = number === 0 ? 'Filme' : 'Folgen'
  const isHere = item.season === number && partOfEpisode(season, item.episode).index === part.index
  const seenHere = season.watched.filter((n) => n >= part.from && (part.to === null || n <= part.to))
  // Seen in this part, counted from its first episode.
  const reachedHere = seenHere.length ? Math.max(...seenHere) - part.from + 1 : 0
  const shownCount =
    part.episodes ?? Math.max(12, reachedHere + 4, isHere && item.episode ? item.episode - part.from + 1 + 4 : 0)

  // Ticking episodes moves „Hier sind Sie" to the first one not seen — from
  // this season on, and to „Fertig" once nothing is left.
  const setSeasons = (seasons: MerkSeason[]) => updateMerkItem(item.id, settle(item, seasons, number))
  const changeSeason = (change: (entry: MerkSeason) => MerkSeason) => {
    const seasons = withSeason(item, number, change)
    const updated = seasons.find((entry) => entry.number === number)
    const shorter = item.season === number && item.episode !== null && updated?.episodes != null && item.episode > updated.episodes
    const longer = statusOf(item) === 'done' && caughtUp(seasonsOf(item)) && !caughtUp(seasons)
    // A count that cuts off where the entry stands, or that adds episodes to
    // a series seen to the end, moves the position; a name or a cover does not.
    updateMerkItem(item.id, shorter || longer ? settle(item, seasons, item.season) : { seasons })
  }
  const patchSeason = (change: Partial<MerkSeason>) => changeSeason((entry) => ({ ...entry, ...change }))
  const patchPart = (change: Partial<MerkPart>) =>
    changeSeason((entry) => withParts(entry, storedParts(entry).map((stored, i) => (i === part.index ? { ...stored, ...change } : stored))))

  const addPart = () => {
    changeSeason((entry) => {
      const stored = storedParts(entry)
      const end = stored.length - 1
      // The part that was open gets a length before another follows it.
      if (stored[end].episodes === null) stored[end] = { ...stored[end], episodes: Math.max(12, reachedHere) }
      return withParts(entry, [...stored, { episodes: null }])
    })
    onPart(parts.length)
  }
  const removePart = () => {
    changeSeason((entry) => {
      const stored = storedParts(entry)
      // Its episodes go to the part before it (to the next one for the first).
      // An open part with nothing seen in it is simply taken away — the part
      // before keeps its length instead of becoming open as well.
      const into = part.index > 0 ? part.index - 1 : 1
      const a = stored[into].episodes
      const b = stored[part.index].episodes
      const episodes = b === null && seenHere.length === 0 ? a : a === null || b === null ? null : a + b
      stored[into] = { ...stored[into], episodes }
      return withParts(entry, stored.filter((_, i) => i !== part.index))
    })
    onPart(Math.max(0, part.index - 1))
  }

  return (
    <Dialog open onClose={onClose} title={`${item.title} · ${name}`} size="lg">
      <div className="flex flex-col gap-[20px]">
        {split ? (
          <ChoiceRow
            value={String(part.index)}
            options={parts.map((entry) => ({ value: String(entry.index), label: entry.title || `Teil ${entry.index + 1}` }))}
            onChange={(value) => onPart(Number(value))}
          />
        ) : null}

        {/* Where it stands and the next step — what the window is opened for. */}
        <div className="flex flex-wrap items-end justify-between gap-x-[20px] gap-y-[12px]">
          <div className="flex min-w-0 flex-1 basis-[260px] flex-col gap-[8px]">
            <p className="text-subheading text-ink">
              {progress.total ? `${progress.watched} von ${progress.total} ${units}` : `${progress.watched} ${progress.watched === 1 ? unit : units}`}{' '}
              <span className="text-body text-muted">gesehen</span>
            </p>
            <ProgressBar fraction={progress.fraction} label={`${name}: gesehen`} />
            <p className="text-small text-prose">
              {progress.complete ? 'Alles gesehen.' : `Weiter mit ${unit} ${progress.next}.`}
              {split && part.to !== null ? ` ${units} ${part.from}–${part.to} der Staffel.` : null}
            </p>
            {progress.total && !progress.complete && progress.total > progress.watched ? (() => {
              const rem = progress.total - progress.watched
              let seasonRemainingMin = 0
              if (season.episodes !== null) {
                for (let ep = 1; ep <= season.episodes; ep++) {
                  if (!season.watched.includes(ep)) {
                    seasonRemainingMin += durationOfEpisode(item, season.number, ep)
                  }
                }
              }
              const plan = calculateBingePlan(rem, durationOfEpisode(item, season.number, 1), seasonRemainingMin)
              return (
                <p className="text-micro text-muted">
                  Noch {rem} {rem === 1 ? unit : units} ({plan.watchTime.short}) · fertig bei 1/Tag: {plan.finishAt1PerDay}
                </p>
              )
            })() : null}
          </div>
          {isHere && item.episode !== null && !progress.complete ? (
            <span className="flex flex-wrap gap-[8px]">
              {hereInFolder(item, inFolder) ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    if (item.season !== null && item.episode !== null) playEpisode(inFolder, item.season, item.episode)
                    onClose()
                  }}
                >
                  <PlayGlyph />
                  {hereLabel(item)} abspielen
                </Button>
              ) : null}
              {item.url.trim() ? (
                <Button
                  type="button"
                  size="sm"
                  variant={hereInFolder(item, inFolder) ? 'quiet' : 'primary'}
                  disabled={streamingId === item.id}
                  onClick={async () => {
                    await streamHere(item)
                    onClose()
                  }}
                >
                  <PlayGlyph />
                  {streamingId === item.id ? 'Löst Stream auf…' : `${hereLabel(item)} sofort abspielen`}
                </Button>
              ) : null}
              {item.url.trim() ? (
                <Button
                  type="button"
                  size="sm"
                  variant="quiet"
                  onClick={() => {
                    openHere(item)
                    onClose()
                  }}
                >
                  {hereLabel(item)} laden
                </Button>
              ) : null}
              <Button type="button" size="sm" variant={item.url.trim() ? 'quiet' : 'primary'} onClick={() => markSeen(item)}>
                {hereLabel(item)} gesehen
              </Button>
            </span>
          ) : !progress.complete ? (
            <Button
              type="button"
              size="sm"
              variant="quiet"
              onClick={() =>
                updateMerkItem(item.id, {
                  season: number,
                  episode: progress.next,
                  status: statusOf(item) === 'done' ? 'watching' : statusOf(item),
                })
              }
            >
              Hier weiterschauen
            </Button>
          ) : null}
        </div>

        <div className="flex flex-col gap-[10px]">
          <div className="flex flex-wrap items-baseline justify-between gap-x-[16px] gap-y-[4px] text-small">
            <span className="text-prose">Antippen zum Abhaken, mit Umschalt alles bis dort</span>
            <span className="flex gap-[16px]">
              <button
                type="button"
                disabled={part.to === null}
                onClick={() => part.to !== null && setSeasons(markRange(item, number, part.from, part.to, true))}
                className={`${linkClass} disabled:no-underline disabled:opacity-40`}
              >
                Alle gesehen
              </button>
              <button
                type="button"
                disabled={progress.watched === 0}
                onClick={() => setSeasons(markRange(item, number, part.from, part.to ?? Infinity, false))}
                className="press rounded-nav text-prose hover:text-ink disabled:opacity-40"
              >
                Zurücksetzen
              </button>
            </span>
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(44px,1fr))] gap-[6px]">
            {Array.from({ length: shownCount }, (_, i) => part.from + i).map((episode) => {
              const seen = season.watched.includes(episode)
              const here = isHere && item.episode === episode
              const local = inFolder.some((entry) => entry.season === number && entry.episode === episode)
              const epDuration = durationOfEpisode(item, number, episode)
              const hasCustomDuration = Boolean(item.durations && typeof item.durations[`${number}:${episode}`] === 'number')
              return (
                <button
                  key={episode}
                  type="button"
                  aria-pressed={seen}
                  aria-label={`${unit} ${episode}${seen ? ', gesehen' : ''}${here ? ', hier sind Sie' : ''}${local ? ', im Ordner' : ''} (${epDuration} Min.)`}
                  title={`${unit} ${episode} · ${epDuration} Min.${hasCustomDuration ? ' (eigene Dauer)' : ''} · Klicken: gesehen / nicht gesehen · Umschalt-Klick: alles bis hier`}
                  onClick={(event) => {
                    setSeasons(event.shiftKey ? watchedUpTo(item, number, episode) : toggleWatched(item, number, episode))
                  }}
                  className={`press value relative flex h-[40px] items-center justify-center rounded-nav text-small transition-colors ${
                    seen ? 'bg-ink text-on-ink' : 'bg-panel-soft text-prose ring-1 ring-inset ring-line hover:bg-panel-mid'
                  } ${here ? 'ring-2 ring-inset ring-ink' : ''}`}
                >
                  {episode}
                  {hasCustomDuration ? (
                    <span
                      className={`absolute top-[3px] right-[4px] h-[5px] w-[5px] rounded-full ${seen ? 'bg-raised' : 'bg-ink'}`}
                      title={`${epDuration} Min.`}
                    />
                  ) : null}
                  {/* In the folder: a short bar at the foot, like a file on a shelf. */}
                  {local ? <span aria-hidden className={`absolute inset-x-[12px] bottom-[4px] h-[3px] rounded-pill ${seen ? 'bg-on-ink/70' : 'bg-ink'}`} /> : null}
                </button>
              )
            })}
          </div>
          {(() => {
            const here = inFolder.filter((entry) => entry.season === number && entry.episode >= part.from && (part.to === null || entry.episode <= part.to))
            if (here.length === 0) return null
            return (
              <div className="flex flex-wrap items-center gap-[6px] border-t border-line pt-[10px] text-small">
                <span className="mr-[4px] flex items-center gap-[6px] text-prose">
                  <FolderIcon />
                  Aus dem Ordner abspielen
                </span>
                {here.map((entry) => (
                  <button
                    key={entry.episode}
                    type="button"
                    onClick={() => {
                      playEpisode(inFolder, entry.season, entry.episode)
                      onClose()
                    }}
                    title={`${entry.file.name}${entry.seen ? ' (gesehen)' : ''} — danach die ungesehenen, die folgen`}
                    className={`press value inline-flex items-center gap-[4px] rounded-pill px-[9px] py-[3px] text-small ring-1 ring-inset ${
                      entry.seen ? 'text-prose ring-line hover:bg-panel-soft' : 'bg-panel-soft text-ink ring-rule hover:bg-panel-mid'
                    }`}
                  >
                    <PlayGlyph className="size-[9px]" />
                    {entry.episode}
                  </button>
                ))}
              </div>
            )
          })()}
        </div>

        {/* Everything that changes the season rather than what is seen, folded
            away — open from the start while its length is still unknown. */}
        <Reveal
          label={`${split ? 'Teil' : number === 0 ? 'Filme' : 'Staffel'} bearbeiten: Anzahl, Name, Cover${number === 0 ? '' : ', Teile'}`}
          defaultOpen={part.episodes === null}
        >
          <div className="flex flex-col gap-[18px] pt-[10px]">
            <div className="grid gap-[16px] sm:grid-cols-2">
              <Group label={split ? `${units} in diesem Teil` : `Wie viele ${units}`}>
                <div className="flex flex-wrap items-center gap-[12px]">
                  {part.episodes !== null ? (
                    <Stepper
                      label={`Anzahl ${units}`}
                      value={part.episodes}
                      max={2000}
                      onChange={(episodes) => (split ? patchPart({ episodes }) : patchSeason({ episodes }))}
                    />
                  ) : null}
                  {/* Only the last part can still be open; the ones before it
                      have to end somewhere for the next to begin. */}
                  {last ? (
                    <div className="w-max">
                      <Toggle
                        label="Noch unbekannt"
                        checked={part.episodes === null}
                        onChange={(unknown) => {
                          const episodes = unknown ? null : Math.max(reachedHere, 12)
                          if (split) patchPart({ episodes })
                          else patchSeason({ episodes })
                        }}
                      />
                    </div>
                  ) : null}
                </div>
              </Group>
              {split ? (
                <Group label="Name dieses Teils">
                  <TextInput
                    value={part.title ?? ''}
                    placeholder={`${seasonName(season)} · Teil ${part.index + 1}`}
                    onChange={(event) => patchPart({ title: event.target.value || undefined })}
                    className="font-sans"
                  />
                </Group>
              ) : (
                <Group label="Name">
                  <TextInput
                    value={season.title ?? ''}
                    placeholder={number === 0 ? 'Filme' : `Staffel ${number}`}
                    onChange={(event) => patchSeason({ title: event.target.value || undefined })}
                    className="font-sans"
                  />
                </Group>
              )}
            </div>
            {split ? (
              <CoverField
                label="Cover dieses Teils — sonst das der Staffel oder Serie"
                value={part.cover}
                frame={part.coverFrame}
                format={item.tileFormat}
                onChange={(cover, coverFrame) => patchPart({ cover, coverFrame })}
              />
            ) : (
              <CoverField
                label="Cover — sonst das der Serie"
                value={season.cover}
                frame={season.coverFrame}
                format={item.tileFormat}
                onChange={(cover, coverFrame) => patchSeason({ cover, coverFrame })}
              />
            )}
            <div className="flex flex-wrap items-baseline gap-x-[20px] gap-y-[8px] text-small">
              {split ? (
                <>
                  <button type="button" onClick={addPart} className={linkClass}>
                    <PlusIcon />
                    Teil hinzufügen
                  </button>
                  <button type="button" onClick={removePart} className={linkClass}>
                    Diesen Teil auflösen
                  </button>
                </>
              ) : number > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    changeSeason(splitSeason)
                    onPart(0)
                  }}
                  className={linkClass}
                >
                  In Teile teilen
                </button>
              ) : null}
              {seasonsOf(item).length > 1 ? (
                <button
                  type="button"
                  onClick={() => {
                    const rest = withSeason(item, number, () => null)
                    const fallback = rest[0]
                    updateMerkItem(item.id, {
                      seasons: rest,
                      ...(item.season === number && fallback ? { season: fallback.number, episode: seasonProgress(fallback).next } : {}),
                    })
                    onClose()
                  }}
                  className={linkClass}
                >
                  {seasonName(season)} entfernen
                </button>
              ) : null}
            </div>

            {/* Episode Duration & Exceptions for this season */}
            <div className="flex flex-col gap-[10px] border-t border-line pt-[14px]">
              <div className="flex items-baseline justify-between">
                <span className="text-small font-medium text-ink">
                  Episodendauer ({number === 0 ? 'Filme' : `Staffel ${number}`})
                </span>
                <span className="text-micro text-muted">
                  Standard: {number === 0 ? (item.filmDuration ?? 90) : (item.episodeDuration ?? 24)} Min.
                </span>
              </div>
              <SeasonDurationExceptions
                item={item}
                seasonNumber={number}
                unit={unit}
                update={(patch) => updateMerkItem(item.id, patch)}
              />
            </div>
          </div>
        </Reveal>
      </div>
    </Dialog>
  )
}

/**
 * Detailed statistics for the Merkliste: watch time, status distribution,
 * ratings, and completion metrics.
 */

/**
 * Was soll ich schauen? (Shuffle / Random Pick)
 */
function ShuffleDialog({
  items,
  open,
  onClose,
  onOpenSeries,
}: {
  items: SavedLinkItem[]
  open: boolean
  onClose: () => void
  onOpenSeries: (id: string) => void
}) {
  const [currentId, setCurrentId] = useState<string | null>(null)
  const openHere = useOpenHere()
  const coversShown = useCoversShown()

  useEffect(() => {
    if (open) {
      const initial = pickRandomCandidate(items)
      setCurrentId(initial?.id ?? null)
    }
  }, [open, items])

  const item = items.find((i) => i.id === currentId) ?? items[0] ?? null

  const reroll = () => {
    const next = pickRandomCandidate(items, currentId ?? undefined)
    setCurrentId(next?.id ?? null)
  }

  if (!open || !item) return null

  const progress = itemProgress(item)
  const stand = standLabel(item)
  const cover = seriesCover(item)
  const poster = coversShown && cover && cover.src ? cover : null
  const hasUrl = Boolean(item.url?.trim())
  const canAdvance = !caughtUp(seasonsOf(item)) && item.episode !== null

  return (
    <Dialog open onClose={onClose} title="Was soll ich schauen?" size="md">
      <div className="flex flex-col gap-[20px]">
        <div className="flex flex-col gap-[16px] sm:flex-row sm:items-center">
          <div
            className={`relative w-[110px] shrink-0 overflow-hidden rounded-card sm:w-[130px] ${poster ? 'bg-stage' : 'bg-panel-mid'}`}
            style={{ aspectRatio: ratioOf(item.tileFormat) }}
          >
            {poster ? <CoverImage src={poster.src} frame={poster.frame} /> : <NamePoster title={item.title} />}
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-[8px]">
            <div className="flex flex-wrap items-baseline gap-x-[10px] gap-y-[4px]">
              <h3 className="display-sm min-w-0 break-words">{item.title}</h3>
              {item.rating ? (
                <span className="flex items-center gap-[3px] text-small font-semibold text-ink">
                  <StarIcon filled className="size-[13px] text-ink" />
                  <span>{item.rating}</span>
                  <span className="sr-only"> von 5 Sternen</span>
                </span>
              ) : null}
            </div>
            <p className="text-body text-prose">
              {stand}
              <span className="text-muted">
                {' · '}
                {progress.total ? `${progress.watched} von ${progress.total} gesehen` : `${progress.watched} gesehen`}
              </span>
            </p>
            <ProgressBar fraction={progress.fraction} label={`${item.title}: gesehen`} />
            {item.notes ? <p className="text-small text-muted line-clamp-2">{item.notes}</p> : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-[10px] border-t border-line pt-[14px]">
          <Button type="button" size="sm" variant="quiet" onClick={reroll}>
            <DiceIcon />
            <span>Anderen Vorschlag würfeln</span>
          </Button>
          <div className="flex flex-wrap items-center gap-[8px]">
            {hasUrl && canAdvance ? (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  openHere(item)
                  onClose()
                }}
              >
                {hereLabel(item)} laden
              </Button>
            ) : null}
            {canAdvance ? (
              <Button
                type="button"
                size="sm"
                variant={hasUrl ? 'quiet' : 'primary'}
                onClick={() => markSeen(item)}
              >
                {hereLabel(item)} gesehen
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="quiet"
              onClick={() => {
                onClose()
                onOpenSeries(item.id)
              }}
            >
              Serie öffnen
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  )
}

function WatchHistoryDialog({ items, onClose }: { items: SavedLinkItem[]; onClose: () => void }) {
  const history = useMemo(() => allHistory(items), [items])
  const [undoneId, setUndoneId] = useState<string | null>(null)

  const handleUndo = (itemId: string, entryId: string) => {
    undoWatchHistory(itemId, entryId)
    setUndoneId(entryId)
    setTimeout(() => setUndoneId(null), 2500)
  }

  const formatTimestamp = (timestamp: number) => {
    const d = new Date(timestamp)
    const now = new Date()
    const isToday = d.toDateString() === now.toDateString()
    const time = d.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' })
    if (isToday) return `Heute, ${time}`
    return `${d.toLocaleDateString('de-CH', { day: 'numeric', month: 'short' })}, ${time}`
  }

  return (
    <Dialog open onClose={onClose} title="Zuletzt geschaut (Verlauf)" size="md">
      <div className="flex flex-col gap-[14px] max-h-[65vh] overflow-y-auto pr-[4px]">
        {history.length === 0 ? (
          <p className="py-[32px] text-center text-small text-muted">
            Noch keine Folgen im Verlauf erfasst. Sobald Sie Folgen als gesehen markieren, erscheinen sie hier.
          </p>
        ) : (
          <div className="divide-y divide-line/40">
            {history.slice(0, 50).map(({ item, entry }) => (
              <div key={entry.id} className="flex items-center justify-between gap-[12px] py-[10px]">
                <div className="min-w-0 flex-1">
                  <p className="text-small font-semibold text-ink truncate">{item.title}</p>
                  <p className="text-micro text-muted">
                    {entry.season === 0 ? `Film ${entry.episode}` : `Staffel ${entry.season}, Folge ${entry.episode}`} ·{' '}
                    {formatTimestamp(entry.at)}
                  </p>
                </div>
                {undoneId === entry.id ? (
                  <span className="text-micro text-accent-strong font-medium">Zurückgesetzt</span>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="quiet"
                    onClick={() => handleUndo(item.id, entry.id)}
                    title="Als ungesehen markieren"
                  >
                    Rückgängig
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="mt-[16px] flex justify-end">
        <Button type="button" size="sm" onClick={onClose}>
          Schliessen
        </Button>
      </div>
    </Dialog>
  )
}

function BatchDownloadModal({
  item,
  season,
  onClose,
  onTransfer,
}: {
  item: SavedLinkItem
  season: MerkSeason
  onClose: () => void
  onTransfer: (batch: BatchLookupItem[]) => void
}) {
  const prog = seasonProgress(season)
  const currentEp = prog.next
  const total = season.episodes

  const openEpisodes: number[] = []
  if (total !== null) {
    for (let e = currentEp; e <= total; e++) {
      if (!season.watched.includes(e)) openEpisodes.push(e)
    }
  } else {
    for (let i = 0; i < 5; i++) {
      openEpisodes.push(currentEp + i)
    }
  }

  const prepareBatch = (count: number) => {
    const eps = openEpisodes.slice(0, count)
    const batch: BatchLookupItem[] = eps.map((ep) => ({
      url: buildUrlWithEpisode(item.url, season.number, ep),
      title: `${item.title} - S${season.number}E${ep}`,
      season: season.number,
      episode: ep,
      seriesId: item.id,
      seriesTitle: item.title,
      language: item.language,
      mode: item.mode,
      audioFormat: item.audioFormat,
      videoPref: item.videoPref,
      audioPref: item.audioPref,
      autoTranscribe: item.autoTranscribe,
    }))
    onTransfer(batch)
  }

  return (
    <Dialog open onClose={onClose} title="Nächste Folgen in den Downloader übertragen" size="md">
      <div className="flex flex-col gap-[12px]">
        <p className="text-small text-prose">
          Wählen Sie, wie viele Folgen von <strong>{item.title}</strong> (ab Folge {currentEp}) in die
          Download-Warteschlange übertragen werden sollen:
        </p>
        <div className="flex flex-col gap-[8px] pt-[8px]">
          <Button
            type="button"
            size="sm"
            variant="quiet"
            onClick={() => prepareBatch(1)}
            className="w-full justify-between"
          >
            <span>Nächste Folge ({season.number === 0 ? `Film ${currentEp}` : `Staffel ${season.number}, Folge ${currentEp}`})</span>
            <span className="text-micro text-muted">1 Folge</span>
          </Button>
          {openEpisodes.length >= 2 ? (
            <Button
              type="button"
              size="sm"
              variant="quiet"
              onClick={() => prepareBatch(3)}
              className="w-full justify-between"
            >
              <span>Nächste 3 Folgen ({currentEp}–{openEpisodes[Math.min(2, openEpisodes.length - 1)]})</span>
              <span className="text-micro text-muted">3 Folgen</span>
            </Button>
          ) : null}
          {openEpisodes.length >= 4 ? (
            <Button
              type="button"
              size="sm"
              variant="quiet"
              onClick={() => prepareBatch(5)}
              className="w-full justify-between"
            >
              <span>Nächste 5 Folgen ({currentEp}–{openEpisodes[Math.min(4, openEpisodes.length - 1)]})</span>
              <span className="text-micro text-muted">5 Folgen</span>
            </Button>
          ) : null}
          {openEpisodes.length > 1 ? (
            <Button
              type="button"
              size="sm"
              variant="primary"
              onClick={() => prepareBatch(openEpisodes.length)}
              className="w-full justify-between"
            >
              <span>Alle offenen Folgen ({openEpisodes.length} {openEpisodes.length === 1 ? 'Folge' : 'Folgen'})</span>
              <span className="text-micro text-on-ink/80">{openEpisodes.length} Folgen</span>
            </Button>
          ) : null}
        </div>
      </div>
      <div className="mt-[16px] flex justify-end">
        <Button type="button" size="sm" variant="quiet" onClick={onClose}>
          Abbrechen
        </Button>
      </div>
    </Dialog>
  )
}

function StatsDialog({ items, onClose }: { items: SavedLinkItem[]; onClose: () => void }) {
  const stats = useMemo(() => calculateMerklisteStats(items), [items])
  const [copied, setCopied] = useState(false)
  // Each state with its share and its green — ink for watching, lighter for
  // later and finished, the palest for given up.
  const shares = STATUS_OPTIONS.map((option) => {
    const count = items.filter((item) => statusOf(item) === option.value).length
    const look = {
      watching: { tone: 'bg-ink', hex: '#0b4a22' },
      ongoing: { tone: 'bg-ink/85', hex: '#146233' },
      hiatus: { tone: 'bg-prose', hex: '#385143' },
      upcoming: { tone: 'bg-muted', hex: '#5f7668' },
      later: { tone: 'bg-faint', hex: '#799081' },
      paused: { tone: 'bg-muted', hex: '#4e6355' },
      done: { tone: 'bg-rule', hex: '#a7bca9' },
      dropped: { tone: 'bg-panel-strong', hex: '#c8e1cf' },
    }[option.value]
    return { ...option, ...look, count, percent: stats.totalSeries ? Math.round((count / stats.totalSeries) * 100) : 0 }
  })

  const exportImage = () => {
    const canvas = document.createElement('canvas')
    canvas.width = 900
    canvas.height = 500
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    // Background paper
    ctx.fillStyle = '#f8faf8'
    ctx.fillRect(0, 0, canvas.width, canvas.height)

    // Border
    ctx.strokeStyle = '#a7bca9'
    ctx.lineWidth = 2
    ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40)

    // Inner rule
    ctx.strokeStyle = '#cbd7cf'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(40, 110)
    ctx.lineTo(canvas.width - 40, 110)
    ctx.stroke()

    // Title
    ctx.fillStyle = '#0b4a22'
    ctx.font = 'bold 30px system-ui, -apple-system, sans-serif'
    ctx.fillText('Sondra · Merkliste Statistik', 40, 70)

    // Subtitle / Date
    ctx.fillStyle = '#4e6355'
    ctx.font = '15px system-ui, -apple-system, sans-serif'
    const today = new Date().toLocaleDateString('de-CH', { day: 'numeric', month: 'long', year: 'numeric' })
    ctx.fillText(`Stand vom ${today}`, 40, 96)

    // 4 Stats Cards
    const cards = [
      { label: 'Gesehene Folgen', val: `${stats.seenTotal}`, sub: stats.seenTotal === 1 ? 'Folge' : 'Folgen' },
      { label: 'Geschätzte Sehzeit', val: `${stats.watchTime.short}`, sub: stats.watchTime.long },
      { label: 'Katalog', val: `${stats.totalSeries}`, sub: `${stats.watchingCount} am Schauen` },
      { label: 'Bewertungsschnitt', val: stats.avgRating ? `★ ${stats.avgRating}` : '—', sub: `${stats.ratedCount} bewertet` },
    ]

    cards.forEach((c, idx) => {
      const x = 40 + idx * 205
      const y = 135
      ctx.fillStyle = '#e0f0e5'
      ctx.fillRect(x, y, 195, 110)
      ctx.strokeStyle = '#a7bca9'
      ctx.strokeRect(x, y, 195, 110)

      ctx.fillStyle = '#4e6355'
      ctx.font = '13px system-ui, sans-serif'
      ctx.fillText(c.label, x + 14, y + 28)

      ctx.fillStyle = '#0b4a22'
      ctx.font = 'bold 26px system-ui, sans-serif'
      ctx.fillText(c.val, x + 14, y + 68)

      ctx.fillStyle = '#111a14'
      ctx.font = '12px system-ui, sans-serif'
      ctx.fillText(c.sub.slice(0, 24), x + 14, y + 94)
    })

    // Status breakdown
    ctx.fillStyle = '#111a14'
    ctx.font = 'bold 15px system-ui, sans-serif'
    ctx.fillText('Status-Aufteilung', 40, 285)

    // Progress bar
    const barX = 40
    const barY = 300
    const barW = canvas.width - 80
    const barH = 14
    ctx.fillStyle = '#cbd7cf'
    ctx.fillRect(barX, barY, barW, barH)

    if (stats.totalSeries > 0) {
      // The palette's greens, as in the window.
      let x = barX
      for (const share of shares) {
        const w = (share.count / stats.totalSeries) * barW
        ctx.fillStyle = share.hex
        ctx.fillRect(x, barY, w, barH)
        x += w
      }
    }

    // Legend: the colour in the dot, the words in prose — light green text
    // on the paper would not be readable.
    ctx.font = '14px system-ui, sans-serif'
    const legend = (x: number, color: string, text: string) => {
      ctx.fillStyle = color
      ctx.fillText('●', x, 345)
      ctx.fillStyle = '#111a14'
      ctx.fillText(text, x + 18, 345)
    }
    let legendX = 40
    for (const share of shares.filter((entry) => entry.count > 0)) {
      const text = `${share.label}: ${share.count} (${share.percent}%)`
      legend(legendX, share.hex, text)
      legendX += 18 + ctx.measureText(text).width + 28
    }

    // Footer brand
    ctx.fillStyle = '#799081'
    ctx.font = '13px monospace'
    ctx.fillText('Erstellt mit Sondra · https://sondra.lizge.ch', 40, 430)

    canvas.toBlob((blob) => {
      if (blob) saveBytes(blob, `Sondra-Merkliste-Statistik-${new Date().toISOString().slice(0, 10)}.png`, 'image/png')
    }, 'image/png')
  }

  const copySummary = () => {
    const text = [
      `**Meine Sondra Merkliste**:`,
      `• ${shares
        .filter((share) => share.count > 0)
        .map((share) => `${share.count} ${share.label.toLowerCase()}`)
        .join(' · ')} (${stats.totalSeries} Serien)`,
      `• ${stats.seenTotal} Folgen gesehen (ca. ${stats.watchTime.short} / ${stats.watchTime.long} Sehzeit)`,
      stats.avgRating ? `• ⭐️ Durchschnittsbewertung: ★ ${stats.avgRating}` : null,
      stats.completedSeasons > 0 ? `• ${stats.completedSeasons} Staffeln komplett gesehen` : null,
      ``,
      `Erstellt mit Sondra (https://sondra.lizge.ch)`,
    ].filter(Boolean).join('\n')

    navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    })
  }

  return (
    <Dialog open onClose={onClose} title="Statistiken zur Merkliste" size="lg">
      <div className="flex flex-col gap-[24px]">
        {/* 4 Hero Metric Cards - Wide, Clean & Modern */}
        <div className="grid grid-cols-2 gap-[12px] sm:grid-cols-4">
          <div className="flex flex-col justify-between rounded-card bg-panel-soft/80 p-[16px] ring-1 ring-inset ring-rule/40 transition-colors hover:bg-panel-soft">
            <div className="flex items-center justify-between text-small text-muted">
              <span>Gesehen</span>
              <span className="text-micro font-medium rounded-pill bg-raised px-[6px] py-[1px] text-ink ring-1 ring-inset ring-rule/40">
                {stats.overallProgressPercent !== null ? `${stats.overallProgressPercent}%` : 'Gesamt'}
              </span>
            </div>
            <div className="mt-[8px] flex items-baseline gap-[4px]">
              <span className="value pop text-headline font-bold text-ink">{stats.seenTotal}</span>
              <span className="text-small text-muted">{stats.seenTotal === 1 ? 'Folge' : 'Folgen'}</span>
            </div>
            <span className="mt-[4px] text-micro text-prose">
              {stats.knownTotalEpisodes > 0 ? `von ${stats.knownTotalEpisodes} erfassten Folgen` : 'über alle Serien'}
            </span>
          </div>

          <div className="flex flex-col justify-between rounded-card bg-panel-soft/80 p-[16px] ring-1 ring-inset ring-rule/40 transition-colors hover:bg-panel-soft">
            <div className="flex items-center justify-between text-small text-muted">
              <span>Sehzeit</span>
              <span className="text-micro font-medium rounded-pill bg-raised px-[6px] py-[1px] text-ink ring-1 ring-inset ring-rule/40">
                Laufzeit
              </span>
            </div>
            <div className="mt-[8px]">
              <span className="value pop text-headline font-bold text-ink">{stats.watchTime.short}</span>
            </div>
            <span className="mt-[4px] text-micro text-prose truncate" title={stats.watchTime.long}>
              {stats.watchTime.long}
            </span>
          </div>

          <div className="flex flex-col justify-between rounded-card bg-panel-soft/80 p-[16px] ring-1 ring-inset ring-rule/40 transition-colors hover:bg-panel-soft">
            <div className="flex items-center justify-between text-small text-muted">
              <span>Serien</span>
              <span className="text-micro font-medium rounded-pill bg-raised px-[6px] py-[1px] text-ink ring-1 ring-inset ring-rule/40">
                Katalog
              </span>
            </div>
            <div className="mt-[8px] flex items-baseline gap-[4px]">
              <span className="value pop text-headline font-bold text-ink">{stats.totalSeries}</span>
              <span className="text-small text-muted">{stats.totalSeries === 1 ? 'Serie' : 'Serien'}</span>
            </div>
            <span className="mt-[4px] text-micro text-prose">
              {stats.watchingCount} aktiv am Schauen
            </span>
          </div>

          <div className="flex flex-col justify-between rounded-card bg-panel-soft/80 p-[16px] ring-1 ring-inset ring-rule/40 transition-colors hover:bg-panel-soft">
            <div className="flex items-center justify-between text-small text-muted">
              <span>Bewertung</span>
              <span className="text-micro font-medium rounded-pill bg-raised px-[6px] py-[1px] text-ink ring-1 ring-inset ring-rule/40">
                Schnitt
              </span>
            </div>
            <div className="mt-[8px]">
              <span className="value pop text-headline font-bold text-ink">
                {stats.avgRating ? `★ ${stats.avgRating}` : '—'}
              </span>
            </div>
            <span className="mt-[4px] text-micro text-prose">
              {stats.ratedCount > 0 ? `${stats.ratedCount} bewertet` : 'Noch keine Bewertungen'}
            </span>
          </div>
        </div>

        <MerklisteRecap items={items} />

        {/* 2-Column Visual Dashboard: Left Visual Breakdown & Progress, Right Ratings & Activity */}
        <div className="grid grid-cols-1 gap-[20px] md:grid-cols-2">
          {/* Left Column: Visual Status Breakdown & Milestones */}
          <div className="flex flex-col gap-[18px] rounded-card bg-raised p-[18px] ring-1 ring-inset ring-rule/30">
            {/* Status Breakdown Section */}
            <div className="flex flex-col gap-[10px]">
              <div className="flex items-baseline justify-between text-small">
                <span className="font-semibold text-ink">Status-Verteilung</span>
                <span className="text-micro text-muted font-mono">{stats.totalSeries} {stats.totalSeries === 1 ? 'Serie' : 'Serien'}</span>
              </div>

              {/* Segmented Progress Bar */}
              {stats.totalSeries > 0 ? (
                <div className="flex h-[12px] w-full overflow-hidden rounded-full bg-rule/30 p-[1px]">
                  {shares
                    .filter((share) => share.count > 0)
                    .map((share) => (
                      <div
                        key={share.value}
                        style={{ width: `${share.percent}%` }}
                        className={`h-full first:rounded-l-full last:rounded-r-full transition-all ${share.tone}`}
                        title={`${share.count} ${share.label.toLowerCase()} (${share.percent}%)`}
                      />
                    ))}
                </div>
              ) : null}

              {/* One badge per state someone is in */}
              <div className="grid grid-cols-3 gap-[8px] pt-[2px]">
                {shares
                  .filter((share) => share.count > 0 || share.value === 'watching')
                  .map((share) => (
                    <div key={share.value} className="flex flex-col rounded-nav bg-panel-soft/60 p-[8px] ring-1 ring-inset ring-rule/30 text-center">
                      <span className="flex items-center justify-center gap-[4px] text-micro font-medium text-ink">
                        <span className={`size-[6px] rounded-full inline-block ${share.tone}`} />
                        {share.label}
                      </span>
                      <span className="value font-bold text-ink mt-[2px]">{share.count}</span>
                      <span className="text-micro text-prose">{share.percent}%</span>
                    </div>
                  ))}
              </div>
            </div>

            {/* Visual Milestones & Progress */}
            <div className="flex flex-col gap-[12px] border-t border-line/60 pt-[14px]">
              <span className="text-small font-semibold text-ink">Fortschritt & Meilensteine</span>

              {/* Overall Progress Bar */}
              <div className="flex flex-col gap-[4px]">
                <div className="flex items-center justify-between text-small">
                  <span className="text-prose">Gesamte Folgen</span>
                  <span className="value font-semibold text-ink">
                    {stats.overallProgressPercent !== null ? `${stats.overallProgressPercent} %` : '—'}
                  </span>
                </div>
                <div className="h-[8px] w-full overflow-hidden rounded-full bg-panel-mid">
                  <div
                    className="h-full rounded-full bg-ink transition-all"
                    style={{ width: `${stats.overallProgressPercent ?? 0}%` }}
                  />
                </div>
                <span className="text-micro text-muted">
                  {stats.seenTotal} von {stats.knownTotalEpisodes || stats.seenTotal} erfassten Folgen gesehen
                </span>
              </div>

              {/* Completed Seasons Bar */}
              <div className="flex flex-col gap-[4px]">
                <div className="flex items-center justify-between text-small">
                  <span className="text-prose">Staffeln komplett</span>
                  <span className="value font-semibold text-ink">
                    {stats.completedSeasons} von {stats.totalSeasons}
                  </span>
                </div>
                <div className="h-[8px] w-full overflow-hidden rounded-full bg-panel-mid">
                  <div
                    className="h-full rounded-full bg-ink transition-all"
                    style={{ width: `${stats.totalSeasons > 0 ? (stats.completedSeasons / stats.totalSeasons) * 100 : 0}%` }}
                  />
                </div>
                <span className="text-micro text-muted">
                  {stats.totalSeasons > 0 ? `${Math.round((stats.completedSeasons / stats.totalSeasons) * 100)} % aller Staffeln beendet` : 'Keine Staffeln'}
                </span>
              </div>

              {/* Films / Specials if any */}
              {stats.filmsSeen > 0 || stats.filmCount > 0 ? (
                <div className="flex items-center justify-between rounded-nav bg-panel-soft/40 px-[10px] py-[6px] text-small">
                  <span className="inline-flex items-center gap-[6px] text-prose"><SmallFilmIcon /> Filme & Specials</span>
                  <span className="value font-semibold text-ink">
                    {stats.filmsSeen} {stats.filmCount > 0 ? `von ${stats.filmCount} gesehen` : 'gesehen'}
                  </span>
                </div>
              ) : null}
            </div>
          </div>

          {/* Right Column: Visual Rating Chart & Recent Activity */}
          <div className="flex flex-col gap-[18px] rounded-card bg-raised p-[18px] ring-1 ring-inset ring-rule/30">
            {/* Ratings Histogram */}
            <div className="flex flex-col gap-[10px]">
              <div className="flex items-baseline justify-between text-small">
                <span className="font-semibold text-ink">Bewertungs-Verteilung</span>
                <span className="text-micro text-muted">
                  {stats.ratedCount > 0 ? `Schnitt: ★ ${stats.avgRating}` : 'Noch keine'}
                </span>
              </div>

              {stats.ratedCount > 0 ? (
                <div className="flex flex-col gap-[6px] pt-[2px]">
                  {stats.ratingDistribution.map(({ stars, count }) => {
                    const pct = stats.ratedCount > 0 ? Math.round((count / stats.ratedCount) * 100) : 0
                    return (
                      <div key={stars} className="flex items-center gap-[10px] text-small">
                        <span className="flex w-[38px] items-center justify-end gap-[3px] font-medium text-ink/80">{stars} <StarIcon filled className="size-[11px] text-ink" /></span>
                        <div className="h-[8px] flex-1 overflow-hidden rounded-full bg-panel-mid">
                          <div
                            className="h-full rounded-full bg-ink transition-all"
                            style={{ width: `${pct}%` }}
                            title={`${count} Serien (${pct}%)`}
                          />
                        </div>
                        <span className="value w-[28px] text-right font-medium text-ink">{count}</span>
                        <span className="w-[34px] text-right text-micro text-muted">{pct}%</span>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div className="flex h-[110px] items-center justify-center rounded-nav border border-dashed border-rule/60 text-small text-muted">
                  Bisher wurden noch keine Serien bewertet.
                </div>
              )}
            </div>

            {/* Recent Activity List with Visual Progress */}
            {stats.recentItems.length > 0 ? (
              <div className="flex flex-col gap-[10px] border-t border-line/60 pt-[14px]">
                <span className="text-small font-semibold text-ink">Zuletzt aktiv geschaut</span>
                <div className="flex flex-col gap-[8px]">
                  {stats.recentItems.slice(0, 4).map((item) => {
                    const prog = itemProgress(item)
                    const percent = prog.total ? Math.min(100, Math.round((prog.watched / prog.total) * 100)) : null
                    return (
                      <div key={item.id} className="flex flex-col gap-[3px] rounded-nav bg-panel-soft/40 p-[8px] ring-1 ring-inset ring-rule/20">
                        <div className="flex items-baseline justify-between gap-[8px]">
                          <span className="text-small font-medium text-ink truncate">{item.title}</span>
                          <span className="text-micro font-mono text-muted shrink-0">
                            {prog.watched} {prog.total ? `/ ${prog.total}` : 'gesehen'}
                          </span>
                        </div>
                        {prog.total ? (
                          <div className="h-[4px] w-full overflow-hidden rounded-full bg-rule/30">
                            <div className="h-full bg-ink" style={{ width: `${percent}%` }} />
                          </div>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              </div>
            ) : null}
          </div>
        </div>

        {/* Export & Actions Footer */}
        <div className="flex flex-wrap items-center justify-between gap-[12px] border-t border-line pt-[16px]">
          <div className="flex flex-wrap items-center gap-[8px]">
            <Button type="button" size="sm" variant="quiet" onClick={exportImage} title="Statistiken als PNG-Grafik speichern" className="inline-flex items-center gap-[6px]">
              <ImageIcon />
              <span>Als Bild speichern</span>
            </Button>
            <Button type="button" size="sm" variant="quiet" onClick={copySummary} title="Zusammenfassung als Text kopieren" className="inline-flex items-center gap-[6px]">
              {copied ? <CheckIcon /> : <ClipboardIcon />}
              <span>{copied ? 'Kopiert!' : 'Text kopieren'}</span>
            </Button>
          </div>
          <Button type="button" size="sm" onClick={onClose}>
            Schließen
          </Button>
        </div>
      </div>
    </Dialog>
  )
}

const linkClass =
  'press inline-flex items-center gap-[6px] rounded-nav text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink'

/** A label over its control, without a rule — the dialogs had a line over every field. */
/* -------------------------------------------------------------------------- */
/* A series, edited                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Three groups instead of twelve ruled lines: what the series is (name,
 * stand, rating, seasons, note), how it looks (cover and tile shape), and —
 * folded away — how it is loaded.
 */

function DurationSettings({
  item,
  update,
}: {
  item: SavedLinkItem
  update: (patch: Partial<SavedLinkItem>) => void
}) {
  const seasons = seasonsOf(item)
  const hasFilms = seasons.some((s) => s.number === 0)
  const standardEp = item.episodeDuration ?? 24
  const standardFilm = item.filmDuration ?? 90

  const [excSeason, setExcSeason] = useState<number>(seasons[0]?.number ?? 1)
  const [excEpisode, setExcEpisode] = useState<string>('1')
  const [excMinutes, setExcMinutes] = useState<string>('48')

  const durations = item.durations || {}
  const exceptionEntries = Object.entries(durations)
    .map(([key, min]) => {
      const [s, e] = key.split(':').map(Number)
      return { key, season: s, episode: e, minutes: min }
    })
    .sort((a, b) => (a.season === b.season ? a.episode - b.episode : a.season - b.season))

  const handleAddException = () => {
    const epNum = parseInt(excEpisode, 10)
    const minNum = parseInt(excMinutes, 10)
    if (isNaN(epNum) || epNum <= 0 || isNaN(minNum) || minNum <= 0) return

    const key = `${excSeason}:${epNum}`
    update({
      durations: {
        ...durations,
        [key]: minNum,
      },
    })
    setExcEpisode(String(epNum + 1))
  }

  const handleRemoveException = (key: string) => {
    const next = { ...durations }
    delete next[key]
    update({
      durations: Object.keys(next).length > 0 ? next : undefined,
    })
  }

  return (
    <div className="flex flex-col gap-[18px]">
      <div className={`grid gap-x-[20px] gap-y-[14px] ${hasFilms ? 'sm:grid-cols-2' : 'grid-cols-1'}`}>
        <Group label="Standard-Episodendauer">
          <div className="flex flex-wrap items-center justify-between gap-[10px]">
            <div className="flex items-center gap-[8px]">
              <TextInput
                type="number"
                min={1}
                max={600}
                value={String(standardEp)}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10)
                  if (!isNaN(val) && val > 0) {
                    update({ episodeDuration: val })
                  }
                }}
                className="w-[84px] font-sans"
              />
              <span className="text-small text-muted">Minuten pro Folge</span>
            </div>
            <div className="flex flex-wrap items-center gap-[6px]">
              <span className="text-micro text-muted">Schnellwahl:</span>
              {[20, 24, 45, 60].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => update({ episodeDuration: preset })}
                  className={`press rounded-nav px-[8px] py-[2px] text-micro transition-colors ${
                    standardEp === preset
                      ? 'bg-ink text-on-ink font-medium'
                      : 'bg-panel-soft text-prose hover:bg-panel-mid'
                  }`}
                >
                  {preset} Min.
                </button>
              ))}
            </div>
          </div>
        </Group>

        {hasFilms ? (
          <Group label="Standard-Filmdauer">
            <div className="flex flex-wrap items-center justify-between gap-[10px]">
              <div className="flex items-center gap-[8px]">
                <TextInput
                  type="number"
                  min={1}
                  max={600}
                  value={String(standardFilm)}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10)
                    if (!isNaN(val) && val > 0) {
                      update({ filmDuration: val })
                    }
                  }}
                  className="w-[84px] font-sans"
                />
                <span className="text-small text-muted">Minuten pro Film</span>
              </div>
              <div className="flex flex-wrap items-center gap-[6px]">
                <span className="text-micro text-muted">Schnellwahl:</span>
                {[90, 105, 120].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => update({ filmDuration: preset })}
                    className={`press rounded-nav px-[8px] py-[2px] text-micro transition-colors ${
                      standardFilm === preset
                        ? 'bg-ink text-on-ink font-medium'
                        : 'bg-panel-soft text-prose hover:bg-panel-mid'
                    }`}
                  >
                    {preset} Min.
                  </button>
                ))}
              </div>
            </div>
          </Group>
        ) : null}
      </div>

      <div className="flex flex-col gap-[10px] border-t border-line pt-[14px]">
        <div className="flex items-baseline justify-between">
          <span className="text-small font-medium text-ink">Episodenspezifische Ausnahmen</span>
          <span className="text-micro text-muted">
            {exceptionEntries.length === 0
              ? 'Keine Ausnahmen'
              : `${exceptionEntries.length} ${exceptionEntries.length === 1 ? 'Ausnahme' : 'Ausnahmen'}`}
          </span>
        </div>
        <p className="text-micro text-muted">
          Für Pilotfolgen, Spezialfolgen, Doppelfolgen oder abweichende Episodenlängen.
        </p>

        {exceptionEntries.length > 0 ? (
          <div className="flex flex-wrap gap-[6px]">
            {exceptionEntries.map((exc) => (
              <span
                key={exc.key}
                className="inline-flex items-center gap-[6px] rounded-nav bg-panel-soft px-[10px] py-[4px] text-small ring-1 ring-inset ring-rule text-ink"
              >
                <span className="font-medium">
                  {exc.season === 0 ? `Film ${exc.episode}` : `S${exc.season}E${exc.episode}`}
                </span>
                <span className="text-muted">·</span>
                <span className="value font-semibold">{exc.minutes} Min.</span>
                <button
                  type="button"
                  onClick={() => handleRemoveException(exc.key)}
                  aria-label={`Ausnahme für ${exc.season === 0 ? `Film ${exc.episode}` : `S${exc.season}E${exc.episode}`} entfernen`}
                  className="press ml-[2px] flex h-[18px] w-[18px] items-center justify-center rounded-nav text-muted hover:bg-panel-mid hover:text-ink"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-[8px] pt-[4px]">
          {seasons.length > 1 ? (
            <Select
              aria-label="Staffel auswählen"
              value={String(excSeason)}
              onChange={(e) => setExcSeason(Number(e.target.value))}
              className="w-auto! py-[6px]"
            >
              {seasons.map((s) => (
                <option key={s.number} value={String(s.number)}>
                  {s.number === 0 ? 'Filme' : `Staffel ${s.number}`}
                </option>
              ))}
            </Select>
          ) : (
            <span className="text-small text-prose">
              {seasons[0]?.number === 0 ? 'Film' : 'Staffel 1'}
            </span>
          )}

          <div className="flex items-center gap-[4px]">
            <span className="text-small text-muted">{excSeason === 0 ? 'Nr.:' : 'Folge:'}</span>
            <TextInput
              type="number"
              min={1}
              value={excEpisode}
              onChange={(e) => setExcEpisode(e.target.value)}
              className="w-[65px] font-sans"
              placeholder="1"
            />
          </div>

          <div className="flex items-center gap-[4px]">
            <span className="text-small text-muted">Dauer:</span>
            <TextInput
              type="number"
              min={1}
              value={excMinutes}
              onChange={(e) => setExcMinutes(e.target.value)}
              className="w-[70px] font-sans"
              placeholder="Min."
            />
            <span className="text-small text-muted">Min.</span>
          </div>

          <Button type="button" size="sm" variant="quiet" onClick={handleAddException}>
            + Ausnahme speichern
          </Button>
        </div>
      </div>
    </div>
  )
}

function SeriesDialog({ item, onClose, onRemove }: { item: SavedLinkItem; onClose: () => void; onRemove: () => void }) {
  const update = (patch: Partial<SavedLinkItem>) => updateMerkItem(item.id, patch)
  // The field keeps what was typed; only the tags read from it are stored.
  // Rebuilt from the stored tags, a comma vanished the moment it was typed,
  // and „Anime, Klassiker“ became the one tag „AnimeKlassiker“.
  const [tagText, setTagText] = useState(() => (item.tags ?? []).join(', '))
  const [confirmReset, setConfirmReset] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [resetNotice, setResetNotice] = useState<string | null>(null)
  const seasons = seasonsOf(item)
  const hasFilms = seasons.some((season) => season.number === 0)
  const seasonCount = seasons.filter((season) => season.number > 0).length
  const kind = episodeKindOf(item.url)
  const currentStatus = statusOf(item)
  const showScheduleExpanded =
    currentStatus === 'ongoing' || currentStatus === 'hiatus' || currentStatus === 'upcoming' || Boolean(item.airing)

  const patchAiring = (patch: Partial<Airing> & { clearWeekday?: boolean }) => {
    const base: Partial<Airing> = { ...(item.airing ?? {}) }
    if (patch.clearWeekday) delete base.weekday
    else if (patch.weekday !== undefined) base.weekday = patch.weekday
    if ('time' in patch) base.time = patch.time
    if ('remind' in patch) base.remind = patch.remind
    if ('from' in patch) base.from = patch.from
    if ('until' in patch) base.until = patch.until
    if ('returnDate' in patch) base.returnDate = patch.returnDate
    if ('returnNote' in patch) base.returnNote = patch.returnNote
    const next = normalizeAiring(base)
    update({ airing: next })
  }

  const handleResetFromLink = async () => {
    if (!item.url.trim() || resetting) return
    setResetting(true)
    setResetNotice(null)
    try {
      const res = await resetMerkItemFromLink(item.id)
      setConfirmReset(false)
      if (res.item) setTagText((res.item.tags ?? []).join(', '))
      setResetNotice(
        res.fetched
          ? 'Anpassungen wurden entfernt und Cover, Titel, Tags sowie Staffeln direkt vom Link geladen.'
          : 'Eigene Anpassungen wurden entfernt; der Link war gerade nicht erreichbar.',
      )
    } finally {
      setResetting(false)
    }
  }

  const host = (() => {
    try {
      return item.url.trim() ? new URL(/^https?:\/\//i.test(item.url.trim()) ? item.url.trim() : `https://${item.url.trim()}`).host : ''
    } catch {
      return ''
    }
  })()

  const scheduleControls = (
    <div className="flex flex-col gap-[12px] pt-[8px]">
      <div className="grid grid-cols-1 gap-[10px] sm:grid-cols-3">
        <Group label="Wochentag">
          <Select
            aria-label="Sendetag"
            value={typeof item.airing?.weekday === 'number' ? String(item.airing.weekday) : ''}
            onChange={(event) => {
              const v = event.target.value
              if (v === '') patchAiring({ clearWeekday: true })
              else patchAiring({ weekday: Number(v) })
            }}
          >
            <option value="">Kein fester Tag</option>
            {WEEKDAY_NAMES.map((name, idx) => (
              <option key={name} value={idx}>
                {name}
              </option>
            ))}
          </Select>
        </Group>
        <Group label="Uhrzeit">
          <TextInput
            type="time"
            aria-label="Sendezeit"
            value={item.airing?.time ?? ''}
            onChange={(event) => patchAiring({ time: event.target.value || undefined })}
          />
        </Group>
        <Group label="Erinnerung">
          <Select
            aria-label="Erinnerung"
            disabled={!item.airing?.time}
            value={item.airing?.remind === undefined ? '' : String(item.airing.remind)}
            onChange={(event) =>
              patchAiring({ remind: event.target.value === '' ? undefined : Number(event.target.value) })
            }
          >
            {REMIND_OPTIONS.map((opt) => (
              <option key={String(opt.value)} value={opt.value === null ? '' : String(opt.value)}>
                {opt.label}
              </option>
            ))}
          </Select>
        </Group>
      </div>

      <div className="grid grid-cols-1 gap-[10px] sm:grid-cols-3">
        <Group label="Startet ab">
          <TextInput
            type="date"
            aria-label="Erscheint ab"
            value={item.airing?.from ?? ''}
            onChange={(event) => patchAiring({ from: event.target.value || undefined })}
          />
        </Group>
        <Group label="Läuft bis (vor Pause)">
          <TextInput
            type="date"
            aria-label="Läuft bis vor Pause"
            value={item.airing?.until ?? ''}
            onChange={(event) => patchAiring({ until: event.target.value || undefined })}
          />
        </Group>
        <Group label="Geht weiter am">
          <TextInput
            type="date"
            aria-label="Geht weiter am"
            value={item.airing?.returnDate ?? ''}
            onChange={(event) => patchAiring({ returnDate: event.target.value || undefined })}
          />
        </Group>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-[10px]">
        <Group label="Hinweis zur Pause / Rückkehr (optional)" className="min-w-[200px] flex-1">
          <TextInput
            value={item.airing?.returnNote ?? ''}
            onChange={(event) => patchAiring({ returnNote: event.target.value || undefined })}
            placeholder="z. B. Cour 2, Staffel 2, Winterpause"
            className="font-sans"
          />
        </Group>
        {item.airing ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => update({ airing: undefined })}
          >
            Plan entfernen
          </Button>
        ) : null}
      </div>

      <p className="m-0 text-micro text-muted">
        Wird automatisch im Kalender gespeichert: aktive Folgen erscheinen im Zeitraum, während einer Pause ruhen sie und starten ab dem Rückkehr-Datum wieder.
      </p>
    </div>
  )

  return (
    <Dialog open onClose={onClose} title={item.title || 'Ohne Namen'} size="lg">
      <div className="grid grid-cols-1 md:grid-cols-[280px_1fr] gap-[24px]">
        {/* Linke Spalte: Cover, Format, Status, Bewertung & Aktionen */}
        <div className="flex flex-col gap-[18px] border-b md:border-b-0 md:border-r border-line pb-[18px] md:pb-0 md:pr-[24px]">
          <CoverWithFormat
            value={item.cover}
            frame={item.coverFrame}
            format={item.tileFormat}
            onChange={(cover, coverFrame) => update({ cover, coverFrame })}
            onFormat={(format) => update({ tileFormat: format === 'manga' ? 'manga' : undefined })}
            stacked={true}
          />

          <div className="flex flex-col gap-[14px] border-t border-line pt-[16px]">
            <Group label="Stand">
              <ChoiceRow value={currentStatus} options={STATUS_OPTIONS} onChange={(status) => update({ status })} />
            </Group>

            <Group label="Bewertung">
              <Rating value={item.rating ?? 0} onChange={(rating) => update({ rating })} />
            </Group>

            {item.url.trim() ? (
              <div className="flex flex-col gap-[8px] border-t border-line/50 pt-[12px]">
                {!confirmReset ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="quiet"
                    data-reset-from-link
                    disabled={resetting}
                    onClick={() => setConfirmReset(true)}
                  >
                    Anpassungen zurücksetzen
                  </Button>
                ) : (
                  <div className="flex flex-col gap-[8px] rounded-nav bg-panel-soft p-[10px] ring-1 ring-inset ring-line">
                    <p className="m-0 text-micro leading-[1.45] text-prose">
                      Entfernt eigene Cover, Zuschnitte, Titel, Tags und Staffel-Anpassungen und übernimmt alles neu vom Link. Ihr Fortschritt bleibt erhalten.
                    </p>
                    <div className="flex flex-wrap gap-[6px]">
                      <Button
                        type="button"
                        size="sm"
                        disabled={resetting}
                        data-confirm-reset-from-link
                        onClick={() => void handleResetFromLink()}
                      >
                        {resetting ? 'Lädt vom Link …' : 'Jetzt zurücksetzen'}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={resetting}
                        onClick={() => setConfirmReset(false)}
                      >
                        Abbrechen
                      </Button>
                    </div>
                  </div>
                )}
                {resetNotice ? (
                  <p role="status" className="m-0 text-micro text-ink">
                    {resetNotice}
                  </p>
                ) : null}
              </div>
            ) : null}

            <div className="pt-[10px] border-t border-line/50">
              <button
                type="button"
                onClick={onRemove}
                className="press inline-flex items-center gap-[6px] rounded-nav text-small font-semibold text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
              >
                Von der Merkliste nehmen
              </button>
            </div>
          </div>
        </div>

        {/* Rechte Spalte: Stammdaten, Notizen, Staffeln, Zeiten, Erscheinungsplan & Download */}
        <div className="flex flex-col gap-[18px] min-w-0">
          <Group label="Name der Serie">
            <TextInput
              aria-label="Name der Serie"
              value={item.title}
              onChange={(event) => update({ title: event.target.value })}
              className="font-sans"
            />
          </Group>

          <Group label="Notiz">
            <textarea
              value={item.notes ?? ''}
              rows={2}
              onChange={(event) => update({ notes: event.target.value || undefined })}
              placeholder="Wo es spannend wurde, mit wem Sie schauen …"
              className={textAreaClass}
            />
          </Group>

          <Group label="Tags (durch Komma getrennt)">
            <TextInput
              value={tagText}
              aria-label="Tags, durch Komma getrennt"
              placeholder="Anime, Favorit, Manga …"
              onChange={(event) => {
                setTagText(event.target.value)
                update({
                  tags: event.target.value
                    .split(',')
                    .map((t) => t.trim().replace(/^#+/, ''))
                    .filter(Boolean),
                })
              }}
              className="font-sans"
            />
          </Group>

          <div className="flex flex-wrap items-baseline justify-between gap-x-[16px] gap-y-[6px] border-b border-line pb-[10px]">
            <span className="text-small font-semibold text-ink">
              {seasonCount} {seasonCount === 1 ? 'Staffel' : 'Staffeln'}{hasFilms ? ', dazu Filme' : ''}
            </span>
            <span className="flex flex-wrap gap-x-[16px] gap-y-[4px] text-small">
              <button type="button" onClick={() => addSeasonTo(item)} className={linkClass}>
                <PlusIcon />
                Staffel hinzufügen
              </button>
              {!hasFilms ? (
                <button
                  type="button"
                  onClick={() => update({ seasons: [...seasons, { number: 0, episodes: null, watched: [] }] })}
                  className={linkClass}
                >
                  <PlusIcon />
                  Filme hinzufügen
                </button>
              ) : null}
            </span>
          </div>

          {/* Erscheinungsplan & Hiatus -> automatisch im Kalender */}
          {showScheduleExpanded ? (
            <div className="rounded-card border border-line bg-panel-soft/40 p-[14px]" data-schedule-section>
              <div className="flex items-center justify-between gap-[8px]">
                <span className="text-small font-semibold text-ink">Erscheinungsplan &amp; Kalender</span>
                <span className="text-micro text-muted">Automatisch im Kalender</span>
              </div>
              {scheduleControls}
            </div>
          ) : (
            <Reveal label="Erscheinungsplan & Kalender (Laufzeit, Pause, Rückkehr)" className="-mb-[4px]">
              {scheduleControls}
            </Reveal>
          )}

          {/* Dauer & Ausnahmen Karte */}
          <div className="rounded-card border border-line bg-panel-soft/40 p-[14px]">
            <div className="mb-[10px] flex items-center justify-between">
              <span className="text-small font-semibold text-ink">Episodendauer</span>
              <span className="text-micro text-muted">Standard: {item.episodeDuration ?? 24} Min.</span>
            </div>
            <DurationSettings item={item} update={update} />
          </div>

          {/* Herunterladen Einstellungen */}
          <Reveal label={host ? `Herunterladen · ${host}` : 'Herunterladen: Adresse und Einstellungen'} className="-mb-[4px]">
            <div className="grid gap-x-[20px] gap-y-[14px] pt-[10px] sm:grid-cols-2">
              <Group label="Adresse — leer, wenn nichts geladen werden soll" className="sm:col-span-2">
                <TextInput
                  value={item.url}
                  placeholder="https://…"
                  inputMode="url"
                  spellCheck={false}
                  onChange={(event) => update({ url: event.target.value })}
                />
              </Group>
              <Group label="Laden als">
                <div className="flex flex-wrap items-center gap-[8px]">
                  <ChoiceRow
                    value={item.mode}
                    options={[
                      { value: 'video', label: 'Video mit Ton' },
                      { value: 'audio', label: 'Nur Ton' },
                    ]}
                    onChange={(mode) => update({ mode })}
                  />
                  {item.mode === 'audio' ? (
                    <Select
                      aria-label="Tonformat"
                      value={item.audioFormat}
                      onChange={(event) => update({ audioFormat: event.target.value as AudioOutputFormat })}
                      className="w-auto! py-[6px]"
                    >
                      {AUDIO_FORMATS.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.label}
                        </option>
                      ))}
                    </Select>
                  ) : null}
                </div>
              </Group>
              <Group label="Qualität">
                {item.mode === 'audio' ? (
                  <Select value={item.audioPref} onChange={(event) => update({ audioPref: event.target.value as AudioFilePref })}>
                    {AUDIO_QUALITY_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Select value={item.videoPref} onChange={(event) => update({ videoPref: event.target.value as VideoFilePref })}>
                    {VIDEO_QUALITY_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                )}
              </Group>
              {kind !== 'list' ? (
                <Group label="Sprachfassung">
                  <Select value={item.language} onChange={(event) => update({ language: event.target.value as SavedLinkItem['language'] })}>
                    {LANGUAGE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                </Group>
              ) : null}
              <div className="self-end sm:col-span-2">
                <Toggle
                  label="Untertitel dazu erstellen"
                  hint="Whisper schreibt nach dem Laden auf diesem Gerät mit."
                  checked={item.autoTranscribe}
                  onChange={(autoTranscribe) => update({ autoTranscribe })}
                />
              </div>
            </div>
          </Reveal>

          <div className="flex items-center justify-end border-t border-line pt-[14px]">
            <Button type="button" size="sm" onClick={onClose}>
              Fertig
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  )
}

/* -------------------------------------------------------------------------- */
/* A series, added                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Episodes per season, as typed: a season nobody touched has as many as the
 * one before it, so a series of equal seasons is one number and the one
 * season that differs is one more.
 */
function episodeCounts(typed: (number | undefined)[], seasonCount: number): number[] {
  const counts: number[] = []
  for (let i = 0; i < seasonCount; i += 1) counts.push(typed[i] ?? counts[i - 1] ?? 12)
  return counts
}

function AddDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const [status, setStatus] = useState<SavedLinkStatus>('watching')
  const [seasonCount, setSeasonCount] = useState(1)
  const [typedCounts, setTypedCounts] = useState<(number | undefined)[]>([])
  // Unknown until something says otherwise: nobody is asked for the length of a series to follow it.
  const [countsUnknown, setCountsUnknown] = useState(true)
  const [more, setMore] = useState(false)
  const [quick, setQuick] = useState('')
  const [films, setFilms] = useState(0)
  const [atSeason, setAtSeason] = useState(1)
  const [atEpisode, setAtEpisode] = useState(1)
  const [cover, setCover] = useState<string | undefined>(undefined)
  const [coverFrame, setCoverFrame] = useState<CoverFrame | undefined>(undefined)
  const [format, setFormat] = useState<TileFormat>('poster')
  const [tags, setTags] = useState('')
  const [notes, setNotes] = useState('')
  const [episodeDuration, setEpisodeDuration] = useState<number | undefined>(undefined)
  const [fetchingMeta, setFetchingMeta] = useState(false)
  const [metaNote, setMetaNote] = useState<string | null>(null)
  const lastFetchedUrlRef = useRef<string>('')

  const counts = episodeCounts(typedCounts, seasonCount)
  const position = Math.min(atSeason, seasonCount)
  const positionCount = countsUnknown ? null : counts[position - 1]
  const setCount = (index: number, value: number) =>
    setTypedCounts((current) => {
      const next = [...current]
      next[index] = value
      return next
    })

  const fetchMetadataForInput = async (rawUrl: string, currentTitle: string) => {
    const cleanUrl = rawUrl.trim() ? (/^https?:\/\//i.test(rawUrl.trim()) ? rawUrl.trim() : `https://${rawUrl.trim()}`) : ''
    const hasHttpUrl = /^https?:\/\/[^/\s]+\.[^/\s]+/i.test(cleanUrl)
    if (!hasHttpUrl && !currentTitle.trim()) return

    setFetchingMeta(true)
    setMetaNote(null)
    try {
      let resolvedTitle = currentTitle.trim() || (hasHttpUrl ? deriveLinkTitle(cleanUrl) : '') || ''
      let resolvedCover: string | null = null
      let loadedSeasons = 0
      let loadedTotalEps = 0
      let loadedFilms = 0
      let loadedGenres = 0
      let loadedDesc = false

      if (hasHttpUrl) {
        const meta = await fetchLinkMetadata(cleanUrl)
        if (meta) {
          if (meta.canonicalUrl && meta.canonicalUrl !== cleanUrl) {
            setUrl(meta.canonicalUrl)
          }
          if (meta.seriesTitle) {
            resolvedTitle = meta.seriesTitle
            setTitle(meta.seriesTitle)
          }
          if (meta.coverUrl) {
            resolvedCover = meta.coverUrl
          }
          if (meta.description) {
            setNotes((prev) => prev.trim() || meta.description!)
            loadedDesc = true
          }
          if (meta.genres && meta.genres.length > 0) {
            setTags((prev) => prev.trim() || meta.genres!.slice(0, 12).join(', '))
            loadedGenres = meta.genres.length
          }
          if (typeof meta.episodeDuration === 'number' && meta.episodeDuration > 0) {
            setEpisodeDuration(meta.episodeDuration)
          }
          if (meta.isHiatus) setStatus('hiatus')
          else if (meta.isUpcoming) setStatus('upcoming')
          else if (meta.isOngoing) setStatus('ongoing')

          if (Array.isArray(meta.seasons) && meta.seasons.length > 0) {
            const regularSeasons = meta.seasons.filter((s) => s.number > 0).sort((a, b) => a.number - b.number)
            const movieSeason = meta.seasons.find((s) => s.number === 0)
            if (regularSeasons.length > 0) {
              const maxS = regularSeasons[regularSeasons.length - 1].number
              setSeasonCount(maxS)
              const hasAnyCount = regularSeasons.some((s) => typeof s.episodes === 'number' && s.episodes > 0)
              if (hasAnyCount) {
                const nextCounts: (number | undefined)[] = Array.from({ length: maxS }, (_, idx) => {
                  const found = regularSeasons.find((s) => s.number === idx + 1)
                  return found?.episodes ?? 12
                })
                setTypedCounts(nextCounts)
                setCountsUnknown(false)
              }
              loadedSeasons = maxS
              loadedTotalEps = regularSeasons.reduce((acc, s) => acc + (s.episodes || 0), 0)
            }
            if (movieSeason && movieSeason.episodes && movieSeason.episodes > 0) {
              setFilms(movieSeason.episodes)
              loadedFilms = movieSeason.episodes
            }
          } else if (meta.maxSeason && meta.maxSeason > 0) {
            setSeasonCount(meta.maxSeason)
            if (meta.maxEpisode && meta.maxEpisode > 0) {
              setCountsUnknown(false)
              setTypedCounts((prev) => {
                const next = [...prev]
                next[meta.maxSeason! - 1] = meta.maxEpisode
                return next
              })
            }
            loadedSeasons = meta.maxSeason
            loadedTotalEps = meta.maxEpisode ?? 0
          }
        }
      }

      if (resolvedTitle && (!resolvedCover || !loadedSeasons)) {
        const aniMedia = await searchAniListMedia(resolvedTitle, 1).catch(() => null)
        if (aniMedia) {
          if (!resolvedCover && aniMedia.coverUrl) {
            resolvedCover = aniMedia.coverUrl
          }
          if (!loadedSeasons && aniMedia.episodes && aniMedia.episodes > 0) {
            setSeasonCount(1)
            setTypedCounts([aniMedia.episodes])
            setCountsUnknown(false)
            loadedSeasons = 1
            loadedTotalEps = aniMedia.episodes
          }
          if (!currentTitle.trim() && !resolvedTitle && (aniMedia.titleEnglish || aniMedia.titleRomaji)) {
            setTitle(aniMedia.titleEnglish || aniMedia.titleRomaji || resolvedTitle)
          }
        }
      }

      if (resolvedCover && !cover) {
        setCover(resolvedCover)
      }

      const parts = [
        loadedSeasons > 0
          ? `${loadedSeasons} ${loadedSeasons === 1 ? 'Staffel' : 'Staffeln'}${loadedTotalEps ? ` (${loadedTotalEps} Folgen)` : ''}`
          : null,
        loadedFilms > 0 ? `${loadedFilms} ${loadedFilms === 1 ? 'Film' : 'Filme'}` : null,
        resolvedCover ? 'Cover' : null,
        loadedGenres > 0 ? `${loadedGenres} Genres` : null,
        loadedDesc ? 'Beschreibung' : null,
      ].filter(Boolean)

      if (parts.length > 0) {
        setMetaNote(`Übernommen: ${parts.join(', ')}`)
      }
    } catch {
      // Ignore silent auto-fetch errors
    } finally {
      setFetchingMeta(false)
    }
  }

  useEffect(() => {
    if (!open) return
    const trimmed = url.trim()
    if (!trimmed || !/^(?:https?:\/\/|www\.)[^/\s]+\.[^/\s]+/i.test(trimmed)) return
    if (lastFetchedUrlRef.current === trimmed) return
    const timer = window.setTimeout(() => {
      lastFetchedUrlRef.current = trimmed
      void fetchMetadataForInput(trimmed, title)
    }, 450)
    return () => window.clearTimeout(timer)
  }, [url, open])

  /** An address typed or pasted: its title and, where it names them, the season and episode are taken from it. */
  const changeUrl = (next: string) => {
    setUrl(next)
    if (!next.trim()) return
    const info = parseLinkEpisodeInfo(next)
    const derived = deriveLinkTitle(next)
    if (derived && (!title.trim() || title === 'Serie' || title === 'Neuer Link')) setTitle(derived)
    if (info.isEpisodicUrl) {
      if (info.season > 0) {
        setSeasonCount((curr) => Math.max(curr, info.season))
        setAtSeason(info.season)
      }
      if (info.episode !== null && info.episode > 0) setAtEpisode(info.episode)
    }
  }

  /** The one field of the short form: a name, or an address. */
  const changeQuick = (next: string) => {
    setQuick(next)
    if (/^(https?:\/\/|www\.)\S+$/i.test(next.trim())) {
      changeUrl(next)
    } else {
      setUrl('')
      setTitle(next)
    }
  }

  const openMore = () => {
    // The long form shows the length as it always did, unless something told it.
    if (typedCounts.length === 0) setCountsUnknown(false)
    setMore(true)
  }

  // The dialog moves focus to its first control when it opens; the short form wants it in its one field.
  useEffect(() => {
    if (!open || more) return undefined
    const timer = window.setTimeout(() => document.getElementById('serie-name')?.focus(), 80)
    return () => window.clearTimeout(timer)
  }, [open, more])

  const reset = () => {
    setTitle('')
    setUrl('')
    setStatus('watching')
    setSeasonCount(1)
    setTypedCounts([])
    setCountsUnknown(true)
    setMore(false)
    setQuick('')
    setFilms(0)
    setAtSeason(1)
    setAtEpisode(1)
    setCover(undefined)
    setCoverFrame(undefined)
    setFormat('poster')
    setTags('')
    setNotes('')
    setEpisodeDuration(undefined)
    setMetaNote(null)
    lastFetchedUrlRef.current = ''
  }

  const save = () => {
    const episode = positionCount === null ? atEpisode : Math.min(atEpisode, positionCount)
    const seasons: MerkSeason[] = Array.from({ length: seasonCount }, (_, i) => {
      const number = i + 1
      const episodes = countsUnknown ? null : counts[i]
      const before = number < position ? (episodes ?? 0) : number === position ? episode - 1 : 0
      return { number, episodes, watched: Array.from({ length: Math.max(0, before) }, (_, n) => n + 1) }
    })
    if (films > 0) seasons.push({ number: 0, episodes: films, watched: [] })
    const address = url.trim() ? (/^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`) : ''
    const cleanTags = tags
      .split(',')
      .map((t) => t.trim().replace(/^#+/, ''))
      .filter(Boolean)
    const item = createMerkItem({
      title: title.trim() || undefined,
      url: address ? buildUrlWithEpisode(address, position, episode) : '',
      season: position,
      episode,
      seasons,
      cover,
      coverFrame,
      ...(format === 'manga' ? { tileFormat: format } : {}),
      status,
      ...(cleanTags.length > 0 ? { tags: cleanTags } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      ...(episodeDuration ? { episodeDuration } : {}),
    })
    setMerkItems((current) => [item, ...current])
    noteMerkAdded([item.id])
    reset()
    onClose()
  }

  return (
    <Dialog open={open} onClose={onClose} title="Serie hinzufügen" size={more ? 'lg' : 'md'}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (title.trim() || url.trim()) save()
        }}
      >
        {!more ? (
          <div className="flex flex-col gap-[20px]">
            <Group label="Wie heisst die Serie?">
              <TextInput
                id="serie-name"
                value={quick}
                onChange={(event) => changeQuick(event.target.value)}
                placeholder="Name der Serie oder eine Adresse"
                aria-label="Name der Serie oder Adresse"
                className="font-sans"
              />
              {url.trim() ? (
                <span className="text-micro text-prose">
                  {fetchingMeta ? 'Lädt Titel, Cover und Folgenzahl …' : (metaNote ?? (title.trim() ? `Erkannt: „${title.trim()}“` : ''))}
                </span>
              ) : title.trim() ? (
                <span className="flex flex-wrap items-center gap-x-[12px] gap-y-[4px] text-micro text-prose">
                  <span>{fetchingMeta ? 'Sucht …' : (metaNote ?? 'Cover und Folgenzahl lassen sich zum Titel suchen (fragt AniList).')}</span>
                  {!fetchingMeta && !metaNote ? (
                    <button type="button" onClick={() => void fetchMetadataForInput('', title)} className={`${linkClass} font-semibold`}>
                      Suchen
                    </button>
                  ) : null}
                </span>
              ) : null}
            </Group>

            <Group label="Wie weit sind Sie?">
              <span className="flex flex-wrap items-center gap-[10px]">
                <span role="radiogroup" aria-label="Wie weit sind Sie" className="flex items-center gap-[6px]">
                  {[
                    { value: false, label: 'Ganz neu' },
                    { value: true, label: 'Schon angefangen' },
                  ].map((option) => {
                    const active = (atEpisode > 1) === option.value
                    return (
                      <button
                        key={option.label}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setAtEpisode(option.value ? Math.max(2, atEpisode) : 1)}
                        className={`press rounded-pill px-[12px] py-[5px] text-small font-medium ${
                          active ? 'bg-ink font-semibold text-on-ink' : 'bg-panel-soft text-prose ring-1 ring-inset ring-line hover:bg-panel-mid hover:text-ink'
                        }`}
                      >
                        {option.label}
                      </button>
                    )
                  })}
                </span>
                {atEpisode > 1 ? (
                  <span className="flex items-center gap-[6px] text-small text-prose">
                    Nächste Folge:
                    <Stepper label="Nächste Folge" value={atEpisode} max={positionCount ?? 2000} onChange={setAtEpisode} />
                  </span>
                ) : null}
              </span>
            </Group>

            <div className="flex flex-wrap items-center justify-between gap-[8px] border-t border-line pt-[14px]">
              <button type="button" onClick={openMore} className={`${linkClass} text-small`}>
                Mehr Angaben: Staffeln, Cover, Tags …
              </button>
              <span className="flex items-center gap-[8px]">
                <Button type="button" size="sm" variant="quiet" onClick={onClose}>
                  Abbrechen
                </Button>
                <Button type="submit" size="sm" disabled={!title.trim() && !url.trim()}>
                  Auf die Merkliste
                </Button>
              </span>
            </div>
          </div>
        ) : (
        <div className="grid grid-cols-1 md:grid-cols-[280px_1fr] gap-[24px]">
          {/* Linke Spalte: Cover, Format & Start-Status */}
          <div className="flex flex-col gap-[18px] border-b md:border-b-0 md:border-r border-line pb-[18px] md:pb-0 md:pr-[24px]">
            <CoverWithFormat
              value={cover}
              frame={coverFrame}
              format={format}
              onChange={(picture, frame) => {
                setCover(picture)
                setCoverFrame(frame)
              }}
              onFormat={setFormat}
              stacked={true}
            />

            <div className="flex flex-col gap-[14px] border-t border-line pt-[16px]">
              <Group label="Start-Status">
                <ChoiceRow value={status} options={STATUS_OPTIONS} onChange={(nextStatus) => setStatus(nextStatus)} />
              </Group>

              <Group label="Filme dazu">
                <Stepper label="Anzahl Filme" value={films} min={0} max={200} onChange={setFilms} />
              </Group>
            </div>
          </div>

          {/* Rechte Spalte: Titel, Adresse, Staffeln & Fortschritt */}
          <div className="flex flex-col gap-[18px] min-w-0">
            <Group label="Name der Serie">
              <TextInput
                autoFocus
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Wie die Serie heisst"
                className="font-sans"
              />
            </Group>

            <Group label="Web- / Stream-Adresse (zum Laden & Schnellstart)">
              <TextInput
                value={url}
                onChange={(event) => changeUrl(event.target.value)}
                placeholder="https://…"
                inputMode="url"
                spellCheck={false}
              />
              {url.trim() ? (() => {
                const derived = deriveLinkTitle(url)
                const info = parseLinkEpisodeInfo(url)
                const badge = sourceBadgeForUrl(url)
                if (!derived && !info.isEpisodicUrl) return null
                return (
                  <span className="text-micro font-medium text-ink">
                    Erkannt: {badge ? `[${badge}] ` : ''}{derived ? `„${derived}“ · ` : ''}
                    {info.isEpisodicUrl ? `Staffel ${info.season}, Folge ${info.episode ?? 'alle'}` : ''}
                  </span>
                )
              })() : null}
              <div className="flex flex-wrap items-center justify-between gap-[8px]">
                {fetchingMeta ? (
                  <span className="text-micro text-muted">Lädt Daten vom Link automatisch …</span>
                ) : metaNote ? (
                  <span className="text-micro font-medium text-ink" data-add-meta-note>{metaNote}</span>
                ) : (
                  <span className="text-micro text-muted">
                    Titel, Cover, Staffeln, Genres &amp; Beschreibung werden direkt vom Link geladen.
                  </span>
                )}
                {(url.trim() || title.trim()) ? (
                  <button
                    type="button"
                    disabled={fetchingMeta}
                    onClick={() => void fetchMetadataForInput(url, title)}
                    className="text-micro font-medium text-ink underline underline-offset-[3px] hover:text-accent-strong disabled:opacity-50"
                  >
                    {fetchingMeta ? 'Lädt …' : 'Daten vom Link abrufen'}
                  </button>
                ) : null}
              </div>
            </Group>

            <Group label="Tags (durch Komma getrennt)">
              <TextInput
                value={tags}
                aria-label="Tags, durch Komma getrennt"
                onChange={(event) => setTags(event.target.value)}
                placeholder="Anime, Favorit, Manga …"
                className="font-sans"
              />
            </Group>

            <Group label="Notiz / Beschreibung">
              <textarea
                value={notes}
                rows={2}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Wird beim Einfügen eines Links automatisch gefüllt …"
                className={textAreaClass}
              />
            </Group>

            {/* Staffel- & Episoden-Struktur */}
            <div className="rounded-card border border-line bg-panel-soft/40 p-[14px] flex flex-col gap-[12px]">
              <span className="text-small font-semibold text-ink">Staffeln & Episoden</span>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-[18px] gap-y-[12px]">
                <Group label="Staffeln">
                  <Stepper label="Anzahl Staffeln" value={seasonCount} max={60} onChange={setSeasonCount} />
                </Group>
                {seasonCount === 1 ? (
                  <Group label="Folgen">
                    <span className="flex flex-wrap items-center gap-[10px]">
                      {countsUnknown ? null : (
                        <Stepper label="Anzahl Folgen" value={counts[0]} max={2000} onChange={(value) => setCount(0, value)} />
                      )}
                      <span className="w-max">
                        <Toggle label="Noch unbekannt" checked={countsUnknown} onChange={setCountsUnknown} />
                      </span>
                    </span>
                  </Group>
                ) : null}
              </div>

              {seasonCount > 1 ? (
                <Group label="Folgen je Staffel">
                  {countsUnknown ? null : (
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-x-[14px] gap-y-[8px]">
                      {counts.map((count, i) => (
                        <span key={i} className="flex items-center justify-between gap-[8px] text-small text-prose">
                          Staffel {i + 1}
                          <Stepper label={`Folgen in Staffel ${i + 1}`} value={count} max={2000} onChange={(value) => setCount(i, value)} />
                        </span>
                      ))}
                    </div>
                  )}
                  <span className="w-max mt-[4px]">
                    <Toggle label="Noch unbekannt" checked={countsUnknown} onChange={setCountsUnknown} />
                  </span>
                </Group>
              ) : null}

              <div className="border-t border-line/60 pt-[10px]">
                <Group label="Gerade bei (was davor liegt, gilt als gesehen)">
                  <span className="flex flex-wrap items-center gap-[12px] text-small text-prose">
                    <span className="flex items-center gap-[6px]">
                      Staffel <Stepper label="Gerade bei Staffel" value={position} max={seasonCount} onChange={setAtSeason} />
                    </span>
                    <span className="flex items-center gap-[6px]">
                      Folge{' '}
                      <Stepper
                        label="Gerade bei Folge"
                        value={positionCount === null ? atEpisode : Math.min(atEpisode, positionCount)}
                        max={positionCount ?? 2000}
                        onChange={setAtEpisode}
                      />
                      {positionCount !== null ? <span className="value text-muted">von {positionCount}</span> : null}
                    </span>
                  </span>
                </Group>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-[8px] border-t border-line pt-[14px]">
              <Button type="button" size="sm" variant="quiet" onClick={onClose}>
                Abbrechen
              </Button>
              <Button type="submit" size="sm" disabled={!title.trim() && !url.trim()}>
                Auf die Merkliste
              </Button>
            </div>
          </div>
        </div>
        )}
      </form>
    </Dialog>
  )
}

const SHORT_DAY = new Intl.DateTimeFormat('de-CH', { day: 'numeric', month: 'short', year: '2-digit' })

/**
 * 1.3.4 „Als Tabelle“: every series shown as one row with columns — the overview for a
 * long list, ordered by a click on a column head (a second click turns it round).
 */
function MerkTable({
  rows,
  sortBy,
  reversed,
  onSort,
  onOpen,
  chosen,
}: {
  rows: SavedLinkItem[]
  sortBy: MerklisteSortOption
  reversed: boolean
  onSort: (sort: MerklisteSortOption) => void
  onOpen: (id: string) => void
  chosen: ReadonlySet<string>
}) {
  const shownCovers = useCoversShown()
  const head = (label: string, sort: MerklisteSortOption | null, className = '') => (
    <SortHead label={label} active={sort === sortBy} descending={sort === 'title' ? reversed : !reversed} onClick={sort ? () => onSort(sort) : undefined} className={className} />
  )
  const growing = useGrowingRows(rows.length)
  return (
    <div className="overflow-x-auto rounded-card bg-panel-soft" data-merk-table>
      <table className="w-full min-w-[520px] border-collapse text-small">
        <thead>
          <tr className="border-b border-line">
            {head('Titel', 'title')}
            {head('Stand', null, 'hidden sm:table-cell')}
            {head('Wo', null)}
            {head('Fortschritt', 'progress')}
            {head('Übrig', 'remaining', 'hidden md:table-cell')}
            {head('Bewertung', 'rating', 'hidden sm:table-cell')}
            {head('Zuletzt', 'recent', 'hidden lg:table-cell')}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, growing.shown).map((item) => {
            const progress = itemProgress(item)
            const cover = shownCovers ? seriesCover(item) : null
            const status = STATUS_OPTIONS.find((option) => option.value === statusOf(item))?.label ?? ''
            const done = caughtUp(seasonsOf(item))
            return (
              <tr
                key={item.id}
                data-pick={item.id}
                data-chosen={chosen.has(item.id) ? '' : undefined}
                onClick={() => onOpen(item.id)}
                className={`cursor-pointer border-b border-line last:border-b-0 hover:bg-panel-mid/60 ${chosen.has(item.id) ? 'bg-panel-mid outline outline-2 -outline-offset-2 outline-ink' : ''}`}
              >
                <td className="max-w-[320px] px-[10px] py-[7px]">
                  <span className="flex min-w-0 items-center gap-[10px]">
                    <span aria-hidden className="relative block w-[26px] shrink-0 overflow-hidden rounded-[5px] bg-panel-mid" style={{ aspectRatio: ratioOf(item.tileFormat) }}>
                      {cover ? <CoverImage src={cover.src} frame={cover.frame} /> : null}
                    </span>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation()
                        onOpen(item.id)
                      }}
                      className="press truncate text-left font-semibold text-ink hover:underline"
                      title={item.title}
                    >
                      {item.title}
                    </button>
                  </span>
                </td>
                <td className="hidden px-[10px] py-[7px] text-prose sm:table-cell">{status}</td>
                <td className="px-[10px] py-[7px] text-prose">
                  <span className="flex items-center gap-[6px] whitespace-nowrap">
                    {done ? <RowMark state="done" /> : null}
                    {standLabel(item)}
                  </span>
                </td>
                <td className="px-[10px] py-[7px]">
                  <span className="flex min-w-[90px] items-center gap-[8px]">
                    <span className="flex-1">
                      <ProgressBar fraction={progress.fraction ?? (progress.watched > 0 ? null : 0)} label={`${item.title}: gesehen`} />
                    </span>
                    <span className="value shrink-0 text-micro text-prose">{progress.total ? `${progress.watched}/${progress.total}` : progress.watched}</span>
                  </span>
                </td>
                <td className="hidden whitespace-nowrap px-[10px] py-[7px] text-prose md:table-cell">{leftLabel(item) ?? '—'}</td>
                <td className="hidden px-[10px] py-[7px] sm:table-cell">{item.rating ? <Stars value={item.rating} size="size-[11px]" /> : <span className="text-muted">—</span>}</td>
                <td className="value hidden whitespace-nowrap px-[10px] py-[7px] text-micro text-prose lg:table-cell">{SHORT_DAY.format(item.lastOpenedAt ?? item.updatedAt)}</td>
              </tr>
            )
          })}
          <MoreRows left={rows.length - growing.shown} columns={7} sentinel={growing.sentinel} />
        </tbody>
      </table>
    </div>
  )
}
