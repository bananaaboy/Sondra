/**
 * „Gemerkt“ in „Quellen“ (1.3.17): the titles kept from a source and those copied from Comick, on one shelf — found
 * again by name, stand or where they came from, and changed many at once. In the Android app it stands over the sources;
 * on the website and in the Windows app, where no source runs, it is what „Quellen“ consists of (`QuellenLite`).
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react'

import { COMICK_SOURCE, dropBooks, reloadBooks, useBooks, type QBook } from '../../../lib/quellenLibrary'
import { comickConnected, comickLinkOf, pushComickMeta, useComick } from '../../../lib/comick'
import type { CoverJob } from '../../../lib/coverSources'
import { currentStandPrefix, isFinished, readStands, seriesKey, type Chapter } from '../../../lib/manga'
import { displayName, lesenTitles, READ_STATUS_OPTIONS, setManySeriesPrefs, setSeriesPrefs, useSeriesPrefs, type ReadStatus, type SeriesPrefs } from '../../../lib/mangaSeries'
import { pictureUrl, QUELLEN_HERE } from '../../../lib/quellen'
import { useCoversShown, useLesenShown } from '../../../lib/profiles'
import { lesenReady } from '../../../lib/sondraDb'
import { later } from '../../../lib/later'
import { BULK_GLYPHS, BulkDock, countOf, Pickable, PickButton, askAction, starsAction, stateAction, tagAction, useBulkPick, type BulkAction, type BulkDone } from '../../BulkEdit'
import { CoverImage } from '../../CoverImage'
import { ChoiceRow } from '../../editor/EditorShell'
import { HeadNote, MenuItem, MenuPart, MoreMenu, NamePoster, Rating, RatingBadge, SeriesHead, StatePills, useGrowingRows } from '../../MerkParts'
import { Glide } from '../../Glide'
import { EmptyState, PageHead } from '../../PageHead'
import { useProfileAction } from '../../Profiles'
import { PAGE_GLYPHS, ShapeArt, stateShape } from '../../ShapeArt'
import { lockAction } from '../../VaultGate'
import { Button, Dialog, Select, TextInput } from '../../ui/primitives'
import { chapterText, ComickLibraryDialog } from './ComickLibrary'
import { SeriesTracking } from './ComickTracking'
import { TwinsLine } from './TwinsLine'

const CoverSearchDialog = later(() => import('../../CoverSearch').then((module) => module.CoverSearchDialog))
const TwinsDialog = later(() => import('./Twins').then((module) => module.TwinsDialog))
const CoverRunDialog = later(() => import('../../CoverSearch').then((module) => module.CoverRunDialog))

/** The series' own cover when one was set in „Lesen“, else the picture it was kept with, else the name. */
export function BookCover({ book, className = 'aspect-[2/3]', children }: { book: QBook; className?: string; children?: ReactNode }) {
  const prefs = useSeriesPrefs((state) => state.map[seriesKey(book.title)])
  const quiet = !useCoversShown()
  const [failed, setFailed] = useState<string[]>([])
  const gone = (address: string) => setFailed((list) => [...list, address])
  // A source's picture is asked for with the source's own headers, which only the app can send; the rest is an address.
  const own = quiet ? null : prefs?.cover ?? null
  const turned = quiet || own || book.source === COMICK_SOURCE ? null : pictureUrl(book.source, book.thumbnail)
  const address = own ?? (quiet || (turned && !failed.includes(turned)) ? null : book.thumbnail)
  return (
    <span className={`relative block w-full overflow-hidden rounded-card bg-panel-mid ${className}`}>
      {address && !failed.includes(address) ? (
        <CoverImage src={address} frame={own ? prefs?.coverFrame : undefined} onError={() => gone(address)} />
      ) : turned && !failed.includes(turned) ? (
        <img src={turned} alt="" loading="lazy" decoding="async" onError={() => gone(turned)} className="size-full object-cover" />
      ) : (
        <NamePoster title={book.title} />
      )}
      {children}
    </span>
  )
}

/** „Cover suchen …“ for a kept title: what is picked is its cover everywhere, its source's own picture if that was picked. */
export function BookCoverSearch({ book, onClose }: { book: QBook; onClose: () => void }) {
  const prefs = useSeriesPrefs((state) => state.map[seriesKey(book.title)]) ?? {}
  return (
    <CoverSearchDialog
      subject={{ of: 'lesen', title: book.title, name: prefs.name, kind: prefs.kind }}
      current={prefs.cover ?? book.thumbnail ?? undefined}
      format="poster"
      onClose={onClose}
      onPick={(cover) => setSeriesPrefs(book.title, { cover: cover === book.thumbnail ? undefined : cover, coverFrame: undefined })}
    />
  )
}

