/**
 * „Quellen“ in „Lesen“ (4.12.2026, Wunsch: „in Android einen extra Untertab …
 * Quellen … die gleiche Quelle wie Mihon hinzufügen und vom Handy aus alle
 * Chapters downloaden über Sondra“; „standardmässig sind keine Quellen gegeben“).
 *
 * Reworked the same day („bei vielen Anbietern sieht es nicht gut aus“, „merken
 * ohne alles zu downloaden“, „ein Anbieter mit mehreren Sprachen in einer
 * Kachel“, „Sprachen filtern“, „eine Suche für alle“, „unter Mehr migrieren“):
 *
 * - two parts: „Quellen“ (what is kept, the sources as tiles) and „Erweiterungen“
 *   (stores, installing, updating);
 * - one search over every source at the top, one choice of languages for all lists;
 * - a title is kept („Merken“) and read straight from its source, page by page,
 *   or downloaded — what was read is the same place in „Lesen“ either way;
 * - „Mehr“ on a title moves it to another source („Migrieren …“).
 *
 * Only in the Android app; the app does the work (`lib/quellen.ts`), what the page
 * keeps is in `lib/quellenLibrary.ts`.
 */

import { Loading } from '../../ShapeArt'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { MoreMenu, MenuItem, NamePoster } from '../../MerkParts'
import { BULK_GLYPHS, BulkDock, countOf, PickButton, useBulkPick, type BulkAction, type BulkDone } from '../../BulkEdit'
import { MangaReader } from './MangaReader'
import { driveLinked, driveReadable, useDrive } from '../../../lib/googleDrive'
import { checkChapter, checkKept, checkText, deleteChapters } from '../../../lib/quellenCheck'
import { markChapters, readStands, type MangaRoot, type Series } from '../../../lib/manga'
import { MarkedDock, useMarking } from './MarkedDock'
import { SeriesTracking } from './ComickTracking'
import { chapterText, ComickLibraryDialog, ConnectDialog } from './ComickLibrary'
import { BookCover, BookCoverSearch, KeptShelf, KeptTitle } from './KeptShelf'
import { displayName, prefsOf } from '../../../lib/mangaSeries'
import { comickConnected, comickLinkOf, reportMarked, syncComickLibrary, useComick } from '../../../lib/comick'
import { directToDrive, feedAppDrive, onSentToDrive, phoneToDriveOn, quellenSettings, sendPhoneChaptersToDrive, setPhoneToDrive, setQuellenSettings, settingsChanged } from '../../../lib/mihonDrive'
import { lesenReady } from '../../../lib/sondraDb'
import { Button, Dialog, Notice, TextInput, Toggle } from '../../ui/primitives'
import {
  bytesText,
  jobProblem,
  languageName,
  pictureUrl,
  problemText,
  QuellenError,
  quellen,
  type QChapter,
  type QInstalled,
  type QJob,
  type QManga,
  type QOffer,
  type QPlace,
  type QSettings,
  type QSource,
  type QStatus,
  type QStore,
} from '../../../lib/quellen'
import {
  asSeries,
  baseLang,
  checkBooks,
  COMICK_SOURCE,
  useBookCheck,
  dropBook,
  findBook,
  groupSources,
  isRejected,
  keepBook,
  keepIcons,
  langShown,
  migrate,
  openTitle,
  rankRows,
  readChapters,
  readIcons,
  readIn,
  readNumbersOf,
  reloadBooks,
  sawBook,
  searchableSources,
  searchAll,
  setLanguages,
  takeAddress,
  takeBook,
  takeUpTo,
  takeMigrate,
  useBooks,
  usePendingAddress,
  usePendingBook,
  webAddress,
  useLanguages,
  type MigrateFrom,
  type QBook,
  type SearchRow,
  type SourceGroup,
} from '../../../lib/quellenLibrary'
import { openLink, webLink } from '../../../lib/webLink'

type Screen =
  | { at: 'home' }
  | { at: 'source'; group: SourceGroup; source: QSource }
  | { at: 'manga'; source: QSource; manga: QManga; note?: string; preloaded?: Preloaded; chapter?: string | null }
  | { at: 'address'; url: string }
  | { at: 'search'; query: string; from?: MigrateFrom }
  | { at: 'kept'; book: QBook }

const ADULT_KEY = 'sondra:quellen:erwachsene'

/** A title already asked for (from an address): the page shows it at once instead of asking the source again. */
interface Preloaded {
  manga: QManga
  chapters: QChapter[]
  dir?: string
}
/** The part shown, for the session: coming back from a title lands where one was. */
let keptTab: 'quellen' | 'erweiterungen' = 'quellen'

/** „MangaDex (EN)“, as Mihon names a source's folder too. */
const sourceLabel = (source: QSource) => `${source.name} (${source.lang.toUpperCase()})`

export function QuellenView({ onLibrary, onSeries }: { onLibrary: () => void; /** A series of the library, by name. */ onSeries: (title: string) => void }) {
  const [status, setStatus] = useState<QStatus | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [screen, setScreen] = useState<Screen>(() => {
    const asked = takeMigrate()
    if (asked) return { at: 'search', query: asked.title, from: { title: asked.title, readNumbers: asked.readNumbers } }
    const address = takeAddress()
    return address ? { at: 'address', url: address } : { at: 'home' }
  })
  const pendingBook = usePendingBook((state) => state.book)
  // An address shared with Sondra while this view is open (1.2.20).
  const pendingAddress = usePendingAddress((state) => state.url)
  useEffect(() => {
    if (!pendingAddress) return
    const url = takeAddress()
    if (url) setScreen({ at: 'address', url })
  }, [pendingAddress])
  /** What the search field gets: a web address opens the title it names, anything else is searched for. */
  const searchOrOpen = (text: string, search: (query: string) => void) => {
    const url = webAddress(text)
    if (url) setScreen({ at: 'address', url })
    else search(text)
  }
  const [jobs, setJobs] = useState<QJob[]>([])

  const refresh = useCallback(async () => {
    try {
      const next = await quellen.status()
      setStatus(next)
      setJobs(next.jobs)
      setProblem(null)
    } catch (error) {
      setProblem(problemText(error))
    }
  }, [])

  useEffect(() => {
    void refresh()
    // The kept titles as the newest copy has them (IndexedDB may hold a newer list than localStorage).
    void lesenReady()
      .then(reloadBooks)
      .catch(() => undefined)
    // What came down while this view was closed goes to Drive now; each finished chapter right after.
    void sendPhoneChaptersToDrive().catch(() => undefined)
    return quellen.onJob((job) => {
      if (job.state === 'done') void sendPhoneChaptersToDrive().catch(() => undefined)
      setJobs((list) => {
        const at = list.findIndex((item) => item.id === job.id)
        if (at < 0) return [...list, job]
        const copy = [...list]
        copy[at] = job
        return copy
      })
    })
  }, [refresh])

  // A kept title tapped in the library (1.2.20): opened once the installed sources are known.
  useEffect(() => {
    if (!status || !pendingBook) return
    const book = takeBook()
    const source = book ? status.installed.flatMap((ext) => ext.sources).find((item) => item.id === book.source) : undefined
    if (book && source) setScreen({ at: 'manga', source, manga: { url: book.url, title: book.title, thumbnail: book.thumbnail, memo: book.memo } })
    else if (book) setScreen({ at: 'kept', book })
  }, [status, pendingBook])

  // Each screen starts at its top.
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [screen])

  if (problem && !status) {
    return (
      <section className="flex flex-col gap-[16px]">
        <h2 className="display-md">Quellen</h2>
        <Notice tone="warn">{problem}</Notice>
        <div>
          <Button size="sm" variant="quiet" onClick={() => void refresh()}>
            Erneut versuchen
          </Button>
        </div>
      </section>
    )
  }
  if (!status) return <Loading className="py-[8px]">Quellen werden geladen …</Loading>

  const sourceOf = (id: string): QSource | undefined => status.installed.flatMap((ext) => ext.sources).find((source) => source.id === id)
  const openBook = (book: QBook) => {
    const source = sourceOf(book.source)
    // Copied from Comick, or its extension is gone: a page of its own, with the way to a source.
    if (!source) return setScreen({ at: 'kept', book })
    setScreen({ at: 'manga', source, manga: { url: book.url, title: book.title, thumbnail: book.thumbnail, memo: book.memo } })
  }

  /** One title looked for in every source by hand; what is read of it goes along. */
  const connectOne = (book: QBook) => setScreen({ at: 'search', query: displayName(book.title, prefsOf(book.title)), from: { title: book.title, book, readNumbers: [], readUpTo: book.upTo } })

  return (
    <>
      {screen.at === 'home' ? (
        <Home
          status={status}
          onChanged={refresh}
          onSearch={(query) => searchOrOpen(query, (q) => setScreen({ at: 'search', query: q }))}
          onSource={(group) => setScreen({ at: 'source', group, source: group.sources[0] })}
          onBook={openBook}
          onConnectOne={connectOne}
          sourceOf={sourceOf}
        />
      ) : screen.at === 'kept' ? (
        <KeptTitle
          key={`${screen.book.source}:${screen.book.url}`}
          book={findBook(screen.book.source, screen.book.url) ?? screen.book}
          onBack={() => setScreen({ at: 'home' })}
          onConnect={() => connectOne(screen.book)}
          onLibrary={onSeries}
        />
      ) : screen.at === 'source' ? (
        <SourcePage
          group={screen.group}
          source={screen.source}
          onSource={(source) => setScreen({ ...screen, source })}
          onBack={() => setScreen({ at: 'home' })}
          onOpen={(manga) => setScreen({ at: 'manga', source: screen.source, manga })}
        />
      ) : screen.at === 'search' ? (
        <SearchPage
          key={screen.query + (screen.from ? ':m' : '')}
          installed={status.installed}
          query={screen.query}
          from={screen.from}
          onQuery={(query) => searchOrOpen(query, (q) => setScreen({ ...screen, query: q }))}
          onBack={() => setScreen({ at: 'home' })}
          onOpen={(source, manga, note) => setScreen({ at: 'manga', source, manga, note })}
        />
      ) : screen.at === 'address' ? (
        <AddressPage
          key={screen.url}
          url={screen.url}
          sourceOf={sourceOf}
          onBack={() => setScreen({ at: 'home' })}
          onSearch={(query) => setScreen({ at: 'search', query })}
          onOpen={(source, preloaded, chapter) => setScreen({ at: 'manga', source, manga: preloaded.manga, preloaded, chapter })}
        />
      ) : (
        <MangaPage
          key={`${screen.source.id}:${screen.manga.url}`}
          source={screen.source}
          manga={screen.manga}
          preloaded={screen.preloaded}
          openChapter={screen.chapter ?? undefined}
          note={screen.note}
          jobs={jobs}
          onBack={() => setScreen({ at: 'home' })}
          onMigrate={(from) => setScreen({ at: 'search', query: from.title, from })}
        />
      )}
      <JobsBar jobs={jobs} onLibrary={onLibrary} onCleared={() => setJobs((list) => list.filter((job) => job.state === 'queued' || job.state === 'running'))} />
    </>
  )
}

/* -- Small shared parts ---------------------------------------------------------------------------------- */

function BackLink({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="press inline-flex items-center gap-[6px] self-start rounded-nav text-small text-ink hover:underline" data-back>
      <svg viewBox="0 0 16 16" aria-hidden className="size-[14px]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 3.5L5.5 8l4.5 4.5" />
      </svg>
      {label}
    </button>
  )
}

function Pill({ on, onClick, children, count }: { on: boolean; onClick: () => void; children: ReactNode; count?: number }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`press inline-flex items-center gap-[6px] rounded-pill px-[14px] py-[7px] text-small ${
        on ? 'bg-ink font-semibold text-on-ink' : 'bg-panel-soft text-prose ring-1 ring-inset ring-line hover:text-ink'
      }`}
    >
      {children}
      {count ? <span className={`value text-micro ${on ? 'text-on-ink' : 'text-muted'}`}>{count}</span> : null}
    </button>
  )
}

