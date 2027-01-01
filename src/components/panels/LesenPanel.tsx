/**
 * „Lesen“: manga, manhwa and comics from a folder on this device — .cbz files
 * or folders of page images, such as the downloads Mihon keeps. Nothing is
 * built in and nothing is fetched: the library is whatever lies in the folder
 * that was chosen, and empty until one is.
 *
 * The folder is read for names; pages are opened one chapter at a time
 * (`lib/manga.ts`). The reader itself is `reader/MangaReader.tsx`.
 */

import { Stays } from '../Stays'
import { EmptyState } from '../PageHead'
import { Loading, PAGE_GLYPHS, ShapeArt } from '../ShapeArt'
import { useActiveProfile, useLesenShown, useLockedCount } from '../../lib/profiles'
import { PinDialog } from '../PinDialog'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { haptic } from '../../lib/haptics'
import { allowed, canPickFolder, type DirectoryHandle } from '../../lib/folder'
import { keepLesenPlace, lastReadIndex, lesenPlace, type LesenPlace } from '../../lib/lesenPlace'
import { soleKey } from '../../lib/titleTwins'
import { coverOf, headCover, travel, travelling } from '../../lib/travel'
import { Glide } from '../Glide'
import { useShelf } from '../../lib/lesenShelf'
import { TwinsLine } from './reader/TwinsLine'
import { buildLibrary, deviceRoot, isFinished, mangaFromFileList, readStands, scanMangaFolder, standKey, markChapters, markMany, progressOf, seriesKey, unreadCount, type Chapter, type MangaRoot, type ReadStand, type Series } from '../../lib/manga'
import { displayName, KIND_LABEL, READ_STATUS_OPTIONS, setManySeriesPrefs, setSeriesPrefs, type SeriesKind, type SeriesPrefs, rememberLesenTitles, reloadSeriesPrefs, statusFor, useSeriesPrefs, type ReadStatus } from '../../lib/mangaSeries'
import { driveRoot, readProblem, reconnectRead, refreshReadStatus, rememberDriveFolder, rememberedDriveFolder, scanDriveFolder, useDriveRead, type DriveFolderChoice } from '../../lib/driveRead'
import { readLastSource, readView, rememberLastSource, rememberMangaFolder, rememberedMangaFolder, saveView, type LibraryFilter, type LibrarySort, type LibraryView } from '../../lib/mangaMemory'
import { ActiveFilter, CompactShelf, MenuItem, MenuPart, MoreMenu, PageHead, ShelfHead, Shelves, StatePills, TagPills, ViewChoice, useFirstScreen } from '../MerkParts'
import { archivedBy, useArchiveRules } from '../../lib/archive'
import { ArchiveRulesPanel } from '../ArchiveRules'
import { comickConnected, pushComickMeta, reloadComickLinks, reportMarked, syncComickLibrary, useComick, watchComickDatabase } from '../../lib/comick'
import { BULK_GLYPHS, BulkChoices, BulkDock, countOf, Pickable, PickButton, starsAction, stateAction, tagAction, useBulkPick, type BulkAction, type BulkDone } from '../BulkEdit'
import type { CoverJob } from '../../lib/coverSources'
import { ProfileSwitch, useProfileAction } from '../Profiles'
import { openSettings } from '../Settings'
import { keepScan, keptScan, sameNames, scanKey } from '../../lib/mangaCache'
import { lesenReady } from '../../lib/sondraDb'
import { SaveLesen, SaveLesenLine } from './reader/SaveLesen'
import { Button, Dialog, Select, TextInput } from '../ui/primitives'
import { ComickAccount } from './reader/ComickTracking'
import { DriveSource } from './reader/DriveSource'
import { MihonImport } from './reader/MihonImport'
import { useSession } from '../../state/store'
import { MangaReader } from './reader/MangaReader'

/** Only for who reads books (1.3.10): fetched with the first one opened. */
const BookReader = later(() => import('./reader/BookReader').then((code) => code.BookReader))
import { BackupTools, ReadingDice, ReadingLog, ReadingNumbers } from './reader/LibraryTools'
import { LesenTable, ReadingCard, SeriesKachel, SeriesPage, SeriesRow, SeriesTile } from './reader/SeriesParts'
import { phoneRoot, problemText, QUELLEN_HERE } from '../../lib/quellen'
import { checkBooks, requestBook, requestMigrate, useBooks, usePendingAddress, type QBook } from '../../lib/quellenLibrary'
import { mihonDriveScan, mihonRootFrom, sendPhoneChaptersToDrive } from '../../lib/mihonDrive'
import { chaptersAdded, noteNewChapters, splitNew, useNewChapters } from '../../lib/newChapters'
import { downloadedIn, NewChaptersDialog } from './reader/NewChapters'
import { connectDrive, driveProblemText, driveReadable, useDrive } from '../../lib/googleDrive'
import { PrivateLine, lockAction } from '../VaultGate'
import { later } from '../../lib/later'
import { onBooks } from '../../lib/openBooks'
import { lesenAsked, OPEN_LESEN_EVENT, OPEN_NEW_EVENT, takeLesen, takeNewChaptersWanted, wantLesen, type OpenLesenRequest } from '../../lib/openPart'

const QuellenLite = later(() => import('./reader/KeptShelf').then((m) => m.QuellenLite))
const TwinsDialog = later(() => import('./reader/Twins').then((m) => m.TwinsDialog))
const ComickLibraryDialog = later(() => import('./reader/ComickLibrary').then((m) => m.ComickLibraryDialog))
/** The sources themselves only exist in the Android app; elsewhere „Quellen“ is what is kept (`QuellenLite`), and this code is never fetched. */
const QuellenView = later(() => import('./reader/QuellenView').then((m) => m.QuellenView))
const CoverRunDialog = later(() => import('../CoverSearch').then((m) => m.CoverRunDialog))
const KeptBooks = later(() => import('./reader/KeptBooks').then((m) => m.KeptBooks))

/**
 * What was read stays read for the session (3.12.2026: „Lesen soll geladen
 * bleiben, wenn du es in einer Session schon mal geladen hast — so ist es auch
 * bei der Merkliste“): the panel is unmounted when another tab opens, and the
 * folder was read again from the start each time it came back. The library and
 * where it came from live here, in the module, until the page is closed (the
 * library opens again, as the Merkliste does, not the series last open); a new folder or „Anderer Ordner“ replaces them.
 */
/** The names of „Sondra/Lesen“ kept for next time (`mangaCache`). */
const MIHON_SCAN = scanKey('drive', 'sondra-lesen')
const kept: { root: MangaRoot | null; source: 'device' | 'drive' | 'phone' | 'mihon' } = { root: null, source: 'device' }

/** Which half of „Lesen“ was open, for the session (the panel unmounts with the tab). */
let keptPart: 'library' | 'quellen' = 'library'

/**
 * In the Android app „Lesen“ has two halves (4.12.2026): the library, and
 * „Quellen“ — extension stores as in Mihon, chapters downloaded onto the phone.
 * Elsewhere it is the library alone.
 */
/** Doubles cleaned away with their chapters (`useShelf.stale`): up to which the folder was read again since. */
let readStale = 0
/** A kept Drive scan from before 1.3.2 has no dates; the fresh one replaces it even with the same names. */
const datedScan = (drive: Record<string, unknown[]> | undefined): boolean => !drive || Object.values(drive).some((entry) => entry.length > 2)

/** „Serie 2“ before „Serie 10“; one of these for all, made for each comparison it was the slowest part of a long library. */
const NAMES = new Intl.Collator('de', { numeric: true, sensitivity: 'base' })