/** How many chapters of each title were read to the end here, in the profile in use. */
export function useReadCounts(): Map<string, number> {
  const stands = readStands()
  const prefix = currentStandPrefix()
  return useMemo(() => {
    const counts = new Map<string, number>()
    for (const [whole, stand] of Object.entries(stands)) {
      if (!isFinished(stand) || !whole.startsWith(prefix) || (!prefix && whole.startsWith('@'))) continue
      const key = whole.slice(prefix.length)
      const title = key.slice(0, key.indexOf('|'))
      counts.set(title, (counts.get(title) ?? 0) + 1)
    }
    return counts
  }, [stands, prefix])
}

/** Where a kept title stands: what was set by hand, else what Comick said, else what is read. */
const stateOfBook = (book: QBook, prefs: SeriesPrefs, read: number): ReadStatus => prefs.status ?? book.state ?? (read > 0 || (book.upTo ?? 0) > 0 ? 'reading' : 'later')

const placeText = (book: QBook, read: number) => (read > 0 ? `${read} gelesen` : book.upTo ? `bis Kapitel ${chapterText(book.upTo)}` : null)

type Origin = 'all' | 'comick' | 'sources'
type Order = 'added' | 'name' | 'place'
/** For the session: coming back from a title, the shelf stands as it was left. */
const kept: { state: ReadStatus | 'all'; origin: Origin; order: Order; query: string } = { state: 'all', origin: 'all', order: 'added', query: '' }

export interface ShelfHands {
  onOpen: (book: QBook) => void
  /** Android app: look the copied titles up in the installed sources. */
  onConnect?: (books: QBook[]) => void
  /** Whether a source for it runs here; without one the title says so. */
  runs?: (book: QBook) => boolean
}