/** The search over every source, at the top of the overview and of the search itself. */
function SearchField({ initial = '', onSearch, autoFocus = false }: { initial?: string; onSearch: (query: string) => void; autoFocus?: boolean }) {
  const [draft, setDraft] = useState(initial)
  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault()
        if (draft.trim()) onSearch(draft.trim())
      }}
      className="flex w-full max-w-[640px] gap-[8px]"
    >
      <TextInput
        type="search"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        placeholder="Titel suchen oder Adresse einfügen"
        aria-label="In allen Quellen suchen oder eine Adresse öffnen"
        className="min-w-0 flex-1"
        autoFocus={autoFocus}
        enterKeyHint="search"
      />
      <Button size="sm" type="submit" disabled={!draft.trim()}>
        Suchen
      </Button>
    </form>
  )
}

/** The languages read, for every list: a line with the choice, a dialog to change it. */
function LanguageLine({ installed, offers }: { installed: QInstalled[]; offers?: QOffer[] }) {
  const langs = useLanguages((state) => state.langs)
  const [open, setOpen] = useState(false)
  const known = useMemo(() => {
    const codes = new Set<string>(['de', 'en', ...langs])
    for (const ext of installed) for (const source of ext.sources) codes.add(baseLang(source.lang))
    for (const offer of offers ?? []) {
      codes.add(baseLang(offer.lang))
      for (const source of offer.sources) codes.add(baseLang(source.lang))
    }
    for (const skip of ['all', 'multi', 'other', '']) codes.delete(skip)
    return [...codes].sort((a, b) => languageName(a).localeCompare(languageName(b), 'de'))
  }, [installed, offers, langs])
  const text = langs.length === 0 ? 'Alle Sprachen' : langs.map(languageName).join(', ')
  return (
    <>
      <p className="flex flex-wrap items-baseline gap-x-[8px] text-small text-prose" data-quellen-sprachen>
        <span>Sprachen:</span>
        <span className="font-medium text-ink">{text}</span>
        <button type="button" onClick={() => setOpen(true)} className="press underline decoration-rule hover:decoration-ink">
          Ändern
        </button>
      </p>
      <Dialog open={open} onClose={() => setOpen(false)} title="Sprachen" size="md">
        <div className="flex flex-col gap-[16px]">
          <p className="text-body text-prose">Quellen, Erweiterungen und die Suche zeigen nur diese Sprachen. Quellen für alle Sprachen bleiben immer.</p>
          <div className="flex flex-wrap gap-[6px]" role="group" aria-label="Sprachen">
            <Pill on={langs.length === 0} onClick={() => setLanguages([])}>
              Alle Sprachen
            </Pill>
            {known.map((code) => (
              <Pill key={code} on={langs.includes(code)} onClick={() => setLanguages(langs.includes(code) ? langs.filter((item) => item !== code) : [...langs, code])}>
                {languageName(code)}
              </Pill>
            ))}
          </div>
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setOpen(false)}>
              Fertig
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  )
}

function Poster({ source, manga, mark }: { source: string; manga: Pick<QManga, 'title' | 'thumbnail'>; mark?: string | null }) {
  const [failed, setFailed] = useState(false)
  const src = pictureUrl(source, manga.thumbnail)
  return (
    <span className="relative block aspect-[2/3] w-full overflow-hidden rounded-card bg-panel-mid">
      {src && !failed ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} className="size-full object-cover" />
      ) : (
        <NamePoster title={manga.title} />
      )}
      {mark ? <span className="absolute left-[6px] top-[6px] rounded-pill bg-ink px-[8px] py-[2px] text-micro font-semibold text-on-ink">{mark}</span> : null}
    </span>
  )
}

function ExtIcon({ name, pkg }: { name: string; pkg: string }) {
  const [failed, setFailed] = useState(false)
  const icon = readIcons()[pkg]
  return icon && !failed ? (
    <img src={icon} alt="" loading="lazy" onError={() => setFailed(true)} className="size-[40px] shrink-0 rounded-nav bg-panel-mid object-cover" />
  ) : (
    <span aria-hidden className="flex size-[40px] shrink-0 items-center justify-center rounded-nav bg-panel-mid text-body font-semibold text-ink">
      {name.slice(0, 1).toUpperCase()}
    </span>
  )
}

/** „Englisch, Deutsch“ — or „Englisch, Deutsch +38“ for an extension with many. */
function languagesText(sources: QSource[]): string {
  const names = [...new Set(sources.map((source) => (source.lang === 'all' || source.lang === 'multi' ? 'Alle Sprachen' : languageName(source.lang))))]
  return names.length <= 3 ? names.join(', ') : `${names.slice(0, 2).join(', ')} +${names.length - 2}`
}

/* -- The overview ---------------------------------------------------------------------------------------- */