export function LesenPanel() {
  const [part, setPart] = useState<'library' | 'quellen'>(() =>
    lesenAsked() ? 'library' : QUELLEN_HERE && usePendingAddress.getState().url ? 'quellen' : keptPart,
  )
  // Elsewhere „Quellen“ appears once there is something to find in it: titles kept, or Comick to copy from (1.3.17).
  const held = useBooks((state) => state.books.length > 0)
  const withComick = useComick((state) => comickConnected(state.settings))
  const quellen = QUELLEN_HERE || held || withComick
  // A link shared with Sondra (1.2.20) is opened by „Quellen“, whichever half was open.
  const pendingAddress = usePendingAddress((state) => state.url)
  useEffect(() => {
    if (pendingAddress && QUELLEN_HERE) setPart('quellen')
  }, [pendingAddress])
  // A jump from global search opens the library half even if „Quellen“ was active on Android.
  useEffect(() => {
    const onOpen = () => setPart('library')
    window.addEventListener(OPEN_LESEN_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_LESEN_EVENT, onOpen)
  }, [])
  /** Counts up each time „Quellen“ asks the library to show what is on the phone. */
  const [phoneAsk, setPhoneAsk] = useState(0)
  useEffect(() => {
    keptPart = part
  }, [part])
  // A series of the library, opened from a kept title of the same name: by the way the search over everything takes.
  const openSeries = (title: string) => {
    wantLesen({ title })
    setPart('library')
  }
  return (
    <div className="flex flex-col gap-[24px]">
      {quellen ? <nav aria-label="Lesen: Ansicht" data-lesen-switch className="-mb-[4px] flex flex-wrap gap-[6px]">
        {(
          [
            ['library', 'Bibliothek'],
            ['quellen', 'Quellen'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-current={part === id ? 'page' : undefined}
            onClick={() => setPart(id)}
            className={`press inline-flex items-center rounded-pill px-[14px] py-[7px] text-small transition-colors duration-[var(--dur-fast)] ${
              part === id ? 'bg-ink font-semibold text-on-ink' : 'bg-panel-soft font-medium text-prose ring-1 ring-inset ring-line hover:bg-panel-mid hover:text-ink'
            }`}
          >
            {label}
          </button>
        ))}
      </nav> : null}
      {part === 'library' || !quellen ? (
        <LesenLibrary
          phoneAsk={phoneAsk}
          onQuellen={() => setPart('quellen')}
          onBook={!QUELLEN_HERE ? undefined : (book) => {
            // A kept title from „Quellen“: its page there, read from the source.
            requestBook(book)
            setPart('quellen')
          }}
          onMigrate={!QUELLEN_HERE ? undefined : (series, stands) => {
            // „Migrieren …“ on a series: Quellen opens with a search for it, and what was read goes along by number.
            requestMigrate({
              title: series.title,
              readNumbers: series.chapters.filter((chapter) => chapter.number !== null && isFinished(stands[standKey(series.title, chapter.title)])).map((chapter) => chapter.number as number),
            })
            setPart('quellen')
          }}
        />
      ) : QUELLEN_HERE ? (
        <QuellenView waiting={<Loading className="py-[8px]">Quellen werden geladen …</Loading>} onLibrary={() => (setPhoneAsk((n) => n + 1), setPart('library'))} onSeries={openSeries} />
      ) : (
        <QuellenLite waiting={<Loading className="py-[8px]">Gemerktes wird geladen …</Loading>} onLibrary={openSeries} />
      )}
    </div>
  )
}

function LesenLibrary({
  phoneAsk = 0,
  onMigrate,
  onBook,
  onQuellen,
}: {
  phoneAsk?: number
  onMigrate?: (series: Series, stands: Record<string, ReadStand>) => void
  /** Android app (1.2.20): titles kept in „Quellen“ stand in the library too; a tap opens them there. */
  onBook?: (book: QBook) => void
  /** Shows „Quellen“, where what was copied from Comick stands. */
  onQuellen?: () => void
}) {
  const [root, setRoot] = useState<MangaRoot | null>(() => kept.root)
  /** Where the library was read from: this device or Drive. */
  const [source, setSource] = useState<'device' | 'drive' | 'phone' | 'mihon'>(() => kept.source)
  const [busy, setBusy] = useState<string | null>(null)
  /** Shown from the names of last time; the place is being read again behind it. */
  const [refreshing, setRefreshing] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [remembered, setRemembered] = useState<DirectoryHandle | null>(null)
  const [query, setQuery] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [pendingOpen, setPendingOpen] = useState<OpenLesenRequest | null>(lesenAsked)
  useEffect(() => {
    kept.root = root
    kept.source = source
  }, [root, source])
  const [reading, setReading] = useState<{
    series: Series
    start: number
    startPage?: number
  } | null>(null)
  const [stands, setStands] = useState(readStands)

  // Where „Lesen“ was left (1.3.3: „genau an der Stelle, wo man aufgehört hat“): the series, the reader, the scroll —
  // back once the library stands. Until then nothing here is written over it.
  const restoring = useRef<LesenPlace | null>(pendingOpen ? null : lesenPlace())
  const restoredOpen = useRef(false)
  const openRef = useRef<string | null>(null)
  const readingOpen = useRef(false)
  const [view, setView] = useState(readView)
  /** Opening the folder from last time: until that is settled the empty page would flash. */
  const [starting, setStarting] = useState(true)
  const prefsMap = useSeriesPrefs((state) => state.map)
  const comickOn = useComick((state) => comickConnected(state.settings) && state.settings.autoAdd)
  const comickLinked = useComick((state) => comickConnected(state.settings))
  const comickSync = useComick((state) => state.sync)
  const [dialog, setDialog] = useState<'drive' | 'mihon' | 'comick' | 'log' | 'stats' | 'dice' | 'backup' | 'pin' | 'new' | 'archive' | 'copy' | 'twins' | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const changeView = (next: Partial<LibraryView>) => {
    const merged = { ...view, ...next }
    setView(merged)
    saveView(merged)
  }

  useEffect(() => {
    void rememberedMangaFolder().then(setRemembered)
  }, [])
  // Kept in step with Google Drive (when it is linked and switched on): a round now, and after each change.
  useEffect(() => {
    let stop = () => undefined as void
    let off = () => undefined as void
    let live = true
    void (async () => {
      const [{ lookForLesen, onLesenApplied }, { driveIo }] = await Promise.all([import('../../lib/lesenDrive'), import('../../lib/lesenDriveIo')])
      await lesenReady().catch(() => [])
      if (!live) return
      off = onLesenApplied(() => {
        reloadSeriesPrefs()
        reloadComickLinks()
        setStands(readStands())
        setView(readView())
      })
      stop = lookForLesen(driveIo)
    })()
    return () => {
      live = false
      stop()
      off()
    }
  }, [])
  // A run of the Comick sync may have taken chapters over: the places have moved.
  useEffect(() => {
    if (!comickSync.running && comickSync.pulled > 0) setStands(readStands())
  }, [comickSync.running, comickSync.pulled])
  // After reading, the places have moved.
  useEffect(() => {
    if (!reading) setStands(readStands())
  }, [reading])

  const fullLibrary = useMemo(() => (root ? buildLibrary(root.paths, root.name) : null), [root])
  // What the profile in use shows (1.3.2): a series it hides is not there for anything on this page.
  const profile = useActiveProfile()
  const lesenShows = useLesenShown()
  const lockedKeys = useMemo(() => (fullLibrary?.series ?? []).map((series) => seriesKey(series.title)), [fullLibrary])
  const lockedCount = useLockedCount('lesen', lockedKeys)
  const library = useMemo(
    () => (fullLibrary ? { ...fullLibrary, series: fullLibrary.series.filter((series) => lesenShows(seriesKey(series.title))) } : fullLibrary),
    [fullLibrary, lesenShows],
  )
  const shelfNames = useMemo(() => new Set((fullLibrary?.series ?? []).map((series) => soleKey(series.title))), [fullLibrary])
  // What is open here, for „Doppelte aufräumen“ wherever it is opened.
  useEffect(() => {
    useShelf.setState({ shelf: root && fullLibrary ? { root, series: fullLibrary.series, place: source } : null })
  }, [root, fullLibrary, source])
  // The stands of another profile: read again when the profile changes.
  useEffect(() => {
    setStands(readStands())
  }, [profile.id, profile.lesen.state])
  // The names of the series, for the gallery's „Als Cover verwenden“ (the library is not loaded there).
  useEffect(() => {
    if (library && library.series.length > 0) rememberLesenTitles(library.series.map((series) => series.title))
  }, [library])

  // Every read (and „Anderer Ordner“) takes a new number; a read that finishes after a newer one began
  // leaves the library alone — otherwise a slow re-read behind the cached names brought the old folder
  // back after „Anderer Ordner“ was pressed.
  const readGen = useRef(0)
  const current = (gen: number) => gen === readGen.current

  // The names of last time stand at once (`mangaCache`); the place is read again behind them, and the
  // library changes only when that finds other files (4.12.2026: „braucht immer seine Zeit“).
  const read = async (handle: DirectoryHandle) => {
    const gen = ++readGen.current
    setProblem(null)
    try {
      if (!(await allowed(handle, 'read', true))) {
        setProblem('Ohne Erlaubnis kann Sondra den Ordner nicht lesen.')
        return
      }
      const key = scanKey('device', handle.name)
      const cached = await keptScan(key)
      if (!current(gen)) return
      if (cached && cached.paths.length > 0) {
        setRoot(deviceRoot(handle, cached.paths, cached.truncated))
        setSource('device')
        setOpenId(null)
        setRefreshing(true)
      } else setBusy('Liest den Ordner …')
      rememberLastSource('device')
      void rememberMangaFolder(handle)
      setRemembered(handle)
      if (cached && cached.paths.length > 0 && !useNewChapters.getState().settings.onOpen) return
      const scanned = await scanMangaFolder(handle, {
        onProgress: cached ? undefined : (names) => setBusy(`Liest den Ordner … ${names.toLocaleString('de-DE')} Dateien`),
      })
      keepScan(key, { paths: scanned.paths, truncated: scanned.truncated })
      noteNewChapters(chaptersAdded(cached?.paths ?? [], scanned.paths, scanned.name))
      if (current(gen) && (!cached || !sameNames(cached.paths, scanned.paths))) {
        setRoot(scanned)
        setSource('device')
        if (!cached) setOpenId(null)
      }
    } catch (failure) {
      setProblem(failure instanceof DOMException && failure.name === 'AbortError' ? null : 'Der Ordner liess sich nicht lesen.')
    } finally {
      setBusy(null)
      setRefreshing(false)
    }
  }

  const readDrive = async (folder: DriveFolderChoice) => {
    const gen = ++readGen.current
    setProblem(null)
    const key = scanKey('drive', folder.id)
    try {
      const cached = await keptScan(key)
      if (!current(gen)) return
      if (cached?.drive && cached.paths.length > 0) {
        const files = new Map(Object.entries(cached.drive).map(([path, [id, size, modified]]) => [path, { id, size, modified }]))
        setRoot(driveRoot(folder, files, cached.truncated))
        setSource('drive')
        setOpenId(null)
        setRefreshing(true)
      } else setBusy('Liest den Ordner in Drive …')
      rememberLastSource('drive')
      rememberDriveFolder(folder)
      if (cached?.drive && cached.paths.length > 0 && !useNewChapters.getState().settings.onOpen) return
      const scanned = await scanDriveFolder(folder, {
        onProgress: cached ? undefined : (names) => setBusy(`Liest den Ordner in Drive … ${names.toLocaleString('de-DE')} Dateien`),
      })
      keepScan(key, { paths: scanned.paths, truncated: scanned.truncated, drive: scanned.driveIds })
      noteNewChapters(chaptersAdded(cached?.paths ?? [], scanned.paths, scanned.name))
      if (current(gen) && (!cached?.drive || !sameNames(cached.paths, scanned.paths) || !datedScan(cached.drive))) {
        setRoot(scanned)
        setSource('drive')
        if (!cached?.drive) setOpenId(null)
      }
    } catch (failure) {
      setProblem(failure instanceof DOMException && failure.name === 'AbortError' ? null : readProblem(failure))
    } finally {
      setBusy(null)
      setRefreshing(false)
    }
  }

  /** What Sondra downloaded onto this phone through „Quellen“ (Android app only). */
  const readPhone = async () => {
    const gen = ++readGen.current
    setProblem(null)
    setBusy('Liest, was auf dem Handy liegt …')
    try {
      const phone = await phoneRoot()
      if (!current(gen)) return
      setRoot(phone)
      // Chapters finished while „Quellen“ was closed reach Drive now (when it is linked and switched on).
      void sendPhoneChaptersToDrive().catch(() => undefined)
      setSource('phone')
      setOpenId(null)
      rememberLastSource('phone')
    } catch (failure) {
      setProblem(problemText(failure))
    } finally {
      setBusy(null)
    }
  }
  /**
   * „Sondra/Lesen“ in Drive: what the Android app downloaded, with Sondra's own Drive sign-in. The names of
   * last time stand at once, „Sondra/Lesen“ is read behind them and only what is new is added (1.3.1).
   */
  const readMihon = async (fromClick = true) => {
    const gen = ++readGen.current
    setProblem(null)
    // The sign-in of the header („Drive anmelden“), from this click — the popup has to open within it.
    if (!driveReadable() && !(fromClick && (await connectDrive()))) {
      if (fromClick) setProblem('Melden Sie sich bei Google Drive an (oben „Drive anmelden“), dann liest Sondra „Sondra/Lesen“ — den Ordner, den die App dort anlegt.')
      return
    }
    const cached = await keptScan(MIHON_SCAN).catch(() => undefined)
    if (!current(gen)) return
    const fromCache = Boolean(cached?.drive && cached.paths.length > 0)
    if (cached?.drive && fromCache) {
      const files = new Map(Object.entries(cached.drive).map(([path, [id, size, modified]]) => [path, { id, size, modified }]))
      setRoot(mihonRootFrom(files, cached.truncated))
      setSource('mihon')
      setOpenId(null)
      if (!useNewChapters.getState().settings.onOpen) return void rememberLastSource('mihon')
      setRefreshing(true)
    } else setBusy('Liest „Sondra/Lesen“ in Drive …')
    rememberLastSource('mihon')
    try {
      const scan = await mihonDriveScan(fromCache ? undefined : (names) => setBusy(`Liest „Sondra/Lesen“ in Drive … ${names.toLocaleString('de-DE')} Dateien`))
      keepScan(MIHON_SCAN, { paths: scan.root.paths, truncated: scan.root.truncated, drive: scan.ids })
      noteNewChapters(chaptersAdded(cached?.paths ?? [], scan.root.paths, scan.root.name))
      if (current(gen) && (!fromCache || !sameNames(cached!.paths, scan.root.paths) || !datedScan(cached!.drive))) {
        setRoot(scan.root)
        setSource('mihon')
        if (!fromCache) setOpenId(null)
      }
    } catch (failure) {
      setProblem(readProblem(failure))
    } finally {
      setBusy(null)
      setRefreshing(false)
    }
  }

  /**
   * „Aktualisieren“ / „Neue Kapitel suchen“ (1.3.1): the place is read again while the library stays as it is —
   * one can go on browsing —, and only what came in is added (and noted in „Neue Kapitel“).
   */
  const [refreshNote, setRefreshNote] = useState<string | null>(null)
  const refresh = async () => {
    if (!root || refreshing || busy) return
    setProblem(null)
    setRefreshNote(null)
    setRefreshing(true)
    const gen = readGen.current
    const before = root.paths
    // In the app the kept titles of „Quellen“ are asked as well (behind, they take longer).
    if (QUELLEN_HERE && useNewChapters.getState().settings.sources) void checkBooks().catch(() => undefined)
    try {
      let next: MangaRoot | null = null
      if (source === 'mihon') {
        if (!driveReadable() && !(await connectDrive())) throw new Error('Melden Sie sich bei Google Drive an, dann sucht Sondra in „Sondra/Lesen“.')
        const scan = await mihonDriveScan()
        keepScan(MIHON_SCAN, { paths: scan.root.paths, truncated: scan.root.truncated, drive: scan.ids })
        next = scan.root
      } else if (source === 'drive') {
        const folder = rememberedDriveFolder()
        if (folder) {
          const scanned = await scanDriveFolder(folder)
          keepScan(scanKey('drive', folder.id), { paths: scanned.paths, truncated: scanned.truncated, drive: scanned.driveIds })
          next = scanned
        }
      } else if (source === 'phone') {
        next = await phoneRoot()
      } else if (remembered && root.id === `device:${remembered.name}` && (await allowed(remembered, 'read', true))) {
        const scanned = await scanMangaFolder(remembered)
        keepScan(scanKey('device', remembered.name), { paths: scanned.paths, truncated: scanned.truncated })
        next = scanned
      }
      if (!next) {
        setRefreshNote('Diesen Ordner kann Sondra nicht neu lesen — wählen Sie ihn noch einmal.')
        return
      }
      if (!current(gen)) return
      const fresh = noteNewChapters(chaptersAdded(before, next.paths, next.name))
      if (!sameNames(before, next.paths)) setRoot(next)
      setRefreshNote(fresh > 0 ? `${fresh} neue ${fresh === 1 ? 'Kapitel' : 'Kapitel'} gefunden.` : 'Nichts Neues — alles ist auf dem Stand.')
      if (fresh > 0) haptic('success')
    } catch (failure) {
      setProblem(source === 'drive' ? readProblem(failure) : driveProblemText(failure))
    } finally {
      setRefreshing(false)
    }
  }
  const stale = useShelf((state) => state.stale)
  useEffect(() => {
    if (stale === readStale || !root || refreshing || busy) return
    readStale = stale
    void refresh()
    // `refresh` is this render's; once per change is all this does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stale, root, refreshing, busy])
  useEffect(() => {
    if (!refreshNote) return undefined
    const timer = window.setTimeout(() => setRefreshNote(null), 8000)
    return () => window.clearTimeout(timer)
  }, [refreshNote])

  useEffect(() => {
    if (phoneAsk > 0) void readPhone()
    // Only when „Quellen“ asks again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phoneAsk])

  const choose = async () => {
    if (!canPickFolder) return picker.current?.click()
    try {
      const handle = await (
        window as unknown as {
          showDirectoryPicker: (options: { id: string; mode: 'read' }) => Promise<DirectoryHandle>
        }
      ).showDirectoryPicker({ id: 'sondra-lesen', mode: 'read' })
      await read(handle)
    } catch (failure) {
      if (!(failure instanceof DOMException && failure.name === 'AbortError')) setProblem('Der Ordner liess sich nicht öffnen.')
    }
  }

  const files = useRef<HTMLInputElement>(null)
  /** Files opened by themselves, one book for example: a single series goes straight to its page. */
  const direct = useRef(false)
  const fromList = (list: ArrayLike<File> | null, single = false) => {
    if (!list || list.length === 0) return
    direct.current = single
    readGen.current++
    setProblem(null)
    setRoot(mangaFromFileList(list))
    setSource('device')
    setOpenId(null)
  }

  // An .epub dropped on Sondra, or opened with it, lands here.
  useEffect(() => onBooks((books) => fromList(books, true)), [])
  useEffect(() => {
    if (!direct.current || !library || !root?.id?.startsWith('list:')) return
    direct.current = false
    if (library.series.length === 1) setOpenId(library.series[0].id)
  }, [library, root])

  // Signed in at Comick: the library is matched there and entered, in the background, whenever it is read.
  useEffect(() => {
    if (!library || !comickOn) return
    // The shared database first (1.3.10): Comick is asked and told with what every device has read, not only this one.
    void (async () => {
      const [{ syncLesen }, { driveIo }] = await Promise.all([import('../../lib/lesenDrive'), import('../../lib/lesenDriveIo')])
      await Promise.race([syncLesen(driveIo), new Promise((done) => window.setTimeout(done, 15_000))]).catch(() => undefined)
      watchComickDatabase()
      await syncComickLibrary(library.series, readStands())
    })()
  }, [library, comickOn])

  // Once a folder has been chosen, the page opens it by itself every time: Drive when that was the last
  // source and its sign-in holds (the app, or a lasting one), a folder on this device when the browser
  // still holds its permission. Where the browser asks again (after a restart), one click does it —
  // a permission can only be requested from a click.
  const autoTried = useRef(false)
  useEffect(() => {
    if (autoTried.current) return
    autoTried.current = true
    void (async () => {
      try {
        // What was kept beyond localStorage (IndexedDB, the app's file) comes first: the places, stars and covers, and the source to open.
        const changed = await lesenReady().catch(() => [] as string[])
        if (changed.length > 0) {
          reloadSeriesPrefs()
          reloadComickLinks()
          setStands(readStands())
          setView(readView())
        }
        const handle = await rememberedMangaFolder()
        setRemembered(handle)
        // Already read in this session: shown as it was, not read again.
        if (kept.root) return
        const last = readLastSource()
        if (QUELLEN_HERE && last === 'phone') return void (await readPhone())
        // „Sondra/Lesen“ in Drive is where „Lesen“ reads by itself (1.3.1: „automatisch immer von Google Drive
        // Sondra/Lesen“) — unless another place was chosen on purpose and can still be read. A folder on this
        // device that is remembered without a source (kept before the source was) counts as chosen.
        if ((last === 'mihon' || (last === null && handle === null)) && driveReadable()) return void (await readMihon(false))
        const folder = rememberedDriveFolder()
        const wantsDrive = folder !== null && (last === 'drive' || handle === null)
        if (wantsDrive && folder) {
          await refreshReadStatus()
          if (useDriveRead.getState().linked && (await reconnectRead())) return void (await readDrive(folder))
        }
        if (handle && last !== 'drive' && (await allowed(handle, 'read', false))) return void (await read(handle))
        if (driveReadable()) await readMihon(false)
      } finally {
        setStarting(false)
      }
    })()
    // Once, when the page opens; `read` and `readDrive` are this render's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Drive's hour renewed after the page opened (the website asks Google quietly): „Sondra/Lesen“ then.
  const driveConnected = useDrive((state) => state.connected)
  useEffect(() => {
    if (starting || root || busy || !driveConnected || !driveReadable()) return
    const last = readLastSource()
    if (last === null || last === 'mihon') void readMihon(false)
    // Only when Drive comes (back) — not on every change of what is shown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driveConnected, starting])

  const opened = library?.series.find((series) => series.id === openId) ?? null

  // „Neue Kapitel“ asked for from outside: the widget of the Android app, an address `#lesen/neu`.
  useEffect(() => {
    const take = () => {
      if (takeNewChaptersWanted()) setDialog('new')
    }
    take()
    window.addEventListener(OPEN_NEW_EVENT, take)
    return () => window.removeEventListener(OPEN_NEW_EVENT, take)
  }, [])

  // A series asked for from elsewhere (`lib/openPart.ts`), before this was mounted or while it is.
  useEffect(() => {
    const queued = takeLesen()
    if (queued) {
      restoring.current = null
      setPendingOpen((current) => current ?? queued)
    }
    const onOpenEvent = () => {
      const next = takeLesen()
      if (!next) return
      restoring.current = null
      setPendingOpen(next)
    }
    window.addEventListener(OPEN_LESEN_EVENT, onOpenEvent)
    return () => window.removeEventListener(OPEN_LESEN_EVENT, onOpenEvent)
  }, [])
  useEffect(() => {
    if (!library) return
    const target = pendingOpen ?? takeLesen()
    if (!target) return
    const match =
      (target.seriesId ? library.series.find((series) => series.id === target.seriesId) : undefined) ??
      (target.title ? library.series.find((series) => seriesKey(series.title) === seriesKey(target.title!)) : undefined) ??
      (target.title ? library.series.find((series) => seriesKey(displayName(series.title, prefsMap[seriesKey(series.title)] ?? {})) === seriesKey(target.title!)) : undefined) ??
      (target.seriesId ? library.series.find((series) => seriesKey(series.title) === seriesKey(target.seriesId!)) : undefined)
    if (match) {
      setPendingOpen(null)
      setReading(null)
      setDialog(null)
      setOpenId(match.id)
    } else if (!refreshing) {
      setPendingOpen(null)
    }
  }, [library, pendingOpen, prefsMap, refreshing])

  // Before the first paint of the library: it must not flash before the series that was open comes back.
  useLayoutEffect(() => {
    const want = restoring.current
    if (!want || !library) return
    restoring.current = null
    const find = (id: string | null) => (id ? library.series.find((series) => series.id === id) : undefined)
    const series = find(want.openId)
    const read = find(want.reading)
    if (series) {
      restoredOpen.current = true
      setOpenId(series.id)
    }
    if (read) setReading({ series: read, start: lastReadIndex(read.chapters, (title) => stands[standKey(read.title, title)]?.at ?? 0) })
    const y = series ? want.seriesScroll : want.libraryScroll
    if (y > 0) requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo({ top: y })))
    // Once, when the library first stands.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library])
  // A series opened by hand starts at its top; back in the library, the library is where it was.
  useEffect(() => {
    const before = openRef.current
    openRef.current = openId
    if (restoring.current || before === openId) return
    if (restoredOpen.current) {
      restoredOpen.current = false
      return
    }
    if (openId) {
      keepLesenPlace({ openId, seriesScroll: 0 }, true)
      window.scrollTo({ top: 0 })
    } else {
      const y = lesenPlace().libraryScroll
      keepLesenPlace({ openId: null }, true)
      if (travelling()) window.scrollTo({ top: y })
      requestAnimationFrame(() => window.scrollTo({ top: y }))
    }
  }, [openId])
  /** The cover one touched grows into the head of its page. */
  const openByHand = (id: string) => travel(coverOf(id), () => setOpenId(id), headCover)
  useEffect(() => {
    readingOpen.current = reading !== null
    if (!restoring.current) keepLesenPlace({ reading: reading?.series.id ?? null }, true)
  }, [reading])
  useEffect(() => {
    const onScroll = () => {
      if (restoring.current || readingOpen.current) return
      keepLesenPlace(openRef.current ? { seriesScroll: window.scrollY } : { libraryScroll: window.scrollY })
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      keepLesenPlace({}, true)
    }
  }, [])
  const needle = query.trim().toLowerCase()
  const lastAt = (series: Series) => progressOf(series, stands).lastAt
  const named = (series: Series) => displayName(series.title, prefsMap[seriesKey(series.title)] ?? {})
  const prefsOf = (series: Series) => prefsMap[seriesKey(series.title)] ?? {}
  /** Where a series stands: what was set for it, else what its reading says. */
  const stateOf = (series: Series): ReadStatus =>
    statusFor(
      prefsOf(series),
      unreadCount(series, stands),
      series.chapters.length,
      progressOf(series, stands).begun,
    )
  const ordered = (list: Series[]) =>
    [...list].sort((a, b) => {
      const byName = () => NAMES.compare(named(a), named(b))
      if (view.sort === 'name') return byName()
      if (view.sort === 'unread') return unreadCount(b, stands) - unreadCount(a, stands) || byName()
      if (view.sort === 'rating') return (prefsOf(b).rating ?? 0) - (prefsOf(a).rating ?? 0) || byName()
      // Last read first, then the ones never read by name.
      return lastAt(b) - lastAt(a) || byName()
    })
  const shelfAll = library ? library.series : []
  // 1.3.3: the archive — by hand or by the rules of this device; it stands only under „Archiv“.
  const archiveRules = useArchiveRules((state) => state.lesen)
  const archivedOf = (series: Series) => archivedBy({ status: stateOf(series), activity: Math.max(lastAt(series), prefsOf(series).updatedAt ?? 0), mark: prefsOf(series).archive }, archiveRules)
  const archivedIds = new Set(shelfAll.filter((series) => archivedOf(series)).map((series) => series.id))
  const all = shelfAll
  const sift = (list: Series[]) =>
    list
      .filter((series) => !needle || `${named(series)} ${series.title} ${series.source} ${(prefsOf(series).tags ?? []).join(' ')}`.toLowerCase().includes(needle))
      .filter((series) => !view.onlyUnread || unreadCount(series, stands) > 0)
      .filter((series) => !view.tag || (prefsOf(series).tags ?? []).includes(view.tag))
  const onShelf = sift(all.filter((series) => !archivedIds.has(series.id)))
  const tags = [...new Set(all.flatMap((series) => prefsOf(series).tags ?? []))].sort((a, b) => a.localeCompare(b, 'de'))
  const matching = view.filter === 'archive' ? sift(all.filter((series) => archivedIds.has(series.id))) : onShelf
  const counts = Object.fromEntries([['all', onShelf.length], ['archive', archivedIds.size], ...READ_STATUS_OPTIONS.map((option) => [option.value, onShelf.filter((series) => stateOf(series) === option.value).length])]) as Record<
    LibraryFilter,
    number
  >
  const groups = READ_STATUS_OPTIONS.map((group) => ({
    ...group,
    entries: ordered(matching.filter((series) => stateOf(series) === group.value && (view.filter === 'all' || view.filter === 'archive' || view.filter === group.value))),
  })).filter((group) => group.entries.length > 0)
  // Many at once (`BulkEdit`): the ids as they stand on the page.
  // The table is one list across the groups, in the order of its column heads (1.3.4).
  const [reversed, setReversed] = useState(false)
  const tableRows = view.layout === 'tabelle' ? (() => {
    const sorted = ordered(groups.flatMap((group) => group.entries))
    return reversed ? sorted.reverse() : sorted
  })() : []
  const sortTable = (sort: LibrarySort) => {
    if (sort === view.sort) setReversed((was) => !was)
    else {
      changeView({ sort })
      setReversed(false)
    }
  }
  const order = view.layout === 'tabelle' ? tableRows.map((series) => series.id) : groups.flatMap((group) => group.entries.map((series) => series.id))
  // Back to a place further down: the list has to reach there.
  const [further] = useState(() => (restoring.current?.libraryScroll ?? 0) > 0)
  const drawn = useFirstScreen(groups, further)
  const pick = useBulkPick(openId || reading ? [] : order)
  const chosenSeries = all.filter((series) => pick.chosen.has(series.id))
  const chosenTags = [...new Set(chosenSeries.flatMap((series) => prefsOf(series).tags ?? []))].sort((a, b) => a.localeCompare(b, 'de'))
  const [covering, setCovering] = useState<CoverJob[] | null>(null)
  const [coversDone, setCoversDone] = useState<BulkDone | null>(null)
  /** A series as „Cover holen …“ takes it: a cover beside its chapters is not one of its own. */
  const coverJobOf = (series: Series): CoverJob => ({
    id: series.id,
    subject: { of: 'lesen', title: series.title, name: prefsOf(series).name, kind: prefsOf(series).kind },
    before: prefsOf(series).cover,
    frame: prefsOf(series).coverFrame,
    put: (cover, coverFrame) => setSeriesPrefs(series.title, { cover, coverFrame }),
  })
  /** Changes what is chosen and says so; the way back sets the changed fields as they were. `comick`: state and stars go there too. */
  const changeChosen = (change: (prefs: SeriesPrefs) => Partial<SeriesPrefs> | null, said: (count: string) => string, comick = false): BulkDone => {
    const back = new Map<string, Partial<SeriesPrefs>>()
    const picked = chosenSeries
    // State and stars go to Comick through its own queue (55 a minute).
    const tell = () => {
      if (comick) for (const series of picked) if (back.has(series.title)) pushComickMeta(series, readStands())
    }
    setManySeriesPrefs(
      picked.map((series) => series.title),
      (prefs, title) => {
        const patch = change(prefs)
        if (patch) back.set(title, Object.fromEntries(Object.keys(patch).map((key) => [key, prefs[key as keyof SeriesPrefs]])) as Partial<SeriesPrefs>)
        return patch
      },
    )
    tell()
    if (back.size === 0) return { said: 'Daran war nichts zu ändern.' }
    return {
      said: said(countOf(back.size, 'Eine Serie', 'Serien')),
      undo: () => {
        setManySeriesPrefs([...back.keys()], (_prefs, title) => back.get(title) ?? null)
        tell()
      },
    }
  }
  const profileAction = useProfileAction(
    'lesen',
    chosenSeries.map((series) => seriesKey(series.title)),
  )
  const fromArchive = view.filter === 'archive'
  const bulkActions: BulkAction[] = [
    stateAction<ReadStatus | '-'>([...READ_STATUS_OPTIONS, { value: '-', label: 'Sondra raten lassen' }], (status, label) =>
      changeChosen(
        (prefs) => {
          const next = status === '-' ? undefined : status
          return prefs.status === next ? null : { status: next }
        },
        (count) => (status === '-' ? `${count}: Sondra rät den Stand.` : `${count}: ${label}.`),
        true,
      ),
    ),
    starsAction((stars) => changeChosen(() => ({ rating: stars || undefined }), (count) => (stars ? `${count}: ${stars === 1 ? 'ein Stern' : `${stars} Sterne`}.` : `${count} ohne Bewertung.`), true)),
    {
      id: 'read',
      label: 'Gelesen',
      title: 'Kapitel als gelesen markieren',
      glyph: BULK_GLYPHS.seen,
      panel: (done) => (
        <BulkChoices
          options={[
            { value: 'read', label: 'Alle Kapitel gelesen' },
            { value: 'unread', label: 'Alle Kapitel ungelesen' },
          ]}
          onPick={(value) => {
            const read = value === 'read'
            const marked = markMany(chosenSeries, read)
            if (read) chosenSeries.forEach(reportMarked)
            setStands(readStands())
            done({
              said: marked.count === 0 ? 'Daran war nichts zu ändern.' : `${countOf(marked.count, 'Ein Kapitel', 'Kapitel')} als ${read ? 'gelesen' : 'ungelesen'} markiert.`,
              undo: marked.count === 0 ? undefined : () => (marked.undo(), setStands(readStands())),
            })
          }}
        />
      ),
    },
    tagAction({
      have: chosenTags,
      known: tags,
      onTag: (tag, on) =>
        changeChosen(
          (prefs) => {
            const have = prefs.tags ?? []
            const has = have.some((entry) => entry.toLowerCase() === tag.toLowerCase())
            if (on === has) return null
            return { tags: on ? [...have, tag] : have.filter((entry) => entry.toLowerCase() !== tag.toLowerCase()) }
          },
          (count) => `${count} ${on ? 'mit' : 'ohne'} #${tag}.`,
        ),
    }),
    { id: 'cover', label: 'Cover', title: 'Cover holen …', glyph: BULK_GLYPHS.cover, run: () => setCovering(chosenSeries.map(coverJobOf)) },
    {
      id: 'kind',
      label: 'Art',
      title: 'Art setzen',
      glyph: BULK_GLYPHS.kind,
      panel: (done) => (
        <div className="flex flex-col gap-[12px]">
          <p className="m-0 max-w-[62ch] text-small text-prose">Die Art sagt, wie eine Serie gelesen wird: Manga von rechts, Manhwa als Streifen, Comic von links.</p>
          <BulkChoices
            options={(Object.keys(KIND_LABEL) as SeriesKind[]).map((kind) => ({ value: kind, label: KIND_LABEL[kind] }))}
            onPick={(kind) => done(changeChosen((prefs) => (prefs.kind === kind ? null : { kind }), (count) => `${count}: ${KIND_LABEL[kind]}.`))}
          />
        </div>
      ),
    },
    {
      id: 'archive',
      label: fromArchive ? 'Zurückholen' : 'Archiv',
      title: fromArchive ? 'Aus dem Archiv holen' : 'Archivieren',
      glyph: BULK_GLYPHS.archive,
      run: () => changeChosen(() => ({ archive: { state: fromArchive ? 'out' : 'in', at: Date.now() } }), (count) => `${count} ${fromArchive ? 'aus dem Archiv geholt' : 'archiviert'}.`),
    },
    ...(comickLinked
      ? [
          {
            id: 'comick',
            label: 'Comick',
            title: 'Mit Comick abgleichen',
            glyph: BULK_GLYPHS.sync,
            run: () => {
              void syncComickLibrary(chosenSeries, readStands(), { force: true }).then(() => setStands(readStands()))
              return { said: `${countOf(chosenSeries.length, 'Eine Serie wird', 'Serien werden')} mit Comick abgeglichen — wie es steht, sagt „Comick …“ unter „Mehr“.` }
            },
          },
        ]
      : []),
    lockAction((locked) => changeChosen(() => ({ locked: locked || undefined }), (count) => `${count} ${locked ? 'einzeln gesperrt' : 'nicht mehr einzeln gesperrt'}.`)),
    ...(profileAction ? [profileAction] : []),
  ]
  const chaptersRead = all.reduce((sum, series) => sum + (series.chapters.length - unreadCount(series, stands)), 0)
  const unreadTotal = all.reduce((sum, series) => sum + unreadCount(series, stands), 0)
  // „Neue Kapitel“: what is still unread of the list, for series that count (`onlyFollowed`).
  const newList = useNewChapters((state) => state.list)
  const onlyFollowed = useNewChapters((state) => state.settings.onlyFollowed)
  const seriesByKey = new Map(all.map((series) => [seriesKey(series.title), series]))
  const newShown = newList.filter((entry) => {
    if (!lesenShows(seriesKey(entry.series))) return false
    if (!onlyFollowed) return true
    const series = seriesByKey.get(seriesKey(entry.series))
    return !series || (stateOf(series) !== 'done' && stateOf(series) !== 'dropped')
  })
  // The count is what came out this week and is neither read nor downloaded nor seen (1.3.4); what was
  // downloaded is „neu geladen“ and only says so in a quieter mark.
  const downloaded = useMemo(() => downloadedIn(all), [all])
  const newSplit = splitNew(newShown, stands, downloaded)
  const newUnread = newSplit.fresh.filter((entry) => !entry.seen).length
  const newLoaded = newSplit.loaded.filter((entry) => !entry.seen).length
  const markNext = (series: Series, chapter: Chapter) => {
    haptic('tick')
    markChapters(series, [chapter], true)
    reportMarked(series)
    setStands(readStands())
  }
  const tile = (series: Series, dense: boolean) =>
    root ? (
      <Pickable key={series.id} id={series.id} chosen={pick.chosen.has(series.id)}>
        <SeriesTile root={root} series={series} stands={stands} dense={dense} onOpen={() => openByHand(series.id)} onMark={(chapter) => markNext(series, chapter)} />
      </Pickable>
    ) : null
  const choosing = !root && !busy && !starting
  /** Sondra's own Drive sign-in (`drive.file`): enough for „Sondra/Lesen“. */
  // Sondra's own Drive (the sign-in of the header) can be offered wherever Drive is set up; the click signs in.
  const driveOn = useDrive((state) => state.configured)
  /** The reading sign-in for any folder in Drive: on the page only where it is set up; „Mehr“ always has it (and the field for an own client id). */
  const readConfigured = useDriveRead((state) => state.configured)

  const folderButtons = (
    <>
      <Button size="sm" variant={root ? 'quiet' : undefined} disabled={busy !== null} onClick={() => (source === 'device' ? void choose() : (readGen.current++, setRoot(null)))}>
        {root ? 'Anderer Ordner' : 'Ordner wählen'}
      </Button>
    </>
  )

  return (
    <div className="flex flex-col gap-[32px]">
      <input
        ref={picker}
        type="file"
        className="hidden"
        multiple
        {...({ webkitdirectory: '' } as object)}
        onChange={(event) => (fromList(event.target.files), (event.target.value = ''))}
        aria-hidden
        tabIndex={-1}
      />
      <input
        ref={files}
        type="file"
        className="hidden"
        multiple
        accept=".epub,.cbz,.zip,.cbr,.rar,.pdf"
        data-lesen-files
        onChange={(event) => (fromList(event.target.files, true), (event.target.value = ''))}
        aria-hidden
        tabIndex={-1}
      />
      {reading && root && reading.series.chapters[reading.start]?.type === 'epub' ? (
        <BookReader
          key={reading.series.chapters[reading.start].id}
          waiting={<div role="status" className="fixed inset-0 z-50 grid place-items-center bg-canvas text-body text-prose">Öffnet das Buch …</div>}
          root={root}
          series={reading.series}
          start={reading.start}
          startPage={reading.startPage}
          onClose={() => setReading(null)}
          onVolume={(start) => setReading({ series: reading.series, start })}
        />
      ) : reading && root ? (
        <MangaReader
          root={root}
          series={reading.series}
          chapters={reading.series.chapters}
          start={reading.start}
          startPage={reading.startPage}
          onClose={() => setReading(null)}
          onGallery={() => (setReading(null), useSession.getState().setPanel('gallery'))}
        />
      ) : null}

      {opened && root ? (
        <SeriesPage
          root={root}
          series={opened}
          stands={stands}
          onStands={() => setStands(readStands())}
          onBack={() => travel(headCover(), () => setOpenId(null), () => (openId ? coverOf(openId) : null))}
          onRead={(start, startPage) => setReading({ series: opened, start, startPage })}
          onMigrate={onMigrate ? () => onMigrate(opened, stands) : undefined}
        />
      ) : null}
      <Stays away={Boolean(opened && root)} ids={order}>
          <header className="flex flex-col gap-[16px]">
            <PageHead
              art={<ShapeArt shapes={['burst', 'cookie4', 'gem']} glyph={PAGE_GLYPHS.lesen} onTint className="size-[68px] sm:size-[92px]" />}
              field={['burst', 'cookie4', 'gem', 'clover']}
              title="Lesen"
              line={
                root && library && library.series.length > 0 ? (
                  <>
                    {source === 'phone' ? 'Aus „Quellen“ geladen' : source === 'mihon' ? 'Aus „Sondra/Lesen“ in Google Drive' : `Aus „${root.name}“${source === 'drive' ? ' in Google Drive' : ''}`}
                    {comickSync.running ? (
                      <span className="text-prose">
                        {' · '}Comick gleicht ab ({comickSync.done}/{comickSync.total})
                      </span>
                    ) : null}
                  </>
                ) : (
                  'Manga, Manhwa und Comics aus einem Ordner — mit dem, was Sie schon gelesen haben.'
                )
              }
              facts={
                root && library && library.series.length > 0
                  ? [
                      { value: String(counts.reading), label: 'am Lesen' },
                      ...(counts.later > 0 ? [{ value: String(counts.later), label: 'später' }] : []),
                      { value: chaptersRead.toLocaleString('de-DE'), label: 'Kapitel gelesen' },
                      { value: unreadTotal.toLocaleString('de-DE'), label: 'Kapitel ungelesen' },
                    ]
                  : undefined
              }
              actions={
              <>
                {root ? (
                  <>
                    <Button size="sm" variant="quiet" disabled={refreshing || busy !== null} onClick={() => void refresh()} aria-label="Aktualisieren — nach neuen Kapiteln suchen" data-lesen-refresh>
                      <svg viewBox="0 0 16 16" aria-hidden className={`size-[15px] fill-none stroke-current stroke-[1.6] ${refreshing ? 'animate-spin motion-reduce:animate-none' : ''}`}>
                        <path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5v2.8h-2.8" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      <span className="sr-only xl:not-sr-only">{refreshing ? 'Sucht …' : 'Neue Kapitel suchen'}</span>
                    </Button>
                  </>
                ) : null}
                {/* In the app the list also holds what „Quellen“ found: reachable before any library is open. */}
                {root || (QUELLEN_HERE && newShown.length > 0) ? (
                  <Button
                    size="sm"
                    variant="quiet"
                    onClick={() => setDialog('new')}
                    data-new-chapters
                    aria-label={`Neue Kapitel${newUnread > 0 ? `: ${newUnread} neu` : ''}${newLoaded > 0 ? `, ${newLoaded} neu geladen` : ''}`}
                  >
                    <span className="max-sm:hidden">Neue Kapitel</span>
                    <span className="sm:hidden">Neu</span>
                    {newUnread > 0 ? <span className="value ml-[2px] rounded-pill bg-ink px-[7px] py-[1px] text-micro font-semibold text-on-ink">{newUnread}</span> : null}
                    {newLoaded > 0 ? (
                      <span className="value ml-[2px] rounded-pill px-[7px] py-[1px] text-micro font-semibold text-ink ring-1 ring-inset ring-line" title="Neu geladen">
                        {newLoaded}
                      </span>
                    ) : null}
                  </Button>
                ) : null}
                {root ? folderButtons : null}
                <ProfileSwitch />
                <SaveLesen place="header" />
                <MoreMenu>
                  {root && library && library.series.length > 0 ? (
                    <>
                      <MenuItem onClick={() => setDialog('log')}>Verlauf</MenuItem>
                      <MenuItem onClick={() => setDialog('dice')}>Zufällige Serie würfeln</MenuItem>
                      <MenuItem onClick={() => setDialog('stats')}>Statistiken</MenuItem>
                      <MenuItem onClick={() => setDialog('backup')}>Sicherung …</MenuItem>
                      <MenuItem onClick={() => setCovering(all.map(coverJobOf))}>Cover holen …</MenuItem>
                      <MenuItem onClick={() => setDialog('twins')}>Doppelte suchen …</MenuItem>
                      {library.series.length > 1 ? <MenuItem onClick={pick.start}>Mehrere auswählen</MenuItem> : null}
                    </>
                  ) : null}
                  <div className="mt-[4px] flex flex-col gap-[2px] border-t border-line pt-[6px]">
                    {QUELLEN_HERE && source !== 'phone' ? <MenuItem onClick={() => void readPhone()}>Aus „Quellen“ geladen</MenuItem> : null}
                    {driveOn && source !== 'mihon' ? <MenuItem onClick={() => void readMihon()}>Aus Google Drive („Sondra/Lesen“)</MenuItem> : null}
                    {/* A folder something else put into Drive needs the reading sign-in; offered only where it is set up (5.12.2026: it asked for a client ID). */}
                    {readConfigured ? <MenuItem onClick={() => setDialog('drive')}>Anderer Ordner in Google Drive …</MenuItem> : null}
                    {root && library ? <MenuItem onClick={() => setDialog('mihon')}>Aus Mihon übernehmen …</MenuItem> : null}
                    <MenuItem onClick={() => setDialog('comick')}>Comick …</MenuItem>
                    <MenuItem onClick={() => setDialog('copy')}>Von Comick kopieren …</MenuItem>
                    <MenuItem onClick={() => setDialog('pin')}>Sperre …</MenuItem>
                    <MenuItem onClick={() => openSettings('profile')}>Profile …</MenuItem>
                    <MenuItem onClick={() => setDialog('archive')}>Archiv …</MenuItem>
                  </div>
                </MoreMenu>
              </>
              }
            />
            <Dialog open={dialog === 'archive'} onClose={() => setDialog(null)} title="Archiv" size="md">
              {dialog === 'archive' ? <ArchiveRulesPanel part="lesen" archived={archivedIds.size} onShow={() => (setDialog(null), changeView({ filter: 'archive' }))} /> : null}
            </Dialog>
            <SaveLesenLine place="header" />
          </header>

          {busy ? (
            <p role="status" className="m-0 text-small text-prose">
              {busy}
            </p>
          ) : refreshing ? (
            <p role="status" className="m-0 flex items-center gap-[8px] text-small text-prose">
              <span aria-hidden className="size-[6px] animate-pulse rounded-pill bg-ink" />
              Sucht nach neuen Kapiteln … die Bibliothek bleibt offen.
            </p>
          ) : refreshNote ? (
            <p role="status" className="m-0 text-small text-prose" data-refresh-note>
              {refreshNote}
              {newUnread > 0 ? (
                <>
                  {' '}
                  <button type="button" className="press font-semibold text-ink underline" onClick={() => setDialog('new')}>
                    Ansehen
                  </button>
                </>
              ) : null}
            </p>
          ) : null}
          {problem ? (
            <p role="alert" className="m-0 text-small font-medium text-ink">
              <span aria-hidden className="mr-[8px] inline-block size-[8px] rounded-pill align-middle ring-2 ring-inset ring-ink" />
              {problem}
            </p>
          ) : null}

          {choosing ? (
            <EmptyState shapes={['burst', 'cookie4', 'gem']} glyph={PAGE_GLYPHS.lesen} title="Was lesen Sie?">
                <p className="max-w-[60ch] text-small leading-[1.55] text-prose">
                  Wählen Sie den Ordner mit Ihren Mangas und Büchern — CBZ- und EPUB-Dateien oder Ordner voller Bilder, etwa die Downloads von Mihon. Sondra öffnet ihn danach jedes Mal von selbst und merkt sich, was Sie
                  gelesen haben. Es gibt keine eingebauten Quellen, und nichts wird hochgeladen.
                </p>
                <div className="flex flex-wrap items-center gap-[8px]">
                  <Button onClick={() => void choose()}>Ordner wählen</Button>
                  <Button variant="quiet" onClick={() => files.current?.click()}>
                    Einzelne Dateien öffnen
                  </Button>
                  {remembered ? (
                    <Button variant="quiet" onClick={() => void read(remembered)}>
                      „{remembered.name}“ wieder öffnen
                    </Button>
                  ) : null}
                  {QUELLEN_HERE ? (
                    <Button variant="quiet" onClick={() => void readPhone()}>
                      Aus „Quellen“ geladen
                    </Button>
                  ) : null}
                  {driveOn ? (
                    <Button variant="quiet" onClick={() => void readMihon()}>
                      Aus Google Drive („Sondra/Lesen“)
                    </Button>
                  ) : null}
                  {readConfigured ? (
                    <Button variant="quiet" onClick={() => setDialog('drive')}>
                      Anderer Ordner in Google Drive …
                    </Button>
                  ) : null}
                  <Button variant="quiet" onClick={() => setDialog('copy')}>
                    Von Comick kopieren …
                  </Button>
                </div>
                <p className="text-micro leading-[1.5] text-prose">Auch Bücher: .epub ohne Kopierschutz. CB7 und 7z liest Sondra noch nicht.</p>
            </EmptyState>
          ) : null}

          {root && library && library.series.length === 0 && !busy && source === 'phone' ? (
            <EmptyState shapes={['cookie5', 'clover', 'gem']} glyph={PAGE_GLYPHS.herunterladen} title="Noch nichts auf diesem Handy.">
              <p className="text-small leading-[1.55] text-prose">Kapitel, die Sie unter „Quellen“ laden, stehen hier — in „Download/Sondra/Lesen“, so wie Mihon sie ablegt.</p>
            </EmptyState>
          ) : null}

          {root && library && library.series.length === 0 && !busy && source !== 'phone' ? (
            <EmptyState shapes={['cookie5', 'clover', 'gem']} glyph={PAGE_GLYPHS.lesen} title={`In „${root.name}“ liegen keine Kapitel.`}>
              <p className="text-small leading-[1.55] text-prose">
                Gesucht werden .cbz-, .cbr-, .pdf- und .epub-Dateien (auch .zip und .rar) und Ordner mit Bildern. Bei Mihon wählen Sie den Ordner, der `downloads` und `local` enthält — oder einen dieser beiden selbst.
              </p>
              {library.unsupported > 0 ? (
                <p className="text-small text-prose">
                  {library.unsupported} {library.unsupported === 1 ? 'Datei' : 'Dateien'} im Format CB7 oder 7z liest Sondra noch nicht.
                </p>
              ) : null}
            </EmptyState>
          ) : null}

          {root && library && library.series.length > 0 ? (
            <>
              <TwinsLine onOpen={() => setDialog('twins')} />
              <div className="-mt-[12px] flex flex-col gap-[10px]">
                <div className="flex flex-wrap items-center justify-between gap-x-[16px] gap-y-[8px] text-small">
                  <StatePills<LibraryFilter>
                    value={view.filter}
                    onChange={(filter) => changeView({ filter })}
                    options={[
                      { value: 'all', label: 'Alle', count: counts.all },
                      ...READ_STATUS_OPTIONS.map((option) => ({ value: option.value as LibraryFilter, label: option.label, count: counts[option.value] })),
                      { value: 'archive', label: 'Archiv', count: counts.archive, quiet: true },
                    ]}
                  />
                  <div className="flex w-full flex-wrap items-center gap-[8px] lg:w-auto">
                    {all.length > 5 ? (
                      <TextInput
                        type="search"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder="Suchen"
                        aria-label="In der Bibliothek suchen"
                        className="min-w-0 flex-1 basis-[180px] font-sans sm:w-[200px] sm:flex-none"
                      />
                    ) : null}
                    {all.length > 1 ? (
                      <MoreMenu pill label="Filter" active={view.onlyUnread || view.tag !== null}>
                        <MenuPart label="Ordnen nach">
                          <Select value={view.sort} onChange={(event) => changeView({ sort: event.target.value as LibrarySort })} aria-label="Bibliothek ordnen" className="w-full! font-sans text-small">
                            <option value="recent">Zuletzt gelesen</option>
                            <option value="name">Name</option>
                            <option value="unread">Meiste ungelesen</option>
                            <option value="rating">Beste Bewertung</option>
                          </Select>
                        </MenuPart>
                        <MenuItem pressed={view.onlyUnread} onClick={() => changeView({ onlyUnread: !view.onlyUnread })}>
                          Nur Ungelesenes
                        </MenuItem>
                        {tags.length > 0 ? (
                          <MenuPart label="Schlagwörter">
                            <TagPills tags={tags} value={view.tag} onChange={(tag) => changeView({ tag })} />
                          </MenuPart>
                        ) : null}
                      </MoreMenu>
                    ) : null}
                    {all.length > 1 ? <PickButton pick={pick} /> : null}
                    {all.length > 1 ? <ViewChoice value={view.layout} onChange={(layout) => changeView({ layout })} /> : null}
                  </div>
                </div>
                {view.onlyUnread || view.tag ? (
                  <div className="flex flex-wrap items-center gap-[6px]">
                    {view.onlyUnread ? <ActiveFilter label="Nur Ungelesenes" onClear={() => changeView({ onlyUnread: false })} /> : null}
                    {view.tag ? <ActiveFilter label={`#${view.tag}`} onClear={() => changeView({ tag: null })} /> : null}
                  </div>
                ) : null}
                {view.filter === 'archive' ? (
                  <p className="m-0 flex flex-wrap items-center gap-x-[10px] text-small text-prose" data-archive-note>
                    Was hier steht, ist aus der Bibliothek genommen, nicht gelöscht.
                    <button type="button" onClick={() => setDialog('archive')} className="press font-semibold text-ink underline underline-offset-[3px]">
                      Wann archiviert wird …
                    </button>
                  </p>
                ) : null}
                <PrivateLine count={lockedCount} one="Eine Serie ist einzeln gesperrt." many="Serien sind einzeln gesperrt." />
              </div>

              <div {...pick.capture} className="contents">
              <Glide watch={`${view.layout}|${order.join('|')}`}>
              {groups.length === 0 ? (
                <p className="text-small text-prose">{needle ? `Keine Serie passt zu „${query}“.` : 'Keine Serie passt zu dieser Auswahl.'}</p>
              ) : (
                view.layout === 'tabelle' ? (
                  <LesenTable root={root} rows={tableRows} stands={stands} sort={view.sort} reversed={reversed} onSort={sortTable} onOpen={openByHand} chosen={pick.chosen} />
                ) : view.layout === 'kacheln' ? (
                  <div data-lesen-tiles className="rise-list grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-[12px] sm:grid-cols-[repeat(auto-fill,minmax(190px,1fr))] sm:gap-[14px]">
                    {drawn.flatMap((group) => group.entries).map((series) => (
                      <Pickable key={series.id} id={series.id} chosen={pick.chosen.has(series.id)}>
                        <SeriesKachel root={root} series={series} stands={stands} onOpen={() => openByHand(series.id)} onMark={(chapter) => markNext(series, chapter)} />
                      </Pickable>
                    ))}
                  </div>
                ) : view.layout === 'kompakt' ? (
                  <div data-lesen-compact className="flex flex-col gap-[26px]">
                    {drawn.map((group) => (
                      <CompactShelf key={group.value} group={{ value: group.value, label: group.label, count: group.count, children: group.entries.map((series) => tile(series, true)) }} />
                    ))}
                  </div>
                ) : view.layout === 'liste' ? (
                  <div data-lesen-list className="flex flex-col gap-[30px]">
                    {drawn.map((group) => (
                      <section key={group.value} aria-label={group.label} className="flex flex-col">
                        <ShelfHead label={group.label} count={group.count} status={group.value} />
                        <ul className="rise-list m-0 flex max-w-none list-none flex-col p-0">
                          {group.entries.map((series) => (
                            <SeriesRow
                              key={series.id}
                              root={root}
                              series={series}
                              stands={stands}
                              chosen={pick.chosen.has(series.id)}
                              onOpen={() => openByHand(series.id)}
                              onRead={(start) => setReading({ series, start })}
                              onMark={(chapter) => markNext(series, chapter)}
                            />
                          ))}
                        </ul>
                      </section>
                    ))}
                  </div>
                ) : (
                  <div data-lesen-poster className="flex flex-col gap-[34px]">
                    {/* What one is in the middle of comes first, with „Weiterlesen“ on the card; the rest are posters, group after group — as in the Merkliste. */}
                    {drawn
                      .filter((group) => group.value === 'reading')
                      .map((group) => (
                        <section key={group.value} aria-label={group.label} className="flex flex-col gap-[14px]">
                          <ShelfHead label={group.label} count={group.count} status={group.value} />
                          <div className="rise-list grid grid-cols-[repeat(auto-fill,minmax(min(100%,370px),1fr))] gap-[14px]">
                            {group.entries.map((series) => (
                              <Pickable key={series.id} id={series.id} chosen={pick.chosen.has(series.id)}>
                                <ReadingCard
                                  root={root}
                                  series={series}
                                  stands={stands}
                                  onOpen={() => openByHand(series.id)}
                                  onRead={(start) => setReading({ series, start })}
                                  onMark={(chapter) => markNext(series, chapter)}
                                />
                              </Pickable>
                            ))}
                          </div>
                        </section>
                      ))}
                    <Shelves
                      groups={drawn
                        .filter((group) => group.value !== 'reading')
                        .map((group) => ({ value: group.value, label: group.label, count: group.count, children: group.entries.map((series) => tile(series, false)) }))}
                    />
                  </div>
                )
              )}
              </Glide>
              </div>
              <BulkDock pick={pick} total={order.length} label="Ausgewählte Serien" actions={bulkActions} news={coversDone} />
              {library.unsupported > 0 ? (
                <p className="m-0 text-small text-muted">
                  {library.unsupported} {library.unsupported === 1 ? 'Datei' : 'Dateien'} (CB7, 7z) liest Sondra noch nicht.
                </p>
              ) : null}
              {root.truncated ? <p className="m-0 text-small text-muted">Der Ordner ist sehr gross, es sind nicht alle Dateien erfasst.</p> : null}
            </>
          ) : null}

          {onBook && !busy ? (
            <KeptBooks exclude={shelfNames} query={query} onOpen={onBook} />
          ) : null}
      </Stays>

      {covering ? <CoverRunDialog of="lesen" jobs={covering} onClose={() => setCovering(null)} onDone={setCoversDone} /> : null}
      <Dialog open={dialog === 'drive'} onClose={() => setDialog(null)} title="Aus Google Drive lesen" size="md">
        {dialog === 'drive' ? (
          <DriveSource
            busy={busy !== null}
            onPick={(folder) => {
              setDialog(null)
              void readDrive(folder)
            }}
          />
        ) : null}
      </Dialog>
      <Dialog open={dialog === 'mihon'} onClose={() => setDialog(null)} title="Aus Mihon übernehmen" size="md">
        {dialog === 'mihon' && root && library ? <MihonImport root={root} library={library} onDone={() => setStands(readStands())} /> : null}
      </Dialog>
      <Dialog open={dialog === 'log'} onClose={() => setDialog(null)} title="Verlauf" size="md">
        {dialog === 'log' && library ? (
          <ReadingLog
            series={library.series}
            stands={stands}
            onOpen={(series) => {
              setDialog(null)
              setOpenId(series.id)
            }}
          />
        ) : null}
      </Dialog>
      <Dialog open={dialog === 'stats'} onClose={() => setDialog(null)} title="Statistiken" size="md">
        {dialog === 'stats' && library ? <ReadingNumbers series={library.series} stands={stands} /> : null}
      </Dialog>
      <Dialog open={dialog === 'dice'} onClose={() => setDialog(null)} title="Was als Nächstes?" size="md">
        {dialog === 'dice' && library ? (
          <ReadingDice
            series={library.series}
            stands={stands}
            onRead={(series, start) => {
              setDialog(null)
              setReading({ series, start })
            }}
          />
        ) : null}
      </Dialog>
      <Dialog open={dialog === 'backup'} onClose={() => setDialog(null)} title="Sicherung" size="md">
        {dialog === 'backup' ? <BackupTools onImported={() => setStands(readStands())} /> : null}
      </Dialog>
      <PinDialog open={dialog === 'pin'} onClose={() => setDialog(null)} />
      <Dialog open={dialog === 'new'} onClose={() => setDialog(null)} title="Neue Kapitel" size="md">
        {dialog === 'new' ? (
          <NewChaptersDialog
            entries={newShown}
            series={all}
            root={root}
            stands={stands}
            named={named}
            refreshing={refreshing}
            quellen={QUELLEN_HERE}
            onSearch={() => void refresh()}
            onRead={(series, start) => {
              setDialog(null)
              setReading({ series, start })
            }}
            onSeries={(series) => {
              setDialog(null)
              setOpenId(series.id)
            }}
            onBook={onBook ? (book) => (setDialog(null), onBook(book)) : undefined}
          />
        ) : null}
      </Dialog>
      {dialog === 'twins' ? <TwinsDialog onClose={() => setDialog(null)} /> : null}
      {dialog === 'copy' ? <ComickLibraryDialog onClose={() => setDialog(null)} onQuellen={() => (setDialog(null), onQuellen?.())} /> : null}
      <Dialog open={dialog === 'comick'} onClose={() => setDialog(null)} title="Comick" size="md">
        {dialog === 'comick' ? <ComickAccount onCopy={() => setDialog('copy')} onSync={library ? () => void syncComickLibrary(library.series, readStands(), { force: true }) : undefined} /> : null}
      </Dialog>
    </div>
  )
}