export function KeptShelf({ onOpen, onConnect, runs, aside, empty }: ShelfHands & { /** Beside the heading: „Nach neuen Kapiteln suchen“. */ aside?: ReactNode; empty: ReactNode }) {
  const books = useBooks((state) => state.books)
  // The kept titles as the newest copy has them (IndexedDB may hold a newer list than localStorage).
  useEffect(() => {
    void lesenReady()
      .then(reloadBooks)
      .catch(() => undefined)
  }, [])
  const prefsMap = useSeriesPrefs((state) => state.map)
  const prefsOf = (book: QBook) => prefsMap[seriesKey(book.title)] ?? {}
  const shows = useLesenShown()
  const counts = useReadCounts()
  const readOf = (book: QBook) => counts.get(seriesKey(book.title)) ?? 0

  const [state, setState] = useState(kept.state)
  const [origin, setOrigin] = useState(kept.origin)
  const [order, setOrder] = useState(kept.order)
  const [query, setQuery] = useState(kept.query)
  useEffect(() => {
    Object.assign(kept, { state, origin, order, query })
  }, [state, origin, order, query])

  const visible = books.filter((book) => shows(seriesKey(book.title)))
  const fromComick = visible.filter((book) => book.source === COMICK_SOURCE).length
  const mixed = fromComick > 0 && fromComick < visible.length
  const needle = query.trim().toLowerCase()
  const inOrigin = visible.filter((book) => !mixed || origin === 'all' || (book.source === COMICK_SOURCE) === (origin === 'comick'))
  const stand = (book: QBook) => stateOfBook(book, prefsOf(book), readOf(book))
  const sifted = inOrigin.filter((book) => !needle || `${book.title} ${displayName(book.title, prefsOf(book))} ${book.sourceName} ${(prefsOf(book).tags ?? []).join(' ')}`.toLowerCase().includes(needle))
  // A state whose last title just went elsewhere shows all again rather than nothing.
  const wanted = state === 'all' || sifted.some((book) => stand(book) === state) || needle ? state : 'all'
  const list = sifted.filter((book) => wanted === 'all' || stand(book) === wanted)
  if (order === 'name') list.sort((a, b) => displayName(a.title, prefsOf(a)).localeCompare(displayName(b.title, prefsOf(b)), 'de'))
  else if (order === 'place') list.sort((a, b) => Math.max(b.upTo ?? 0, readOf(b)) - Math.max(a.upTo ?? 0, readOf(a)))

  const idOf = (book: QBook) => `${book.source} ${book.url}`
  const pick = useBulkPick(list.map(idOf))
  const { shown, sentinel } = useGrowingRows(list.length, 90)
  const chosen = visible.filter((book) => pick.chosen.has(idOf(book)))
  const tags = [...new Set(visible.flatMap((book) => prefsOf(book).tags ?? []))].sort((a, b) => a.localeCompare(b, 'de'))
  const [covering, setCovering] = useState<CoverJob[] | null>(null)
  const [news, setNews] = useState<BulkDone | null>(null)
  const [cleaning, setCleaning] = useState(false)

  const change = (patch: (prefs: SeriesPrefs) => Partial<SeriesPrefs> | null, said: (count: string) => string, comick = false): BulkDone => {
    const back = new Map<string, Partial<SeriesPrefs>>()
    const picked = chosen
    const tell = () => {
      if (comick) for (const book of picked) if (back.has(book.title)) pushComickMeta(asSeriesOf(book), readStands())
    }
    setManySeriesPrefs(
      picked.map((book) => book.title),
      (prefs, title) => {
        const next = patch(prefs)
        if (next) back.set(title, Object.fromEntries(Object.keys(next).map((key) => [key, prefs[key as keyof SeriesPrefs]])) as Partial<SeriesPrefs>)
        return next
      },
    )
    tell()
    if (back.size === 0) return { said: 'Daran war nichts zu ändern.' }
    return {
      said: said(countOf(back.size, 'Ein Titel', 'Titel')),
      undo: () => {
        setManySeriesPrefs([...back.keys()], (_prefs, title) => back.get(title) ?? null)
        tell()
      },
    }
  }
  const profileAction = useProfileAction(
    'lesen',
    chosen.map((book) => seriesKey(book.title)),
  )
  const connectable = chosen.filter((book) => book.source === COMICK_SOURCE)
  const actions: BulkAction[] = [
    ...(onConnect ? [{ id: 'connect', label: 'Verbinden', title: 'Mit Quellen verbinden …', glyph: BULK_GLYPHS.link, off: connectable.length === 0, run: () => onConnect(connectable) }] : []),
    stateAction<ReadStatus>(READ_STATUS_OPTIONS, (status, label) => change((prefs) => (prefs.status === status ? null : { status }), (count) => `${count}: ${label}.`, true)),
    starsAction((stars) => change(() => ({ rating: stars || undefined }), (count) => (stars ? `${count}: ${stars === 1 ? 'ein Stern' : `${stars} Sterne`}.` : `${count} ohne Bewertung.`), true)),
    tagAction({
      have: [...new Set(chosen.flatMap((book) => prefsOf(book).tags ?? []))].sort((a, b) => a.localeCompare(b, 'de')),
      known: tags,
      onTag: (tag, on) =>
        change(
          (prefs) => {
            const have = prefs.tags ?? []
            const has = have.some((entry) => entry.toLowerCase() === tag.toLowerCase())
            if (on === has) return null
            return { tags: on ? [...have, tag] : have.filter((entry) => entry.toLowerCase() !== tag.toLowerCase()) }
          },
          (count) => `${count} ${on ? 'mit' : 'ohne'} #${tag}.`,
        ),
    }),
    { id: 'cover', label: 'Cover', title: 'Cover holen …', glyph: BULK_GLYPHS.cover, run: () => setCovering(chosen.map((book) => coverJobOf(book, prefsOf(book)))) },
    lockAction((locked) => change(() => ({ locked: locked || undefined }), (count) => `${count} ${locked ? 'einzeln gesperrt' : 'nicht mehr einzeln gesperrt'}.`)),
    ...(profileAction ? [profileAction] : []),
    askAction({
      question: `${countOf(chosen.length, 'Dieser Titel verschwindet', 'Titel verschwinden')} aus „Gemerkt“, auf jedem Gerät. Gelesenes, Sterne und Notizen bleiben gespeichert, und bei Comick ändert sich nichts.`,
      yes: `${chosen.length} entfernen`,
      onYes: () => {
        const count = chosen.length
        const undo = dropBooks(chosen)
        pick.stop()
        return { said: `${countOf(count, 'Ein Titel ist', 'Titel sind')} nicht mehr gemerkt.`, undo }
      },
    }),
  ]

  return (
    <section className="flex flex-col gap-[16px]" aria-label="Gemerkt" data-quellen-gemerkt>
      <div className="flex flex-wrap items-baseline justify-between gap-x-[16px] gap-y-[6px] border-b border-line pb-[10px]">
        <h3 className="m-0 flex items-baseline gap-[10px] text-subheading text-ink">
          Gemerkt
          {visible.length > 0 ? <span className="value text-small text-muted">{visible.length}</span> : null}
        </h3>
        {visible.length > 0 ? aside : null}
      </div>
      {visible.length === 0 ? (
        empty
      ) : (
        <>
          <TwinsLine onOpen={() => setCleaning(true)} />
          {visible.length > 5 ? (
            <div className="flex flex-wrap items-center justify-between gap-x-[16px] gap-y-[8px] text-small">
              <StatePills<ReadStatus | 'all'>
                value={wanted}
                onChange={setState}
                options={[{ value: 'all', label: 'Alle', count: sifted.length }, ...READ_STATUS_OPTIONS.map((option) => ({ value: option.value, label: option.label, count: sifted.filter((book) => stand(book) === option.value).length }))]}
              />
              <div className="flex w-full flex-wrap items-center gap-[8px] lg:w-auto">
                <TextInput type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Suchen" aria-label="In „Gemerkt“ suchen" className="min-w-0 flex-1 basis-[160px] font-sans sm:w-[200px] sm:flex-none" />
                <MoreMenu pill label="Filter" active={order !== 'added' || (mixed && origin !== 'all')}>
                  <MenuPart label="Ordnen nach">
                    <Select value={order} onChange={(event) => setOrder(event.target.value as Order)} aria-label="Gemerkte Titel ordnen" className="w-full! font-sans text-small">
                      <option value="added">Zuletzt gemerkt</option>
                      <option value="name">Name</option>
                      <option value="place">Am weitesten gelesen</option>
                    </Select>
                  </MenuPart>
                  {mixed ? (
                    <>
                      <MenuItem pressed={origin === 'comick'} onClick={() => setOrigin(origin === 'comick' ? 'all' : 'comick')}>
                        Nur von Comick ({fromComick})
                      </MenuItem>
                      <MenuItem pressed={origin === 'sources'} onClick={() => setOrigin(origin === 'sources' ? 'all' : 'sources')}>
                        Nur aus Quellen ({visible.length - fromComick})
                      </MenuItem>
                    </>
                  ) : null}
                  <MenuItem onClick={() => setCleaning(true)}>Doppelte suchen …</MenuItem>
                </MoreMenu>
                <PickButton pick={pick} />
              </div>
            </div>
          ) : null}
          {list.length === 0 ? <p className="m-0 text-small text-prose">Kein gemerkter Titel passt dazu.</p> : null}
          <div {...pick.capture} className="contents">
            <Glide watch={list.slice(0, shown).map(idOf).join('|')}>
            <ul className="rise-list m-0 grid max-w-none list-none grid-cols-2 gap-x-[12px] gap-y-[20px] p-0 min-[420px]:grid-cols-3 sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))] sm:gap-x-[16px]">
              {list.slice(0, shown).map((book) => {
                const prefs = prefsOf(book)
                const here = book.source === COMICK_SOURCE ? true : runs ? runs(book) : !QUELLEN_HERE
                return (
                  <li key={idOf(book)} className="min-w-0 max-w-none">
                    <Pickable id={idOf(book)} chosen={pick.chosen.has(idOf(book))}>
                      <button type="button" onClick={() => onOpen(book)} className="press group flex w-full min-w-0 flex-col gap-[7px] text-left" data-book={book.title}>
                        <BookCover book={book}>
                          <RatingBadge value={prefs.rating} />
                          {book.fresh ? <span className="absolute left-[8px] top-[8px] rounded-pill bg-ink px-[8px] py-[2px] text-micro font-semibold text-on-ink">{book.fresh} neu</span> : null}
                        </BookCover>
                        <span className="line-clamp-2 text-small font-medium leading-snug text-ink group-hover:underline">{displayName(book.title, prefs)}</span>
                        <span className="-mt-[3px] truncate text-micro text-prose">{[placeText(book, readOf(book)), here ? book.sourceName : `${book.sourceName} · nicht installiert`].filter(Boolean).join(' · ')}</span>
                      </button>
                    </Pickable>
                  </li>
                )
              })}
            </ul>
            </Glide>
          </div>
          {shown < list.length ? (
            <p ref={sentinel} className="m-0 text-small text-prose">
              Noch {list.length - shown} …
            </p>
          ) : null}
        </>
      )}
      <BulkDock pick={pick} total={list.length} label="Ausgewählte Titel" actions={actions} news={news} />
      {covering ? <CoverRunDialog of="lesen" jobs={covering} onClose={() => setCovering(null)} onDone={setNews} /> : null}
      {cleaning ? <TwinsDialog onClose={() => setCleaning(false)} /> : null}
    </section>
  )
}