function Home({
  status,
  onChanged,
  onSearch,
  onSource,
  onBook,
  onConnectOne,
  sourceOf,
}: {
  status: QStatus
  onChanged: () => Promise<void>
  onSearch: (query: string) => void
  onSource: (group: SourceGroup) => void
  onBook: (book: QBook) => void
  onConnectOne: (book: QBook) => void
  sourceOf: (id: string) => QSource | undefined
}) {
  const [tab, setTab] = useState(keptTab)
  const [copying, setCopying] = useState(false)
  const [connecting, setConnecting] = useState<QBook[] | null>(null)
  const held = useBooks((state) => state.books.length > 0)
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<QStore | null>(null)
  const [offers, setOffers] = useState<Record<string, QOffer[]>>({})
  const langs = useLanguages((state) => state.langs)
  const groups = groupSources(status.installed, langs)
  const empty = status.stores.length === 0
  useEffect(() => {
    keptTab = tab
  }, [tab])
  // A store just added, nothing installed yet: what comes next is in its catalogue.
  const nothingYet = !empty && status.installed.length === 0
  useEffect(() => {
    if (nothingYet) setTab('erweiterungen')
  }, [nothingYet])

  const updates = useMemo(() => {
    const have = new Map(status.installed.map((ext) => [ext.pkg, ext.versionCode]))
    return Object.values(offers)
      .flat()
      .filter((offer) => offer.supported && have.has(offer.pkg) && offer.versionCode > (have.get(offer.pkg) ?? 0))
  }, [offers, status.installed])

  // One of them is looked for by hand, several run through the sources by themselves.
  const connect = (books: QBook[]) => (books.length === 1 ? onConnectOne(books[0]) : setConnecting(books))
  const shelf = (
    <KeptShelf
      onOpen={onBook}
      onConnect={connect}
      runs={(book) => sourceOf(book.source) !== undefined}
      aside={<CheckLine />}
      empty={
        <p className="m-0 max-w-[64ch] text-small text-prose">
          Was Sie auf einer Titelseite merken, steht hier — gelesen wird direkt aus der Quelle, ohne etwas herunterzuladen.{' '}
          <button type="button" onClick={() => setCopying(true)} className="press underline decoration-rule hover:decoration-ink">
            Oder holen Sie Ihre Comick-Bibliothek herüber.
          </button>
        </p>
      }
    />
  )

  return (
    <section className="flex flex-col gap-[24px]" aria-label="Quellen">
      <header className="flex flex-col gap-[14px]">
        <div className="flex flex-wrap items-end justify-between gap-x-[16px] gap-y-[12px]">
          <div className="min-w-0">
            <h2 className="display-md">Quellen</h2>
            <p className="mt-[4px] max-w-[60ch] text-body text-prose">Titel aus Erweiterungen wie in Mihon: direkt lesen, merken oder auf dieses Handy laden.</p>
          </div>
          <MoreMenu>
              <MenuItem onClick={() => setCopying(true)}>Von Comick kopieren …</MenuItem>
              {empty ? null : <MenuItem onClick={() => setAdding(true)}>Store hinzufügen …</MenuItem>}
              {status.stores.map((store) => (
                <MenuItem key={store.indexUrl} onClick={() => setRemoving(store)}>
                  „{store.name}“ entfernen …
                </MenuItem>
              ))}
          </MoreMenu>
        </div>
        {groups.length > 0 ? <SearchField onSearch={onSearch} /> : null}
        <LanguageLine installed={status.installed} offers={Object.values(offers).flat()} />
      </header>

      {empty ? (
        <>
          <AddStore onAdded={onChanged} first />
          {held ? shelf : null}
        </>
      ) : (
        <>
          <nav aria-label="Bereich" className="flex flex-wrap gap-[6px]" data-quellen-teil>
            <Pill on={tab === 'quellen'} onClick={() => setTab('quellen')}>
              Quellen
            </Pill>
            <Pill on={tab === 'erweiterungen'} onClick={() => setTab('erweiterungen')} count={updates.length}>
              Erweiterungen
            </Pill>
          </nav>

          {tab === 'quellen' ? (
            <>
              {shelf}
              <Tiles groups={groups} installed={status.installed.length} onSource={onSource} onExtensions={() => setTab('erweiterungen')} />
              <Storage />
              <p className="max-w-[70ch] rounded-card bg-panel-cool px-[16px] py-[12px] text-small text-ink">
                Quellen holen Titel und Seiten direkt von den Seiten der Anbieter — diese sehen, was Sie suchen und lesen. Erweiterungen laufen in Sondra mit denselben Rechten wie Sondra selbst.
              </p>
            </>
          ) : (
            <>
              {Object.keys(status.broken).length > 0 ? (
                <Notice tone="warn" title="Nicht geladen">
                  {Object.entries(status.broken).map(([pkg, why]) => (
                    <span key={pkg} className="block">
                      <span className="font-mono">{pkg}</span>: {problemText(new QuellenError(why))}
                    </span>
                  ))}
                </Notice>
              ) : null}
            </>
          )}
          {/* Mounted on both parts: the catalogues tell the tiles their icons and the pill its updates. */}
          <div hidden={tab !== 'erweiterungen'} className="flex flex-col gap-[28px]">
            {status.stores.map((store) => (
              <Catalogue
                key={store.indexUrl}
                store={store}
                installed={status.installed}
                onChanged={onChanged}
                onOffers={(list) => setOffers((all) => ({ ...all, [store.indexUrl]: list }))}
              />
            ))}
          </div>
        </>
      )}

      {copying ? (
        <ComickLibraryDialog
          onClose={() => setCopying(false)}
          onQuellen={() => (setCopying(false), setTab('quellen'))}
          onConnect={() => {
            setCopying(false)
            setTab('quellen')
            setConnecting(useBooks.getState().books.filter((book) => book.source === COMICK_SOURCE))
          }}
        />
      ) : null}
      {connecting ? (
        <ConnectDialog
          books={connecting}
          sources={searchableSources(status.installed, langs).map((source) => ({ source, label: sourceLabel(source) }))}
          onClose={() => setConnecting(null)}
          onSearch={(book) => (setConnecting(null), onConnectOne(book))}
          onInstall={() => (setConnecting(null), setTab('erweiterungen'))}
        />
      ) : null}
      <Dialog open={adding} onClose={() => setAdding(false)} title="Store hinzufügen" size="md">
        <AddStore onAdded={async () => (await onChanged(), setAdding(false))} />
      </Dialog>
      <Dialog open={removing !== null} onClose={() => setRemoving(null)} title="Store entfernen" size="md">
        {removing ? (
          <div className="flex flex-col gap-[16px]">
            <p className="text-body text-prose">„{removing.name}“ und die Erweiterungen daraus werden entfernt. Geladene Kapitel bleiben in „Download/Sondra/Lesen“.</p>
            <div className="flex justify-end gap-[8px]">
              <Button variant="quiet" size="sm" onClick={() => setRemoving(null)}>
                Abbrechen
              </Button>
              <Button
                size="sm"
                onClick={async () => {
                  await quellen.removeStore(removing.indexUrl).catch(() => undefined)
                  setRemoving(null)
                  await onChanged()
                }}
              >
                Entfernen
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </section>
  )
}

/** „Nach neuen Kapiteln suchen“ beside the shelf, and what the round found. */
function CheckLine() {
  // A round started here or by the automatic check (every few hours while Sondra runs, `quellenWatch.ts`).
  const checking = useBookCheck((state) => state)
  const [said, setSaid] = useState<string | null>(null)
  const asked = useBooks((state) => state.books.some((book) => book.source !== COMICK_SOURCE))
  if (!asked) return null
  const check = async () => {
    setSaid(null)
    const result = await checkBooks()
    setSaid(
      [result.fresh === 0 ? 'Keine neuen Kapitel.' : result.fresh === 1 ? 'Ein neues Kapitel.' : `${result.fresh} neue Kapitel.`, result.failed > 0 ? `${result.failed} Quellen antworteten nicht.` : null]
        .filter(Boolean)
        .join(' '),
    )
  }
  return (
    <span className="flex flex-wrap items-baseline gap-x-[14px] gap-y-[2px] text-small text-prose">
      {said ? <span role="status">{said}</span> : null}
      <button type="button" disabled={checking !== null} onClick={() => void check()} className="press underline decoration-rule hover:text-ink disabled:no-underline">
        {checking ? `Sucht neue Kapitel … ${checking.done}/${checking.total}` : 'Nach neuen Kapiteln suchen'}
      </button>
    </span>
  )
}

/** The installed extensions, one tile each — whatever number of languages they bring. */
function Tiles({ groups, installed, onSource, onExtensions }: { groups: SourceGroup[]; installed: number; onSource: (group: SourceGroup) => void; onExtensions: () => void }) {
  return (
    <section className="flex flex-col gap-[12px]" aria-label="Ihre Quellen">
      <h3 className="flex items-baseline gap-[10px] border-b border-line pb-[10px] text-subheading text-ink">
        Ihre Quellen
        {groups.length > 0 ? <span className="value text-small text-muted">{groups.length}</span> : null}
      </h3>
      {groups.length === 0 ? (
        <p className="max-w-[64ch] text-small text-prose">
          {installed > 0 ? 'Keine Ihrer Quellen gibt es in den gewählten Sprachen. ' : 'Noch keine Quelle installiert. '}
          <button type="button" onClick={onExtensions} className="press underline decoration-rule hover:decoration-ink">
            {installed > 0 ? 'Weitere Erweiterungen' : 'Erweiterung installieren'}
          </button>
        </p>
      ) : (
        <ul className="rise-list grid grid-cols-2 gap-[8px] sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
          {groups.map((group) => (
            <li key={group.ext.pkg}>
              <button
                type="button"
                onClick={() => onSource(group)}
                className="press flex w-full items-center gap-[12px] rounded-card bg-panel-soft p-[12px] text-left hover:bg-panel-mid"
                data-source-tile={group.ext.name}
              >
                <ExtIcon name={group.ext.name} pkg={group.ext.pkg} />
                <span className="min-w-0">
                  <span className="block truncate text-body font-semibold text-ink">{group.ext.name}</span>
                  <span className="block truncate text-small text-prose">{languagesText(group.sources)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

const PLACE_TEXT: Record<QPlace, string> = {
  drive: 'Nur Google Drive',
  both: 'Handy und Drive',
  phone: 'Nur Handy',
}
const LIMITS_GB = [0, 1, 2, 5, 10, 20]

/**
 * Where chapters go, how many come at once, how much the phone may hold (5.12.2026: „mehrere
 * Speichermöglichkeiten … Standard nur Drive … mehrere Chapters und Bilder auf einmal … Speichergrenze“).
 * The app keeps the settings; an app before 1.2.16 has none and keeps the old switch.
 */
function Storage() {
  const linked = useDrive((state) => driveLinked(state))
  const [settings, setSettings] = useState<QSettings | null | undefined>(undefined)
  const [open, setOpen] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [freeing, setFreeing] = useState<'ask' | 'busy' | null>(null)
  const [said, setSaid] = useState<string | null>(null)
  const [legacyOn, setLegacyOn] = useState(phoneToDriveOn)
  const [checking, setChecking] = useState(false)
  const [checked, setChecked] = useState<string | null>(null)

  const load = useCallback(() => {
    settingsChanged()
    quellenSettings()
      .then(setSettings)
      .catch((error) => setProblem(problemText(error)))
  }, [])
  useEffect(load, [load])

  const change = async (next: Partial<Pick<QSettings, 'place' | 'chapters' | 'pages' | 'limitMb'>>) => {
    setProblem(null)
    setSaid(null)
    try {
      const saved = await setQuellenSettings(next)
      setSettings(saved)
      if (saved.removed) setSaid(`${saved.removed === 1 ? 'Ein Kapitel' : `${saved.removed} Kapitel`} vom Handy entfernt — sie liegen in Drive.`)
      if (next.place && next.place !== 'phone') void sendPhoneChaptersToDrive().then(load).catch(() => undefined)
    } catch (error) {
      setProblem(problemText(error))
    }
  }
  const free = async () => {
    setFreeing('busy')
    try {
      const { count, bytes } = await quellen.freePhone()
      setSaid(count === 0 ? 'Nichts zu entfernen.' : `${count === 1 ? 'Ein Kapitel' : `${count} Kapitel`} vom Handy entfernt (${bytesText(bytes)}) — sie bleiben in Drive.`)
      load()
    } catch (error) {
      setProblem(problemText(error))
    }
    setFreeing(null)
  }

  // 1.2.19: what the list says against the phone and Drive — „steht auf dem Handy, obwohl dort nichts ist“.
  const refresh = async () => {
    setChecking(true)
    setChecked(null)
    setProblem(null)
    try {
      setChecked(checkText(await checkKept(null)))
      load()
    } catch (error) {
      setProblem(isRejected(error) ? 'Die Bibliothek prüfen kann Sondra erst ab 1.2.19 — aktualisieren Sie die App (oben „Nach Updates suchen“).' : problemText(error))
    }
    setChecking(false)
  }

  if (settings === undefined) return null
  if (settings === null) {
    // An app before 1.2.16: the old switch, nothing else.
    return (
      <section className="flex max-w-[70ch] flex-col gap-[8px]" aria-label="Speichern" data-quellen-ablage="alt">
        <h3 className="border-b border-line pb-[10px] text-subheading text-ink">Speichern</h3>
        <Toggle
          checked={legacyOn}
          onChange={(next: boolean) => {
            setLegacyOn(next)
            setPhoneToDrive(next)
            if (next) void sendPhoneChaptersToDrive().catch(() => undefined)
          }}
          label="Geladene Kapitel auch in Google Drive ablegen („Sondra/Lesen“)"
        />
        <p className="text-small text-prose">„Nur Drive“, mehrere Kapitel gleichzeitig und eine Speichergrenze gibt es ab Sondra 1.2.16 — aktualisieren Sie die App.</p>
      </section>
    )
  }

  const limitText = settings.limitMb > 0 ? `Grenze ${bytesText(settings.limitMb * 1024 ** 2)}` : 'keine Grenze'
  const waitsForDrive = settings.place !== 'phone' && !linked
  // 1.2.18: under „Nur Google Drive“ a chapter goes straight to Drive and never lies on the phone.
  const direct = Boolean(settings.direct) && settings.place === 'drive'
  return (
    <section className="flex flex-col gap-[10px]" aria-label="Speichern" data-quellen-ablage={settings.place}>
      <div className="flex flex-wrap items-baseline justify-between gap-[12px] border-b border-line pb-[10px]">
        <h3 className="text-subheading text-ink">Speichern</h3>
        <span className="flex flex-wrap items-baseline gap-[16px]">
          {settings.check ? <button type="button" disabled={checking} onClick={() => void refresh()} className="press text-small text-prose underline decoration-rule hover:text-ink disabled:no-underline" data-quellen-pruefen>
            {checking ? 'Prüft Handy und Drive …' : 'Bibliothek aktualisieren'}
          </button> : null}
          <button type="button" onClick={() => setOpen(true)} className="press text-small text-prose underline decoration-rule hover:text-ink">
            Ändern
          </button>
        </span>
      </div>
      {checked ? (
        <p className="max-w-[70ch] text-small text-prose" role="status" data-quellen-geprueft>
          {checked}
        </p>
      ) : null}
      <p className="max-w-[70ch] text-small text-prose" data-quellen-ablage-zeile>
        <span className="font-medium text-ink">{PLACE_TEXT[settings.place]}</span> · {settings.chapters === 1 ? 'ein Kapitel' : `${settings.chapters} Kapitel`} gleichzeitig, je{' '}
        {settings.pages} Seiten · auf dem Handy <span className="value">{bytesText(settings.used)}</span>, {limitText}
      </p>
      {(settings.stuck ?? 0) > 0 ? (
        <p className="max-w-[70ch] text-small text-prose" data-quellen-haengt>
          {settings.stuck === 1 ? 'Ein Kapitel liegt' : `${settings.stuck} Kapitel liegen`} schon in Drive, aber Android liess Sondra {settings.stuck === 1 ? 'es' : 'sie'} nicht vom Handy löschen
          (etwa nach einer Neuinstallation). Löschen Sie {settings.stuck === 1 ? 'es' : 'sie'} in „Download/Sondra/Lesen“ von Hand.
        </p>
      ) : null}
      {waitsForDrive ? (
        <p className="max-w-[70ch] text-small text-prose" data-quellen-ohne-drive>
          {direct
            ? 'Drive ist nicht verbunden (oben „Drive anmelden“) — unter „Nur Google Drive“ lädt Sondra bis dahin nichts, denn auf dem Handy soll nichts liegen.'
            : 'Drive ist nicht verbunden (oben „Drive anmelden“) — bis dahin bleiben geladene Kapitel auf dem Handy.'}
        </p>
      ) : null}
      {problem ? <Notice tone="warn">{problem}</Notice> : null}

      <Dialog open={open} onClose={() => setOpen(false)} title="Speichern" size="md">
        <div className="flex flex-col gap-[22px]" data-quellen-ablage-fenster>
          <fieldset className="flex flex-col gap-[8px]">
            <legend className="mb-[8px] text-body font-semibold text-ink">Wohin geladene Kapitel gehen</legend>
            <div className="flex flex-wrap gap-[6px]">
              {(['drive', 'both', 'phone'] as const).map((place) => (
                <Pill key={place} on={settings.place === place} onClick={() => void change({ place })}>
                  {PLACE_TEXT[place]}
                  {place === 'drive' ? <span className={`text-micro ${settings.place === place ? 'text-on-ink' : 'text-muted'}`}>Standard</span> : null}
                </Pill>
              ))}
            </div>
            <p className="text-small text-prose">
              {direct
                ? `Ein Kapitel geht direkt nach „Sondra/Lesen“ in Drive — auf dem Handy liegt nichts davon, auch nicht kurz in „Download“. Gelesen wird es aus Drive.${settings.stuck !== undefined ? ' Wählen Sie es hier, gehen auch Kapitel, die schon auf dem Handy liegen, nach Drive und dann vom Handy.' : ''}`
                : settings.place === 'drive'
                ? `Ein Kapitel kommt zuerst auf das Handy und geht von dort nach „Sondra/Lesen“ in Drive. Erst wenn Drive es ganz hat, wird es vom Handy entfernt. Gelesen wird es dann aus Drive.${settings.stuck !== undefined ? ' Das gilt auch für Kapitel, die schon auf dem Handy liegen.' : ''}`
                : settings.place === 'both'
                  ? 'Jedes Kapitel bleibt auf dem Handy und liegt zusätzlich in „Sondra/Lesen“ in Drive.'
                  : 'Kapitel bleiben in „Download/Sondra/Lesen“ auf dem Handy. Nichts geht nach Drive.'}
            </p>
            {settings.place !== 'phone' ? (
              <>
                {!linked ? (
                  <p className="text-small text-prose">
                    {direct
                      ? 'Drive ist noch nicht verbunden (oben „Drive anmelden“) — bis dahin lädt Sondra unter „Nur Google Drive“ nichts.'
                      : 'Drive ist noch nicht verbunden (oben „Drive anmelden“) — bis dahin bleiben die Kapitel auf dem Handy.'}
                  </p>
                ) : null}
                <p className="rounded-card bg-panel-cool px-[14px] py-[10px] text-small text-ink">
                  Was Sie in Drive speichern, verlässt dieses Gerät. Gesendet wird, solange Sondra läuft; dort liest „Lesen“ es auch auf der Website und in der Windows-App.
                </p>
              </>
            ) : null}
          </fieldset>

          <fieldset className="flex flex-col gap-[8px]">
            <legend className="mb-[8px] text-body font-semibold text-ink">Gleichzeitig laden</legend>
            <div className="flex flex-wrap items-center gap-[6px]" role="group" aria-label="Kapitel gleichzeitig">
              <span className="w-[9em] text-small text-prose">Kapitel</span>
              {((settings.maxChapters ?? 4) >= 8 ? [1, 2, 3, 4, 6, 8] : [1, 2, 3, 4]).map((n) => (
                <Pill key={n} on={settings.chapters === n} onClick={() => void change({ chapters: n })}>
                  {n}
                </Pill>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-[6px]" role="group" aria-label="Seiten je Kapitel gleichzeitig">
              <span className="w-[9em] text-small text-prose">Seiten je Kapitel</span>
              {(settings.check ? [2, 4, 6, 8, 10] : [2, 4, 6, 8]).map((n) => (
                <Pill key={n} on={settings.pages === n} onClick={() => void change({ pages: n })}>
                  {n}
                </Pill>
              ))}
            </div>
            <p className="text-small text-prose">Mehr geht schneller, aber eine Seite bekommt dann bis zu {settings.chapters * settings.pages} Anfragen auf einmal — manche lehnen das ab. Lädt es oft nicht, nehmen Sie weniger.</p>
          </fieldset>

          <fieldset className="flex flex-col gap-[8px]">
            <legend className="mb-[8px] text-body font-semibold text-ink">Speichergrenze auf dem Handy</legend>
            <div className="flex flex-wrap gap-[6px]" role="group" aria-label="Speichergrenze">
              {LIMITS_GB.map((gb) => (
                <Pill key={gb} on={settings.limitMb === gb * 1024} onClick={() => void change({ limitMb: gb * 1024 })}>
                  {gb === 0 ? 'Keine' : `${gb} GB`}
                </Pill>
              ))}
            </div>
            <p className="text-small text-prose">
              Belegt: <span className="value text-ink">{bytesText(settings.used)}</span>
              {settings.limitMb > 0 ? <> von <span className="value text-ink">{bytesText(settings.limitMb * 1024 ** 2)}</span></> : null}. Ist die Grenze erreicht, hält das Laden an
              {direct ? '' : settings.place === 'drive' ? ' (oder wartet, bis Drive Platz macht)' : ''}. Sondra löscht dafür nichts von selbst.
              {direct ? ' Unter „Nur Google Drive“ zählt ein neues Kapitel nicht — es liegt nie auf dem Handy.' : ''}
            </p>
            {settings.freeableCount > 0 ? (
              freeing === null ? (
                <div>
                  <Button size="sm" variant="quiet" onClick={() => setFreeing('ask')}>
                    Vom Handy entfernen, was in Drive liegt ({settings.freeableCount}, {bytesText(settings.freeable)})
                  </Button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-[8px]">
                  <span className="text-small text-ink">{settings.freeableCount === 1 ? 'Ein Kapitel' : `${settings.freeableCount} Kapitel`} vom Handy entfernen? In Drive bleiben sie.</span>
                  <Button size="sm" disabled={freeing === 'busy'} onClick={() => void free()}>
                    {freeing === 'busy' ? 'Entfernt …' : 'Entfernen'}
                  </Button>
                  <Button size="sm" variant="quiet" disabled={freeing === 'busy'} onClick={() => setFreeing(null)}>
                    Abbrechen
                  </Button>
                </div>
              )
            ) : null}
            {said ? <p className="text-small text-prose" role="status">{said}</p> : null}
          </fieldset>
          {problem ? <Notice tone="warn">{problem}</Notice> : null}
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setOpen(false)}>
              Fertig
            </Button>
          </div>
        </div>
      </Dialog>
    </section>
  )
}

/** The way a store comes in: its address, then its key shown before anything is trusted. */
function AddStore({ onAdded, first = false }: { onAdded: () => Promise<void> | void; first?: boolean }) {
  const [address, setAddress] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [found, setFound] = useState<{ store: QStore; count: number; nsfw: number } | null>(null)

  const inspect = async (event: FormEvent) => {
    event.preventDefault()
    if (!address.trim()) return
    setBusy(true)
    setProblem(null)
    try {
      setFound(await quellen.inspect(address.trim()))
    } catch (error) {
      setProblem(problemText(error))
    } finally {
      setBusy(false)
    }
  }

  const trust = async () => {
    if (!found) return
    setBusy(true)
    setProblem(null)
    try {
      await quellen.addStore(address.trim(), found.store.signingKey)
      setFound(null)
      setAddress('')
      await onAdded()
    } catch (error) {
      setProblem(problemText(error))
    } finally {
      setBusy(false)
    }
  }

  if (found) {
    return (
      <div className="flex max-w-[64ch] flex-col gap-[14px]" data-store-trust>
        <div>
          <p className="text-subheading text-ink">{found.store.name}</p>
          <p className="text-small text-prose">
            {found.count} Erweiterungen{found.nsfw > 0 ? `, ${found.nsfw} davon für Erwachsene` : ''}
            {found.store.website ? (
              <>
                {' · '}
                <a href={webLink(found.store.website) ?? undefined} target="_blank" rel="noreferrer" className="underline decoration-rule hover:decoration-ink">
                  {found.store.website.replace(/^https?:\/\//, '')}
                </a>
              </>
            ) : null}
          </p>
        </div>
        <div>
          <p className="text-small text-prose">Schlüssel, mit dem jede Erweiterung daraus signiert sein muss:</p>
          <p className="mt-[4px] break-all font-mono text-small text-ink" data-store-key>
            {found.store.signingKey.match(/.{1,8}/g)?.join(' ')}
          </p>
        </div>
        <p className="text-small text-ink">
          Erweiterungen sind Programme. Sie laufen in Sondra mit denselben Rechten wie Sondra — sie könnten sehen, wo Sie in Sondra angemeldet sind. Fügen Sie nur einen Store hinzu, dem Sie
          vertrauen; Sondra lässt danach nur Erweiterungen mit genau diesem Schlüssel zu.
        </p>
        {problem ? <Notice tone="error">{problem}</Notice> : null}
        <div className="flex flex-wrap gap-[8px]">
          <Button size="sm" disabled={busy} onClick={() => void trust()}>
            {busy ? 'Wird hinzugefügt …' : 'Vertrauen und hinzufügen'}
          </Button>
          <Button size="sm" variant="quiet" disabled={busy} onClick={() => setFound(null)}>
            Abbrechen
          </Button>
        </div>
      </div>
    )
  }

  return (
    <form onSubmit={(event) => void inspect(event)} className="flex max-w-[64ch] flex-col gap-[10px]">
      {first ? (
        <>
          <h3 className="text-subheading text-ink">Noch kein Store</h3>
          <p className="text-body text-prose">Sondra bringt keine Quellen mit. Tragen Sie die Adresse eines Stores ein — dieselbe, die Sie in Mihon unter „Erweiterungs-Repos“ eintragen.</p>
        </>
      ) : (
        <p className="text-body text-prose">Die Adresse, die Sie in Mihon unter „Erweiterungs-Repos“ eintragen würden.</p>
      )}
      <div className="flex flex-wrap gap-[8px]">
        <TextInput
          type="url"
          inputMode="url"
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          placeholder="https://…"
          aria-label="Adresse des Stores"
          className="min-w-0 flex-1 basis-[260px]"
          autoFocus={!first}
        />
        <Button size="sm" type="submit" disabled={busy || !address.trim()}>
          {busy ? 'Wird geprüft …' : 'Prüfen'}
        </Button>
      </div>
      {problem ? <Notice tone="error">{problem}</Notice> : null}
    </form>
  )
}

/** What one store offers, in the chosen languages: search, installing and updating. */
function Catalogue({ store, installed, onChanged, onOffers }: { store: QStore; installed: QInstalled[]; onChanged: () => Promise<void>; onOffers: (offers: QOffer[]) => void }) {
  const [offers, setOffers] = useState<QOffer[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const langs = useLanguages((state) => state.langs)
  const [adult, setAdult] = useState(() => localStorage.getItem(ADULT_KEY) === '1')
  const [working, setWorking] = useState<string | null>(null)
  const [rowProblem, setRowProblem] = useState<{ pkg: string; text: string } | null>(null)
  const told = useRef(onOffers)
  told.current = onOffers

  const load = useCallback(async () => {
    setProblem(null)
    try {
      const list = await quellen.catalogue(store.indexUrl)
      setOffers(list)
      keepIcons(list)
      told.current(list)
    } catch (error) {
      setProblem(problemText(error))
    }
  }, [store.indexUrl])

  useEffect(() => {
    void load()
  }, [load])

  const installedBy = new Map(installed.map((ext) => [ext.pkg, ext]))
  const needle = query.trim().toLowerCase()
  const inLanguage = (offer: QOffer) => langShown(offer.lang, langs) || offer.sources.some((source) => langShown(source.lang, langs))
  const shown = (offers ?? [])
    .filter((offer) => adult || !offer.nsfw)
    .filter((offer) => (needle ? offer.name.toLowerCase().includes(needle) : inLanguage(offer)))
    .sort((a, b) => {
      const rank = (offer: QOffer) => {
        const have = installedBy.get(offer.pkg)
        return have ? (offer.versionCode > have.versionCode ? 0 : 1) : 2
      }
      return rank(a) - rank(b) || a.name.localeCompare(b.name)
    })
  const updates = (offers ?? []).filter((offer) => offer.supported && installedBy.has(offer.pkg) && offer.versionCode > (installedBy.get(offer.pkg)?.versionCode ?? 0))

  const install = async (offer: QOffer) => {
    setWorking(offer.pkg)
    setRowProblem(null)
    try {
      await quellen.install(store.indexUrl, offer.pkg)
      await onChanged()
      await load()
    } catch (error) {
      setRowProblem({ pkg: offer.pkg, text: problemText(error) })
    } finally {
      setWorking(null)
    }
  }

  const updateAll = async () => {
    for (const offer of updates) {
      setWorking(offer.pkg)
      try {
        await quellen.install(store.indexUrl, offer.pkg)
      } catch (error) {
        setRowProblem({ pkg: offer.pkg, text: problemText(error) })
      }
    }
    setWorking(null)
    await onChanged()
    await load()
  }

  const uninstall = async (offer: QOffer) => {
    setWorking(offer.pkg)
    await quellen.uninstall(offer.pkg).catch(() => undefined)
    await onChanged()
    await load()
    setWorking(null)
  }

  return (
    <section className="flex flex-col gap-[12px]" aria-label={`Erweiterungen aus ${store.name}`}>
      <div className="flex flex-wrap items-end justify-between gap-[12px] border-b border-line pb-[10px]">
        <div>
          <h3 className="text-subheading text-ink">{store.name}</h3>
          {offers ? (
            <p className="text-small text-prose">
              {offers.length} Erweiterungen · {shown.length} in Ihren Sprachen
            </p>
          ) : null}
        </div>
        <div className="flex w-full flex-wrap gap-[8px] sm:w-auto">
          {updates.length > 0 ? (
            <Button size="sm" disabled={working !== null} onClick={() => void updateAll()}>
              Alle aktualisieren ({updates.length})
            </Button>
          ) : null}
          <TextInput
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Erweiterung suchen"
            aria-label="Erweiterung suchen"
            className="min-w-0 flex-1 sm:w-[240px] sm:flex-none"
          />
        </div>
      </div>
      {problem ? (
        <Notice tone="warn">
          {problem}{' '}
          <button type="button" className="underline decoration-rule hover:decoration-ink" onClick={() => void load()}>
            Erneut versuchen
          </button>
        </Notice>
      ) : !offers ? (
        <Loading className="py-[8px]">Der Store wird gelesen …</Loading>
      ) : (
        <>
          <Toggle
            checked={adult}
            onChange={(on: boolean) => {
              setAdult(on)
              localStorage.setItem(ADULT_KEY, on ? '1' : '0')
            }}
            label="Auch Erweiterungen für Erwachsene zeigen"
          />
          {shown.length === 0 ? (
            <p className="text-small text-muted">{needle ? `Keine Erweiterung heisst „${query.trim()}“.` : 'In Ihren Sprachen gibt es hier keine. Oben „Ändern“ wählt andere.'}</p>
          ) : (
            <ul className="grid grid-cols-1 gap-x-[24px] lg:grid-cols-2">
              {shown.slice(0, 200).map((offer) => {
                const have = installedBy.get(offer.pkg)
                const update = have && offer.versionCode > have.versionCode
                const busy = working === offer.pkg
                const langsOf = offer.sources.length > 1 ? `${new Set(offer.sources.map((source) => source.lang)).size} Sprachen` : languageName(offer.lang)
                return (
                  <li key={offer.pkg} className="flex max-w-none items-center gap-[12px] border-b border-line py-[10px]" data-offer={offer.pkg}>
                    <img src={offer.icon} alt="" loading="lazy" className="size-[36px] shrink-0 rounded-nav bg-panel-mid" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-body text-ink">{offer.name}</p>
                      <p className="truncate text-small text-prose">
                        {langsOf} · <span className="font-mono">{offer.version}</span>
                        {offer.nsfw ? ' · für Erwachsene' : ''}
                        {have && !update ? ' · installiert' : ''}
                      </p>
                      {rowProblem?.pkg === offer.pkg ? <p className="text-small text-ink">! {rowProblem.text}</p> : null}
                    </div>
                    {!offer.supported ? (
                      <span className="text-small text-muted">Nicht unterstützt</span>
                    ) : have && !update ? (
                      <Button size="sm" variant="quiet" disabled={busy} onClick={() => void uninstall(offer)}>
                        {busy ? '…' : 'Entfernen'}
                      </Button>
                    ) : (
                      <Button size="sm" variant={update ? 'primary' : 'quiet'} disabled={busy || working !== null} onClick={() => void install(offer)}>
                        {busy ? 'Wird installiert …' : update ? 'Aktualisieren' : 'Installieren'}
                      </Button>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          {shown.length > 200 ? <p className="text-small text-muted">Die ersten 200 — suchen Sie nach einem Namen für den Rest.</p> : null}
        </>
      )}
    </section>
  )
}

/* -- A source's titles ----------------------------------------------------------------------------------- */

function SourcePage({
  group,
  source,
  onSource,
  onBack,
  onOpen,
}: {
  group: SourceGroup
  source: QSource
  onSource: (source: QSource) => void
  onBack: () => void
  onOpen: (manga: QManga) => void
}) {
  const [kind, setKind] = useState<'popular' | 'latest'>('popular')
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState('')
  const [mangas, setMangas] = useState<QManga[]>([])
  const [page, setPage] = useState(1)
  const [hasNext, setHasNext] = useState(false)
  const [busy, setBusy] = useState(true)
  const [problem, setProblem] = useState<string | null>(null)
  const [moreLangs, setMoreLangs] = useState(false)
  const books = useBooks((state) => state.books)

  const load = useCallback(
    async (nextPage: number) => {
      setBusy(true)
      setProblem(null)
      try {
        const found = await quellen.browse(source.id, kind, query, nextPage)
        setMangas((list) => (nextPage === 1 ? found.mangas : [...list, ...found.mangas.filter((m) => !list.some((have) => have.url === m.url))]))
        setHasNext(found.hasNext)
        setPage(nextPage)
      } catch (error) {
        setProblem(problemText(error))
      } finally {
        setBusy(false)
      }
    },
    [source.id, kind, query],
  )

  useEffect(() => {
    setMangas([])
    void load(1)
  }, [load])

  const languages = moreLangs ? group.all : group.sources
  const kindOk = kind === 'latest' && !source.latest ? 'popular' : kind

  return (
    <section className="flex flex-col gap-[20px]" aria-label={group.ext.name}>
      <header className="flex flex-col gap-[12px]">
        <BackLink label="Quellen" onClick={onBack} />
        <div className="flex flex-wrap items-end justify-between gap-[12px]">
          <div className="flex min-w-0 items-center gap-[12px]">
            <ExtIcon name={group.ext.name} pkg={group.ext.pkg} />
            <div className="min-w-0">
              <h2 className="display-md truncate">{group.ext.name}</h2>
              <p className="text-small text-prose">{source.lang === 'all' || source.lang === 'multi' ? 'Alle Sprachen' : languageName(source.lang)}</p>
            </div>
          </div>
          <form
            role="search"
            onSubmit={(event) => {
              event.preventDefault()
              setQuery(draft.trim())
            }}
            className="flex w-full gap-[8px] sm:w-auto"
          >
            <TextInput
              type="search"
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value)
                if (!event.target.value) setQuery('')
              }}
              placeholder="Titel suchen"
              aria-label={`In ${group.ext.name} suchen`}
              className="min-w-0 flex-1 sm:w-[240px]"
              enterKeyHint="search"
            />
            <Button size="sm" type="submit">
              Suchen
            </Button>
          </form>
        </div>
        {group.all.length > 1 ? (
          <nav aria-label="Sprache der Quelle" className="flex flex-wrap gap-[6px]" data-source-langs>
            {languages.map((item) => (
              <Pill key={item.id} on={item.id === source.id} onClick={() => onSource(item)}>
                {item.lang === 'all' || item.lang === 'multi' ? 'Alle Sprachen' : languageName(item.lang)}
              </Pill>
            ))}
            {group.all.length > group.sources.length ? (
              <button type="button" onClick={() => setMoreLangs((on) => !on)} className="press px-[6px] text-small text-prose underline decoration-rule hover:text-ink">
                {moreLangs ? 'Nur meine Sprachen' : `Weitere Sprachen (${group.all.length - group.sources.length})`}
              </button>
            ) : null}
          </nav>
        ) : null}
        {!query ? (
          <nav aria-label="Liste" className="flex gap-[6px]">
            {(['popular', ...(source.latest ? ['latest'] : [])] as const).map((k) => (
              <Pill key={k} on={kindOk === k} onClick={() => setKind(k as 'popular' | 'latest')}>
                {k === 'popular' ? 'Beliebt' : 'Neu'}
              </Pill>
            ))}
          </nav>
        ) : (
          <p className="text-small text-prose">
            Treffer für „{query}“ ·{' '}
            <button
              type="button"
              className="underline decoration-rule hover:decoration-ink"
              onClick={() => {
                setDraft('')
                setQuery('')
              }}
            >
              Suche leeren
            </button>
          </p>
        )}
      </header>

      {problem ? (
        <Notice tone="warn">
          {problem}{' '}
          <button type="button" className="underline decoration-rule hover:decoration-ink" onClick={() => void load(page)}>
            Erneut versuchen
          </button>
        </Notice>
      ) : null}
      {mangas.length === 0 && busy ? <Loading className="py-[8px]">Titel werden geladen …</Loading> : null}
      {mangas.length === 0 && !busy && !problem ? <p className="text-body text-prose">{query ? 'Nichts gefunden.' : 'Diese Quelle nennt hier keine Titel.'}</p> : null}

      <ul className="rise-list grid grid-cols-2 gap-x-[12px] gap-y-[18px] sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">
        {mangas.map((manga) => (
          <li key={manga.url}>
            <button type="button" onClick={() => onOpen(manga)} className="press group flex w-full flex-col gap-[8px] text-left" data-manga={manga.title}>
              <Poster source={source.id} manga={manga} mark={findBook(source.id, manga.url, books) ? 'Gemerkt' : null} />
              <span className="line-clamp-2 text-small font-medium text-ink group-hover:underline">{manga.title}</span>
            </button>
          </li>
        ))}
      </ul>
      {hasNext && mangas.length > 0 ? (
        <div>
          <Button size="sm" variant="quiet" disabled={busy} onClick={() => void load(page + 1)}>
            {busy ? 'Wird geladen …' : 'Weitere laden'}
          </Button>
        </div>
      ) : null}
    </section>
  )
}

/* -- One search over every source ------------------------------------------------------------------------ */

function SearchPage({
  installed,
  query,
  from,
  onQuery,
  onBack,
  onOpen,
}: {
  installed: QInstalled[]
  query: string
  from?: MigrateFrom
  onQuery: (query: string) => void
  onBack: () => void
  onOpen: (source: QSource, manga: QManga, note?: string) => void
}) {
  const langs = useLanguages((state) => state.langs)
  const sources = useMemo(() => searchableSources(installed, langs), [installed, langs])
  const [rows, setRows] = useState<SearchRow[]>([])
  const [target, setTarget] = useState<{ source: QSource; manga: QManga } | null>(null)
  const books = useBooks((state) => state.books)

  useEffect(() => {
    const stop = new AbortController()
    void searchAll(sources, query, setRows, stop.signal)
    return () => stop.abort()
  }, [sources, query])

  const ranked = rankRows(rows)
  const busy = rows.filter((row) => row.state === 'waiting' || row.state === 'searching').length
  const found = rows.filter((row) => row.mangas.length > 0).length

  return (
    <section className="flex flex-col gap-[20px]" aria-label={from ? `„${from.title}“ ${from.book?.source === COMICK_SOURCE ? 'verbinden' : 'migrieren'}` : 'Suche in allen Quellen'} data-quellen-suche>
      <header className="flex flex-col gap-[12px]">
        <BackLink label="Quellen" onClick={onBack} />
        <div>
          <h2 className="display-md break-words">{from ? `„${from.title}“ ${from.book?.source === COMICK_SOURCE ? 'verbinden' : 'migrieren'}` : 'In allen Quellen'}</h2>
          <p className="mt-[4px] max-w-[64ch] text-body text-prose">
            {from?.book?.source === COMICK_SOURCE
              ? 'Wählen Sie den Titel in der Quelle, aus der Sie ihn lesen möchten. Was bei Comick gelesen ist, gilt dann auch dort.'
              : from
              ? 'Wählen Sie, aus welcher Quelle der Titel künftig kommt. Gelesenes und Ihre Angaben gehen mit; geladene Kapitel bleiben auf dem Handy.'
              : `${sources.length} Quellen in Ihren Sprachen — ${busy > 0 ? `noch ${busy} am Suchen` : `${found} mit Treffern`}.`}
          </p>
        </div>
        <SearchField initial={query} onSearch={onQuery} />
        <LanguageLine installed={installed} />
      </header>

      {sources.length === 0 ? <p className="text-body text-prose">In den gewählten Sprachen ist keine Quelle installiert.</p> : null}

      <div className="flex flex-col gap-[18px]">
        {ranked.map((row) => (
          <section key={row.source.id} aria-label={sourceLabel(row.source)} className="flex flex-col gap-[8px]" data-search-row={sourceLabel(row.source)}>
            <h3 className="flex items-baseline gap-[10px] text-body font-semibold text-ink">
              {row.source.name}
              <span className="text-small font-normal text-muted">
                {row.source.lang === 'all' || row.source.lang === 'multi' ? 'Alle Sprachen' : languageName(row.source.lang)}
                {row.state === 'done' ? ` · ${row.mangas.length === 0 ? 'nichts gefunden' : `${row.mangas.length} Treffer`}` : row.state === 'failed' ? '' : ' · sucht …'}
              </span>
            </h3>
            {row.state === 'failed' ? <p className="text-small text-prose">! {problemText(row.problem)}</p> : null}
            {row.mangas.length > 0 ? (
              <ul className="-mx-[4px] flex snap-x gap-[12px] overflow-x-auto px-[4px] pb-[6px]">
                {row.mangas.slice(0, 20).map((manga) => (
                  <li key={manga.url} className="w-[108px] shrink-0 snap-start sm:w-[128px]">
                    <button
                      type="button"
                      onClick={() => (from ? setTarget({ source: row.source, manga }) : onOpen(row.source, manga))}
                      className="press group flex w-full flex-col gap-[6px] text-left"
                      data-manga={manga.title}
                    >
                      <Poster source={row.source.id} manga={manga} mark={findBook(row.source.id, manga.url, books) ? 'Gemerkt' : null} />
                      <span className="line-clamp-2 text-small font-medium text-ink group-hover:underline">{manga.title}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ))}
      </div>

      {from && target ? (
        <MigrateDialog
          from={from}
          target={target}
          onClose={() => setTarget(null)}
          onDone={(note) => {
            setTarget(null)
            onOpen(target.source, target.manga, note)
          }}
        />
      ) : null}
    </section>
  )
}

/** The last step of a migration: what the new source has, what goes with the title. */
function MigrateDialog({
  from,
  target,
  onClose,
  onDone,
}: {
  from: MigrateFrom
  target: { source: QSource; manga: QManga }
  onClose: () => void
  onDone: (note: string) => void
}) {
  const [found, setFound] = useState<{ manga: QManga; chapters: QChapter[] } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [read, setRead] = useState(true)
  const [settings, setSettings] = useState(true)
  useEffect(() => {
    let live = true
    quellen
      .manga(target.source.id, target.manga)
      .then((answer) => live && setFound(answer))
      .catch((error) => live && setProblem(problemText(error)))
    return () => {
      live = false
    }
  }, [target])
  const matching = found ? readIn(from, found.chapters).length : 0
  // Copied from Comick there is no list of chapters, only how far it is read.
  const upTo = from.readUpTo ?? 0
  const nothingRead = from.readNumbers.length === 0 && upTo === 0
  const copied = from.book?.source === COMICK_SOURCE
  const go = (keepOld: boolean) => {
    if (!found) return
    const result = migrate(from, { source: target.source, sourceName: sourceLabel(target.source), manga: found.manga, chapters: found.chapters }, { read, settings, keepOld })
    onDone(
      `${copied ? 'Verbunden mit' : keepOld ? 'Kopiert nach' : 'Migriert nach'} ${sourceLabel(target.source)}${read && !nothingRead ? ` — ${result.read === 1 ? 'ein gelesenes Kapitel' : `${result.read} gelesene Kapitel`} übernommen` : ''}.`,
    )
  }
  return (
    <Dialog open onClose={onClose} title={copied ? 'Mit dieser Quelle verbinden' : 'Migrieren'} size="md">
      <div className="flex flex-col gap-[16px]" data-migrate-dialog>
        <div className="grid grid-cols-[72px_1fr] gap-[14px]">
          <Poster source={target.source.id} manga={found?.manga ?? target.manga} />
          <div className="min-w-0">
            <p className="break-words text-subheading text-ink">{found?.manga.title ?? target.manga.title}</p>
            <p className="text-small text-prose">{sourceLabel(target.source)}</p>
            <p className="mt-[4px] text-small text-prose">{found ? `${found.chapters.length} Kapitel` : problem ? '' : 'Kapitel werden geladen …'}</p>
          </div>
        </div>
        {problem ? <Notice tone="warn">{problem}</Notice> : null}
        <Toggle
          checked={read}
          onChange={setRead}
          label="Gelesene Kapitel übernehmen"
          hint={
            nothingRead
              ? 'Bisher ist nichts gelesen.'
              : !found
                ? undefined
                : upTo > 0 && from.readNumbers.length === 0
                  ? `Bei Comick gelesen bis Kapitel ${chapterText(upTo)} — das sind hier ${matching} Kapitel.`
                  : `${matching} von ${from.readNumbers.length} gelesenen Kapiteln gibt es dort (nach Nummer).`
          }
        />
        <Toggle checked={settings} onChange={setSettings} label="Sterne, Notiz, Stand und Cover übernehmen" hint="Was beim neuen Titel schon eingetragen ist, bleibt." />
        <div className="flex flex-wrap justify-end gap-[8px]">
          <Button size="sm" variant="quiet" onClick={onClose}>
            Abbrechen
          </Button>
          {from.book && !copied ? (
            <Button size="sm" variant="quiet" disabled={!found} onClick={() => go(true)}>
              Kopieren
            </Button>
          ) : null}
          <Button size="sm" disabled={!found} onClick={() => go(false)}>
            {copied ? 'Verbinden' : 'Migrieren'}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}

/* -- One title ------------------------------------------------------------------------------------------- */

/**
 * A title from its web address (1.2.20, „auf mobile direkt von der Adresse ohne Laden lesen“): the app finds the
 * installed source of that site and the title in it; the title page opens with its chapters to read online, the
 * chapter itself in the reader when the address named one. Nothing is downloaded.
 */
function AddressPage({
  url,
  sourceOf,
  onBack,
  onSearch,
  onOpen,
}: {
  url: string
  sourceOf: (id: string) => QSource | undefined
  onBack: () => void
  onSearch: (query: string) => void
  onOpen: (source: QSource, preloaded: Preloaded, chapter: string | null) => void
}) {
  const [problem, setProblem] = useState<string | null>(null)
  const [noSource, setNoSource] = useState(false)
  const langs = useLanguages((state) => state.langs)
  const host = (() => {
    try {
      return new URL(url).hostname.replace(/^www\./, '')
    } catch {
      return url
    }
  })()
  // The words of the address's last part, for a search when the address itself leads nowhere.
  const words = (() => {
    try {
      const parts = new URL(url).pathname.split('/').filter((part) => /\p{L}/u.test(part) && !/^(ch|chapter|kapitel|ep|episode)[-_]?\d/i.test(part))
      return decodeURIComponent(parts[parts.length - 1] ?? '')
        .replace(/[-_+]+/g, ' ')
        .replace(/\.[a-z]{2,5}$/i, '')
        .trim()
    } catch {
      return ''
    }
  })()
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    quellen
      .openUrl(url, langs)
      .then((found) => {
        const source = sourceOf(found.source)
        if (!source) throw new QuellenError('no-source')
        onOpen(source, { manga: found.manga, chapters: found.chapters, dir: found.dir }, found.chapter)
      })
      .catch((error) => {
        setNoSource(error instanceof QuellenError && error.code === 'url-no-source')
        setProblem(isRejected(error) ? 'Eine Adresse öffnen kann Sondra erst ab 1.2.20. Aktualisieren Sie die App (oben „Nach Updates suchen“) — oder suchen Sie den Titel.' : problemText(error))
      })
    // Once per address (the page has a key for it).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <section className="flex flex-col gap-[20px]" aria-label="Adresse öffnen" data-quellen-adresse>
      <BackLink label="Quellen" onClick={onBack} />
      <div className="flex flex-col gap-[6px]">
        <h2 className="display-md">Adresse öffnen</h2>
        <p className="m-0 break-all font-mono text-small text-prose">{url}</p>
      </div>
      {problem ? (
        <>
          <Notice tone="warn">{problem}</Notice>
          <div className="flex flex-wrap gap-[8px]">
            {words ? (
              <Button size="sm" onClick={() => onSearch(words)}>
                „{words}“ in allen Quellen suchen
              </Button>
            ) : null}
            {noSource ? (
              <Button size="sm" variant="quiet" onClick={onBack}>
                Zu den Erweiterungen
              </Button>
            ) : null}
          </div>
        </>
      ) : (
        <p role="status" className="m-0 flex items-center gap-[8px] text-body text-prose">
          <span aria-hidden className="size-[6px] animate-pulse rounded-pill bg-ink" />
          Sucht den Titel auf <span className="font-mono text-ink">{host}</span> …
        </p>
      )}
    </section>
  )
}

function MangaPage({
  source,
  manga,
  preloaded,
  openChapter,
  note,
  jobs,
  onBack,
  onMigrate,
}: {
  source: QSource
  manga: QManga
  preloaded?: Preloaded
  /** A chapter to open in the reader at once (the address named it). */
  openChapter?: string
  note?: string
  jobs: QJob[]
  onBack: () => void
  onMigrate: (from: MigrateFrom) => void
}) {
  const [details, setDetails] = useState<QManga>(preloaded?.manga ?? manga)
  const [chapters, setChapters] = useState<QChapter[] | null>(preloaded?.chapters ?? null)
  const [problem, setProblem] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [newestFirst, setNewestFirst] = useState(true)
  const [reading, setReading] = useState<{ root: MangaRoot; series: Series; start: number } | null>(null)
  const [opening, setOpening] = useState(false)
  const [readSet, setReadSet] = useState<Set<string>>(new Set())
  const [longText, setLongText] = useState(false)
  // 1.2.19: the title's folder as the app lists it; an older app does not say, and then nothing here can check or delete.
  const [dir, setDir] = useState<string | null>(preloaded?.dir ?? null)
  const [checking, setChecking] = useState<string | null>(null)
  const [checkNote, setCheckNote] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<QChapter[] | null>(null)
  const [tracking, setTracking] = useState(false)
  const [covering, setCovering] = useState(false)
  const autoChecked = useRef(false)
  const book = useBooks((state) => findBook(source.id, manga.url, state.books))
  const label = sourceLabel(source)

  const load = useCallback(async () => {
    setProblem(null)
    try {
      const found = await quellen.manga(source.id, manga)
      setDetails(found.manga)
      setChapters(found.chapters)
      setDir(found.dir ?? null)
      takeUpTo(source.id, manga.url, found.manga.title, found.chapters)
      setReadSet(readChapters(found.manga.title, found.chapters))
      sawBook(source.id, manga.url, found.chapters.length, found.manga)
    } catch (error) {
      setProblem(problemText(error))
    }
  }, [source.id, manga])

  // Asked already (from an address): shown as it came, and what is read marked; asked again only when something changes.
  const fromAddress = useRef(Boolean(preloaded))
  useEffect(() => {
    if (fromAddress.current && preloaded) {
      fromAddress.current = false
      takeUpTo(source.id, manga.url, preloaded.manga.title, preloaded.chapters)
      setReadSet(readChapters(preloaded.manga.title, preloaded.chapters))
      sawBook(source.id, manga.url, preloaded.chapters.length, preloaded.manga)
      return
    }
    void load()
  }, [load, preloaded, source.id, manga.url])
  // A chapter that came down (or went to Drive) is asked again: the page then says where it lies.
  const doneHere = jobs.filter((job) => job.source === source.id && job.title === (details.title || manga.title) && job.state === 'done').length
  useEffect(() => {
    if (doneHere > 0) void load()
  }, [doneHere, load])
  useEffect(() => onSentToDrive(() => void load()), [load])
  // Once per visit, quietly: does the list still say the truth about this title (phone, and Drive when signed in)?
  useEffect(() => {
    if (!dir || autoChecked.current) return
    autoChecked.current = true
    void checkKept(dir)
      .then((result) => (result.phone + result.drive > 0 ? load() : undefined))
      .catch(() => undefined)
  }, [dir, load])

  // A chapter counts as kept once its job is done in this session too.
  const jobOf = (chapter: QChapter) => [...jobs].reverse().find((job) => job.source === source.id && job.url === chapter.url)
  const isKept = (chapter: QChapter) => chapter.kept || jobOf(chapter)?.state === 'done'
  const waiting = (chapter: QChapter) => ['queued', 'running'].includes(jobOf(chapter)?.state ?? '')
  const missing = (chapters ?? []).filter((chapter) => !isKept(chapter) && !waiting(chapter))
  const unreadMissing = missing.filter((chapter) => !readSet.has(chapter.url))
  const ordered = chapters ? (newestFirst ? chapters : [...chapters].reverse()) : []
  // The next to read: oldest first, the first not read to the end after the last one read.
  const oldestFirst = chapters ? [...chapters].reverse() : []
  const lastRead = oldestFirst.reduce((at, chapter, index) => (readSet.has(chapter.url) ? index : at), -1)
  const next = oldestFirst.slice(lastRead + 1).find((chapter) => !readSet.has(chapter.url)) ?? (lastRead < 0 ? oldestFirst[0] : undefined)
  const nextFive = oldestFirst.slice(lastRead + 1).filter((chapter) => !isKept(chapter) && !waiting(chapter)).slice(0, 5)

  /** Into the queue; false when the app did not take it (the page says why). */
  const download = async (list: QChapter[]): Promise<boolean> => {
    if (list.length === 0) return false
    setSending(true)
    setProblem(null)
    try {
      // Oldest first, so the queue reads in order.
      // `direct`: under „Nur Google Drive“ the app sends it straight to Drive, nothing on the phone (1.2.18).
      const direct = await directToDrive()
      await quellen.download(source.id, details, [...list].sort((a, b) => a.number - b.number), direct)
      if (direct) void feedAppDrive()
      return true
    } catch (error) {
      setProblem(problemText(error))
      return false
    } finally {
      setSending(false)
    }
  }

  const read = async (chapter: QChapter) => {
    if (!chapters) return
    setOpening(true)
    try {
      // Chapters done in this session are on the phone too: the list is asked again so they are read from there.
      const fresh = jobs.some((job) => job.source === source.id && job.state === 'done') ? await quellen.manga(source.id, details).then((a) => a.chapters).catch(() => chapters) : chapters
      const { root, series } = await openTitle(source, label, details, fresh)
      const start = Math.max(0, series.chapters.findIndex((item) => item.id === chapter.url))
      // Read from the source: asked here first, so an app that cannot says so on the page, not in the reader.
      const target = series.chapters[start]
      if (target?.path.startsWith('online:')) await quellen.pages(source.id, chapter.url, chapter.memo)
      setReading({ root, series, start })
    } catch (error) {
      setProblem(isRejected(error) ? 'Direkt aus der Quelle lesen kann Sondra erst ab 1.2.13. Aktualisieren Sie die App (oben „Nach Updates suchen“) — oder laden Sie das Kapitel aufs Handy.' : problemText(error))
    } finally {
      setOpening(false)
    }
  }

  // The address named a chapter: it opens in the reader at once, from the source, nothing downloaded (1.2.20).
  const openedChapter = useRef(false)
  useEffect(() => {
    if (!openChapter || openedChapter.current || !chapters) return
    const chapter = chapters.find((item) => item.url === openChapter)
    if (!chapter) return
    openedChapter.current = true
    void read(chapter)
    // `read` is this render's; once is all this does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openChapter, chapters])

  // The title as „Lesen“ knows a series: what is marked here goes to Comick under the same name.
  const series = useMemo(() => asSeries(source, label, details, chapters ?? []), [source, label, details, chapters])
  const refreshRead = () => chapters && setReadSet(readChapters(details.title, chapters))
  const marking = useMarking(series, refreshRead)
  const mark = (list: QChapter[], value: boolean, upTo = false) => {
    const wanted = new Set(list.map((chapter) => chapter.url))
    marking.mark(series.chapters.filter((chapter) => wanted.has(chapter.id)), value, upTo)
  }
  // A linked title takes over what Comick knows by itself, and one that is kept is looked for there — as the library does
  // for its series. One only looked at stays out of it: nothing browsed lands in anybody's list.
  const comickOn = useComick((state) => comickConnected(state.settings))
  const comickAsked = useRef(false)
  useEffect(() => {
    if (!comickOn || comickAsked.current || series.chapters.length === 0 || !(book || comickLinkOf(series.title))) return
    comickAsked.current = true
    void syncComickLibrary([series], readStands()).then(refreshRead)
    // `refreshRead` is this render's; once per visit is all this does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comickOn, series, book])

  const toggleKeep = () => {
    if (book) dropBook(source.id, manga.url)
    else keepBook(source, label, details, chapters?.length)
  }

  // What lies somewhere (phone or Drive) and can go; only with an app that names its paths (1.2.19).
  const deletable = (chapter: QChapter) => Boolean(dir && chapter.kept && chapter.file)
  const pick = useBulkPick(ordered.map((chapter) => chapter.url))
  const chosen = ordered.filter((chapter) => pick.chosen.has(chapter.url))

  const toLoad = chosen.filter((chapter) => !isKept(chapter) && !waiting(chapter))
  const toDelete = chosen.filter(deletable)
  /** Marked from the dock: said there, with the way back, instead of in the line at the foot of the list. */
  const markChosen = (list: QChapter[], read: boolean, upTo = false): BulkDone => {
    const names = new Set(list.map((chapter) => chapter.name))
    const done = markChapters(series, series.chapters.filter((chapter) => names.has(chapter.title)), read)
    refreshRead()
    if (read) reportMarked(series)
    if (done.count === 0) return { said: upTo ? 'Bis hier war schon alles gelesen.' : 'Daran war nichts zu ändern.' }
    return { said: `${countOf(done.count, 'Ein Kapitel', 'Kapitel')} als ${read ? 'gelesen' : 'ungelesen'} markiert.`, undo: () => (done.undo(), refreshRead()) }
  }
  const chapterActions: BulkAction[] = [
    {
      id: 'load',
      label: toLoad.length > 0 ? `Laden (${toLoad.length})` : 'Laden',
      glyph: BULK_GLYPHS.load,
      off: sending || toLoad.length === 0,
      run: async () => {
        const count = toLoad.length
        if (!(await download(toLoad))) return null
        pick.stop()
        return { said: `${countOf(count, 'Ein Kapitel ist', 'Kapitel sind')} in der Schlange.` }
      },
    },
    { id: 'seen', label: 'Gelesen', glyph: BULK_GLYPHS.seen, run: () => markChosen(chosen, true) },
    { id: 'unseen', label: 'Ungelesen', glyph: BULK_GLYPHS.unseen, run: () => markChosen(chosen, false) },
    ...(chosen.length === 1
      ? [
          {
            id: 'upTo',
            label: 'Bis hier',
            title: 'Bis hier gelesen',
            glyph: BULK_GLYPHS.upTo,
            run: () => {
              const answer = markChosen(oldestFirst.slice(0, oldestFirst.indexOf(chosen[0]) + 1), true, true)
              pick.stop()
              return answer
            },
          },
        ]
      : []),
    ...(dir ? [{ id: 'delete', label: toDelete.length > 0 ? `Löschen (${toDelete.length})` : 'Löschen', title: 'Löschen …', glyph: BULK_GLYPHS.remove, off: toDelete.length === 0, run: () => setDeleting(toDelete) }] : []),
  ]

  const checkOne = async (chapter: QChapter) => {
    if (!chapter.file) return
    setChecking(chapter.url)
    setCheckNote(null)
    try {
      const result = await checkChapter(chapter.file)
      setCheckNote(`${chapter.name}: ${checkText(result)}`)
      await load()
    } catch (error) {
      setProblem(problemText(error))
    }
    setChecking(null)
  }
  const checkAll = async () => {
    if (!dir) return
    setChecking('*')
    setCheckNote(null)
    try {
      setCheckNote(checkText(await checkKept(dir)))
      await load()
    } catch (error) {
      setProblem(problemText(error))
    }
    setChecking(null)
  }

  const migrateFrom = (): MigrateFrom => ({
    title: details.title,
    book: book ?? undefined,
    readNumbers: chapters ? readNumbersOf(details.title, chapters) : [],
  })

  return (
    <section className="flex flex-col gap-[24px]" aria-label={details.title}>
      <BackLink label="Quellen" onClick={onBack} />
      {note ? <Notice>{note}</Notice> : null}
      <header className="grid grid-cols-[104px_minmax(0,1fr)] gap-x-[16px] gap-y-[14px] sm:grid-cols-[176px_minmax(0,1fr)] sm:gap-x-[28px]">
        {book ? <BookCover book={{ ...book, thumbnail: details.thumbnail ?? book.thumbnail }} /> : <Poster source={source.id} manga={details} />}
        <div className="flex min-w-0 flex-col gap-[8px]">
          <h2 className="display-md break-words">{details.title}</h2>
          <p className="text-small text-prose">
            {[label, details.author || details.artist ? [...new Set([details.author, details.artist].filter(Boolean))].join(', ') : null].filter(Boolean).join(' · ')}
          </p>
          {details.genre ? <p className="text-small text-muted">{details.genre}</p> : null}
          {details.description ? (
            <div className="hidden sm:block">
              <p className={`max-w-[72ch] whitespace-pre-line text-small text-prose ${longText ? '' : 'line-clamp-4'}`}>{details.description}</p>
              {details.description.length > 280 ? (
                <button type="button" onClick={() => setLongText((on) => !on)} className="press text-small text-prose underline decoration-rule hover:text-ink">
                  {longText ? 'Weniger' : 'Mehr lesen'}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
        {details.description ? (
          <div className="col-span-2 sm:hidden">
            <p className={`whitespace-pre-line text-small text-prose ${longText ? '' : 'line-clamp-3'}`}>{details.description}</p>
            {details.description.length > 160 ? (
              <button type="button" onClick={() => setLongText((on) => !on)} className="press text-small text-prose underline decoration-rule hover:text-ink">
                {longText ? 'Weniger' : 'Mehr lesen'}
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="col-span-2 flex flex-wrap items-center gap-[8px] sm:col-start-2">
          {next ? (
            <Button className="w-full sm:w-auto" disabled={opening} onClick={() => void read(next)} data-read-next>
              {opening ? 'Wird geöffnet …' : `${lastRead >= 0 ? 'Weiterlesen' : 'Lesen'}: ${next.name}`}
            </Button>
          ) : null}
          <Button variant={book ? 'quiet' : 'primary'} aria-pressed={Boolean(book)} onClick={toggleKeep} data-keep>
            {book ? '✓ Gemerkt' : 'Merken'}
          </Button>
          <Button variant="quiet" disabled={sending || missing.length === 0 || !chapters} onClick={() => void download(missing)}>
            {!chapters ? 'Alle laden' : missing.length > 0 ? `Alle laden (${missing.length})` : chapters.every(isKept) ? 'Alle geladen' : 'Wird geladen …'}
          </Button>
          <MoreMenu align="left" size="md">
            <MenuItem onClick={() => setTracking(true)}>Tracking (Comick) …</MenuItem>
            {book ? <MenuItem onClick={() => setCovering(true)}>Cover suchen …</MenuItem> : null}
            <MenuItem onClick={() => onMigrate(migrateFrom())}>Migrieren …</MenuItem>
            {nextFive.length > 0 ? <MenuItem onClick={() => void download(nextFive)}>Nächste {nextFive.length} laden</MenuItem> : null}
            {unreadMissing.length > 0 && unreadMissing.length !== missing.length ? <MenuItem onClick={() => void download(unreadMissing)}>Ungelesene laden ({unreadMissing.length})</MenuItem> : null}
            {chapters && chapters.length > 0 ? <MenuItem onClick={() => mark(chapters, true)}>Alle als gelesen markieren</MenuItem> : null}
            {chapters && readSet.size > 0 ? <MenuItem onClick={() => mark(chapters, false)}>Alle als ungelesen markieren</MenuItem> : null}
            {chapters && chapters.length > 0 ? <MenuItem onClick={pick.start}>Kapitel auswählen</MenuItem> : null}
            {dir && chapters?.some(deletable) ? <MenuItem onClick={() => setDeleting(chapters.filter(deletable))}>Geladene löschen … ({chapters.filter(deletable).length})</MenuItem> : null}
            {dir ? <MenuItem onClick={() => void checkAll()}>Stand prüfen (Handy und Drive)</MenuItem> : null}
            {details.web ? (
              <MenuItem onClick={() => openLink(details.web)}>Im Browser öffnen</MenuItem>
            ) : null}
          </MoreMenu>
        </div>
      </header>

      {problem ? (
        <Notice tone="warn">
          {problem}{' '}
          <button type="button" className="underline decoration-rule hover:decoration-ink" onClick={() => void load()}>
            Erneut versuchen
          </button>
        </Notice>
      ) : null}

      {checking === '*' ? <p className="text-small text-muted" role="status">Prüft Handy und Drive …</p> : null}
      {checkNote ? (
        <p className="text-small text-prose" role="status" data-quellen-geprueft>
          {checkNote}
        </p>
      ) : null}

      {!chapters && !problem ? <Loading className="py-[8px]">Kapitel werden geladen …</Loading> : null}

      {chapters ? (
        <div className="flex flex-col gap-[12px]">
          <div className="flex flex-wrap items-baseline justify-between gap-[12px] border-b border-line pb-[10px]">
            <h3 className="flex items-baseline gap-[10px] text-subheading text-ink">
              Kapitel
              <span className="value text-small text-muted">
                {chapters.length}
                {readSet.size > 0 ? ` · ${readSet.size} gelesen` : ''}
                {chapters.some(isKept) ? ` · ${chapters.filter(isKept).length} geladen` : ''}
              </span>
            </h3>
            <span className="flex flex-wrap items-center gap-[14px]">
              <button type="button" onClick={() => setNewestFirst((on) => !on)} className="press text-small text-prose underline decoration-rule hover:text-ink">
                {newestFirst ? 'Älteste zuerst' : 'Neueste zuerst'}
              </button>
              {chapters.length > 1 ? <PickButton pick={pick} /> : null}
            </span>
          </div>
          {chapters.length === 0 ? <p className="text-body text-prose">Diese Quelle nennt keine Kapitel.</p> : null}
          <ul className="m-0 flex max-w-none list-none flex-col p-0" {...pick.capture}>
            {ordered.map((chapter) => {
              const job = jobOf(chapter)
              const kept = isKept(chapter)
              const done = readSet.has(chapter.url)
              const picked = pick.chosen.has(chapter.url)
              return (
                <li
                  key={chapter.url}
                  className={`cv-row flex max-w-none items-center gap-[8px] border-b border-line ${picked ? 'bg-panel-soft' : ''}`}
                  data-chapter={chapter.name}
                  data-pick={chapter.url}
                  data-chosen={picked ? '' : undefined}
                >
                  {pick.active ? null : (
                    <button
                      type="button"
                      onClick={() => mark([chapter], !done)}
                      aria-label={done ? `${chapter.name} als ungelesen markieren` : `${chapter.name} als gelesen markieren`}
                      title={done ? 'Als ungelesen markieren' : 'Als gelesen markieren'}
                      className="press group/tick -mr-[8px] grid h-[44px] w-[36px] shrink-0 place-items-center"
                    >
                      <span className={`grid size-[20px] place-items-center rounded-pill ${done ? 'bg-ink text-on-ink' : 'text-transparent ring-1 ring-inset ring-rule group-hover/tick:text-ink'}`}>
                        <TickIcon />
                      </span>
                    </button>
                  )}
                  <button type="button" disabled={opening} onClick={() => void read(chapter)} className="press flex min-w-0 flex-1 items-center gap-[12px] px-[4px] py-[10px] text-left hover:bg-panel-soft" data-read-chapter>
                    {pick.active ? (
                      <span aria-hidden className={`grid size-[24px] shrink-0 place-items-center [clip-path:var(--shape-flower)] ${picked ? 'bg-ink text-on-ink' : 'bg-panel-mid'}`}>
                        {picked ? <TickIcon /> : null}
                      </span>
                    ) : null}
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className={`truncate text-small ${done ? 'text-muted' : 'font-medium text-ink'}`}>{chapter.name}</span>
                      <span className="truncate text-micro text-muted">
                        {[done ? 'gelesen' : null, chapter.scanlator, chapter.date > 0 ? new Date(chapter.date).toLocaleDateString('de-CH') : null].filter(Boolean).join(' · ') || ' '}
                      </span>
                      {job?.state === 'failed' ? <span className="text-micro text-ink">! {job.error ? problemText(jobProblem(job)) : 'Nicht geladen'}</span> : null}
                    </span>
                  </button>
                  {kept && deletable(chapter) && !pick.active ? (
                    <span className="shrink-0" data-where={chapter.where ?? 'phone'} data-also-drive={chapter.drive && chapter.where !== 'drive' ? '' : undefined}>
                      <MoreMenu label={checking === chapter.url ? 'Prüft …' : keptText(chapter)}>
                        <MenuItem onClick={() => void checkOne(chapter)}>In Drive nachsehen</MenuItem>
                        <MenuItem onClick={() => setDeleting([chapter])}>Löschen …</MenuItem>
                      </MoreMenu>
                    </span>
                  ) : kept ? (
                    <span className="shrink-0 pr-[4px] text-small text-prose" data-where={chapter.where ?? (chapter.kept ? 'phone' : 'job')}>
                      {chapter.kept ? keptText(chapter) : '✓ Geladen'}
                    </span>
                  ) : job?.state === 'running' ? (
                    <span className="shrink-0 pr-[4px] text-small text-ink">
                      {job.detail === 'drive' || job.detail === 'drive-wait' ? (
                        'Wartet auf Drive'
                      ) : job.detail === 'drive-up' ? (
                        'Nach Drive …'
                      ) : (
                        <span className="font-mono">{job.pages ? `${job.page}/${job.pages}` : '…'}</span>
                      )}
                    </span>
                  ) : job?.state === 'queued' ? (
                    <span className="shrink-0 pr-[4px] text-small text-muted">Wartet</span>
                  ) : (
                    <Button size="sm" variant="quiet" disabled={sending} onClick={() => void download([chapter])}>
                      {job?.state === 'failed' ? 'Erneut' : 'Laden'}
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>
          <BulkDock pick={pick} total={ordered.length} label="Ausgewählte Kapitel" actions={chapterActions} />
          {pick.active ? null : <MarkedDock marking={marking} />}
        </div>
      ) : null}

      <Dialog open={tracking} onClose={() => setTracking(false)} title="Tracking" size="md">
        {tracking ? <SeriesTracking series={series} onChanged={refreshRead} /> : null}
      </Dialog>
      {covering && book ? <BookCoverSearch book={book} onClose={() => setCovering(false)} /> : null}

      {deleting ? (
        <DeleteChapters
          chapters={deleting}
          onClose={() => setDeleting(null)}
          onDone={(text) => {
            setDeleting(null)
            setCheckNote(text)
            pick.stop()
            void load()
          }}
        />
      ) : null}

      {reading ? (
        <MangaReader
          root={reading.root}
          series={reading.series}
          chapters={reading.series.chapters}
          start={reading.start}
          onClose={() => {
            setReading(null)
            if (chapters) setReadSet(readChapters(details.title, chapters))
          }}
        />
      ) : null}
    </section>
  )
}

const TickIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden className="size-[12px]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3.5 8.5l3 3 6-7" />
  </svg>
)

/** Where a kept chapter lies, in words. */
function keptText(chapter: QChapter): string {
  if (chapter.where === 'drive') return '✓ In Drive'
  return chapter.drive ? '✓ Handy und Drive' : '✓ Auf dem Handy'
}

/**
 * Deleting chapters (1.2.19): from the phone, from Drive („Sondra/Lesen“, into Drive's own bin), or both. What was
 * read stays read — the state belongs to the title and the chapter's name, not to the file.
 */
function DeleteChapters({ chapters, onClose, onDone }: { chapters: QChapter[]; onClose: () => void; onDone: (text: string) => void }) {
  const signedIn = useDrive(() => driveReadable())
  const onPhone = chapters.filter((chapter) => chapter.where !== 'drive')
  const inDrive = chapters.filter((chapter) => chapter.where === 'drive' || chapter.drive)
  const [phone, setPhone] = useState(onPhone.length > 0)
  const [drive, setDrive] = useState(inDrive.length > 0)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const count = (n: number) => (n === 1 ? 'ein Kapitel' : `${n} Kapitel`)
  const one = chapters.length === 1 ? chapters[0].name : null

  const go = async () => {
    setBusy(true)
    setProblem(null)
    try {
      const paths = chapters.map((chapter) => chapter.file).filter((file): file is string => Boolean(file))
      const result = await deleteChapters(paths, { phone, drive: drive && signedIn })
      const parts = [result.deleted === 1 ? 'Ein Kapitel gelöscht.' : `${result.deleted} Kapitel gelöscht.`]
      if (result.phoneFailed > 0) parts.push(`${count(result.phoneFailed)} liess Android nicht vom Handy löschen.`)
      if (result.driveFailed > 0) parts.push(`${count(result.driveFailed)} nahm Drive nicht in den Papierkorb.`)
      onDone(parts.join(' '))
    } catch (error) {
      setProblem(isRejected(error) ? 'Löschen kann Sondra erst ab 1.2.19 — aktualisieren Sie die App.' : problemText(error))
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={busy ? () => undefined : onClose} title={one ? `„${one}“ löschen` : `${chapters.length} Kapitel löschen`} size="md">
      <div className="flex flex-col gap-[18px]" data-quellen-loeschen>
        <div className="flex flex-col gap-[10px]">
          {onPhone.length > 0 ? (
            <Toggle label={`Vom Handy (${count(onPhone.length)})`} hint="Aus „Download/Sondra/Lesen“." checked={phone} onChange={setPhone} disabled={busy} />
          ) : null}
          {inDrive.length > 0 ? (
            <Toggle
              label={`Aus Google Drive (${count(inDrive.length)})`}
              hint={signedIn ? 'In den Papierkorb von Drive — 30 Tage lang wiederherstellbar.' : 'Drive ist nicht angemeldet (oben „Drive anmelden“) — dort bleibt es.'}
              checked={drive && signedIn}
              onChange={setDrive}
              disabled={busy || !signedIn}
            />
          ) : null}
        </div>
        <p className="text-small text-prose">Gelesen bleibt gelesen. Wieder laden lässt sich ein Kapitel jederzeit aus der Quelle.</p>
        {problem ? <Notice tone="warn">{problem}</Notice> : null}
        <div className="flex flex-wrap justify-end gap-[8px]">
          <Button size="sm" variant="quiet" disabled={busy} onClick={onClose}>
            Abbrechen
          </Button>
          <Button size="sm" disabled={busy || !(phone && onPhone.length > 0) && !(drive && signedIn && inDrive.length > 0)} onClick={() => void go()} data-quellen-loeschen-ja>
            {busy ? 'Löscht …' : 'Löschen'}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}

/* -- Downloads ------------------------------------------------------------------------------------------- */

function JobsBar({ jobs, onLibrary, onCleared }: { jobs: QJob[]; onLibrary: () => void; onCleared: () => void }) {
  const open = jobs.filter((job) => job.state === 'queued' || job.state === 'running')
  const runningAll = jobs.filter((job) => job.state === 'running')
  const running = runningAll[0]
  const done = jobs.filter((job) => job.state === 'done').length
  const failed = jobs.filter((job) => job.state === 'failed')
  const [hidden, setHidden] = useState(false)
  const [outdated, setOutdated] = useState(false)
  // A new download shows the bar again.
  useEffect(() => {
    if (open.length > 0) setHidden(false)
  }, [open.length])
  if (hidden || (open.length === 0 && done === 0 && failed.length === 0)) return null

  const close = () => {
    setHidden(true)
    void quellen
      .clearJobs()
      .then(onCleared)
      .catch(() => undefined)
  }
  const retry = async () => {
    try {
      await quellen.retry()
    } catch (error) {
      if (isRejected(error)) setOutdated(true)
    }
  }
  const reason = failed[0]?.error ? problemText(jobProblem(failed[0])) : null

  return (
    <div
      role="status"
      className="dock fixed inset-x-[12px] bottom-[max(12px,var(--edge-bottom))] z-30 mx-auto flex max-w-[560px] flex-col gap-[8px] rounded-card bg-raised px-[16px] py-[12px] shadow-[var(--shadow-lift)] ring-1 ring-rule"
      data-quellen-jobs
    >
      <div className="flex items-center gap-[12px]">
        <div className="min-w-0 flex-1">
          {open.length > 0 ? (
            <>
              <p className="truncate text-small font-semibold text-ink">
                Lädt {open.length} Kapitel{failed.length > 0 ? ` · ${failed.length} nicht geladen` : ''}
              </p>
              <p className="truncate text-small text-prose">
                {running ? `${running.title} · ${running.chapter}` : 'Wartet …'}
                {running?.detail === 'drive' || running?.detail === 'drive-wait' ? ' · wartet auf Drive' : running?.detail === 'drive-up' ? ' · nach Drive' : running?.pages ? <span className="font-mono"> {` ${running.page}/${running.pages}`}</span> : null}
                {runningAll.length > 1 ? ` und ${runningAll.length - 1} weitere` : ''}
              </p>
            </>
          ) : (
            <p className="text-small text-ink" data-jobs-summary>
              {failed.length === 0
                ? done === 1
                  ? 'Ein Kapitel geladen.'
                  : `${done} Kapitel geladen.`
                : done === 0
                  ? failed.length === 1
                    ? 'Ein Kapitel nicht geladen.'
                    : `${failed.length} Kapitel nicht geladen.`
                  : `${done} geladen, ${failed.length} nicht geladen.`}
            </p>
          )}
        </div>
        {open.length > 0 ? (
          <Button size="sm" variant="quiet" onClick={() => void quellen.cancel()}>
            Abbrechen
          </Button>
        ) : (
          <button type="button" aria-label="Schliessen" onClick={close} className="press rounded-pill px-[8px] py-[4px] text-prose hover:text-ink">
            ×
          </button>
        )}
      </div>
      {failed.length > 0 && open.length === 0 ? (
        <>
          {reason ? (
            <p className="text-small text-prose" data-jobs-reason>
              ! {failed[0].chapter}: {reason}
            </p>
          ) : null}
          {outdated ? <p className="text-small text-ink">Diese Fassung der App kann das noch nicht. Aktualisieren Sie Sondra (oben „Nach Updates suchen“).</p> : null}
        </>
      ) : null}
      {open.length === 0 ? (
        <div className="flex flex-wrap gap-[8px]">
          {failed.length > 0 ? (
            <Button size="sm" variant={done > 0 ? 'quiet' : 'primary'} onClick={() => void retry()}>
              Erneut versuchen
            </Button>
          ) : null}
          {done > 0 ? (
            <Button size="sm" onClick={onLibrary}>
              In „Lesen“ öffnen
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