/** A kept title as the parts that work on a series take it: it has no chapters here. */
const asSeriesOf = (book: QBook) => ({ title: book.title, chapters: [] as Chapter[] })
const coverJobOf = (book: QBook, prefs: SeriesPrefs): CoverJob => ({
  id: `${book.source} ${book.url}`,
  subject: { of: 'lesen', title: book.title, name: prefs.name, kind: prefs.kind },
  before: prefs.cover,
  frame: prefs.coverFrame,
  put: (cover, coverFrame) => setSeriesPrefs(book.title, { cover, coverFrame }),
})

/** The page of a title no source runs for here: copied from Comick, or kept on the phone and seen at the desk. */
export function KeptTitle({ book, onBack, onConnect, onLibrary }: { book: QBook; onBack: () => void; onConnect?: () => void; onLibrary: (title: string) => void }) {
  const prefs = useSeriesPrefs((state) => state.map[seriesKey(book.title)]) ?? {}
  const read = useReadCounts().get(seriesKey(book.title)) ?? 0
  const [looking, setLooking] = useState(false)
  const [tracking, setTracking] = useState(false)
  const connected = useComick((state) => comickConnected(state.settings))
  const link = useComick((state) => state.links) && comickLinkOf(book.title)
  const state = stateOfBook(book, prefs, read)
  const inLibrary = lesenTitles().some((title) => seriesKey(title) === seriesKey(book.title))
  const comick = book.source === COMICK_SOURCE
  const push = () => pushComickMeta(asSeriesOf(book), readStands())
  return (
    <div className="flex flex-col gap-[22px]" data-kept-title={book.title}>
      <SeriesHead
        back="Quellen"
        onBack={onBack}
        poster={<BookCover book={book} className="h-full rounded-none!" />}
        ratio="2 / 3"
        shape={stateShape(state)}
        title={displayName(book.title, prefs)}
        rating={prefs.rating}
        facts={[comick ? 'Aus Comick kopiert' : `Gemerkt aus ${book.sourceName}`, read > 0 ? `${read} hier gelesen` : null]}
        notes={prefs.notes}
        tags={prefs.tags}
        next={book.upTo ? `Gelesen bis Kapitel ${chapterText(book.upTo)}` : read > 0 ? `${read} Kapitel gelesen` : 'Noch nichts gelesen'}
        bar={null}
        counted={comick && book.upTo ? 'So steht es bei Comick.' : ''}
        primary={
          inLibrary ? (
            <Button onClick={() => onLibrary(book.title)}>In der Bibliothek öffnen</Button>
          ) : onConnect ? (
            <Button onClick={onConnect} data-kept-connect>
              Mit einer Quelle verbinden …
            </Button>
          ) : book.web ? (
            <Button variant="quiet" onClick={() => window.open(book.web, '_blank', 'noopener')}>
              Bei Comick ansehen
            </Button>
          ) : null
        }
        actions={
          <>
            {inLibrary && onConnect ? (
              <Button size="sm" variant="quiet" onClick={onConnect}>
                Mit einer Quelle verbinden …
              </Button>
            ) : null}
            <Button size="sm" variant="quiet" onClick={() => setLooking(true)}>
              Cover suchen …
            </Button>
            <MoreMenu align="left">
              {connected ? <MenuItem onClick={() => setTracking(true)}>Tracking (Comick) …</MenuItem> : null}
              {book.web && (inLibrary || onConnect) ? <MenuItem onClick={() => window.open(book.web, '_blank', 'noopener')}>Bei Comick ansehen</MenuItem> : null}
              <MenuItem onClick={() => (dropBooks([book]), onBack())}>Nicht mehr merken</MenuItem>
            </MoreMenu>
          </>
        }
      >
        {inLibrary ? null : (
          <HeadNote>
            {onConnect
              ? comick
                ? 'Comick gibt Ihre Liste heraus, nicht die Kapitel. Verbinden Sie den Titel mit einer Quelle, dann lesen Sie ihn hier — ab dort, wo Sie bei Comick stehen.'
                : `„${book.sourceName}“ ist auf diesem Handy nicht installiert. Installieren Sie die Erweiterung, oder verbinden Sie den Titel mit einer anderen Quelle.`
              : 'Lesen lässt sich der Titel hier, sobald seine Kapitel in Ihrem Ordner oder in „Sondra/Lesen“ in Drive liegen — oder in der Android-App direkt aus einer Quelle.'}
          </HeadNote>
        )}
      </SeriesHead>
      <div className="grid gap-[22px] md:grid-cols-2">
        <div className="flex flex-col gap-[8px]">
          <span className="text-small font-semibold text-ink">Stand</span>
          <ChoiceRow<ReadStatus> value={state} options={READ_STATUS_OPTIONS} onChange={(status) => (setSeriesPrefs(book.title, { status }), push())} />
        </div>
        <div className="flex flex-col gap-[8px]">
          <span className="text-small font-semibold text-ink">Bewertung</span>
          <Rating value={prefs.rating ?? 0} onChange={(rating) => (setSeriesPrefs(book.title, { rating: rating || undefined }), push())} />
          {link && connected ? <span className="text-small text-prose">Stand und Sterne gehen auch an Comick, solange „Stand und Bewertung mitsenden“ an ist.</span> : null}
        </div>
      </div>
      {looking ? (
        <BookCoverSearch book={book} onClose={() => setLooking(false)} />
      ) : null}
      <Dialog open={tracking} onClose={() => setTracking(false)} title="Tracking" size="md">
        {tracking ? <SeriesTracking series={{ id: book.url, title: book.title, source: book.sourceName, dir: '', chapters: [], cover: null }} /> : null}
      </Dialog>
    </div>
  )
}

/**
 * „Quellen“ where no source runs — the website and the Windows app: what is kept, found again and sorted. Shown once
 * there is something to find, or Comick is connected to copy from.
 */
export function QuellenLite({ onLibrary }: { onLibrary: (title: string) => void }) {
  const books = useBooks((state) => state.books)
  const [open, setOpen] = useState<QBook | null>(null)
  const [copying, setCopying] = useState(false)
  const connected = useComick((state) => comickConnected(state.settings))
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [open])
  const live = open ? books.find((book) => book.source === open.source && book.url === open.url) ?? null : null
  if (live) return <KeptTitle book={live} onBack={() => setOpen(null)} onLibrary={onLibrary} />
  const fromComick = books.filter((book) => book.source === COMICK_SOURCE).length
  return (
    <section className="flex flex-col gap-[26px]" aria-label="Quellen">
      <PageHead
        art={<ShapeArt shapes={['cookie9', 'squircle', 'clover']} glyph={PAGE_GLYPHS.lesen} onTint className="size-[68px] sm:size-[92px]" />}
        field={['cookie9', 'clover', 'gem', 'squircle']}
        title="Quellen"
        line="Was Sie bei Comick gespeichert oder in der Android-App gemerkt haben — auf jedem Gerät dasselbe, sobald „Lesen“ über Drive abgleicht."
        facts={books.length > 0 ? [{ value: String(books.length), label: 'gemerkt' }, ...(fromComick > 0 ? [{ value: String(fromComick), label: 'von Comick' }] : [])] : undefined}
        actions={
          <Button size="sm" variant={fromComick > 0 ? 'quiet' : 'primary'} onClick={() => setCopying(true)} data-comick-open>
            {fromComick > 0 ? 'Von Comick auffrischen …' : 'Von Comick kopieren …'}
          </Button>
        }
      />
      <KeptShelf
        onOpen={setOpen}
        empty={
          <EmptyState
            shapes={['cookie5', 'squircle', 'flower']}
            glyph={PAGE_GLYPHS.lesen}
            title="Noch nichts gemerkt."
            actions={<Button onClick={() => setCopying(true)}>{connected ? 'Von Comick kopieren …' : 'Mit Comick anmelden …'}</Button>}
          >
            <p>Holen Sie Ihre Comick-Bibliothek herüber, oder merken Sie Titel in der Android-App — sie stehen dann auch hier.</p>
          </EmptyState>
        }
      />
      {copying ? <ComickLibraryDialog onClose={() => setCopying(false)} onQuellen={() => setCopying(false)} /> : null}
    </section>
  )
}
