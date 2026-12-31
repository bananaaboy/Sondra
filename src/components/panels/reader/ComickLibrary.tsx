/**
 * „Von Comick kopieren“ (1.3.17): everything the person saved at Comick, brought over to Sondra and found in „Quellen“.
 *
 * Comick gives a tracker the list — title, cover, stand, stars, how far it is read — and not the chapters; the window
 * says so before anything is copied. What Sondra has already is named on its row and never doubled, and where Comick
 * does not say whether it gave everything, that is said too.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { comickConnected, comickProblem, fetchComickLibrary, useComick, type ComickTitle } from '../../../lib/comick'
import { chosenAtFirst, compareTitles, connectBooks, copyTitles, type ConnectRun, type CopyRow } from '../../../lib/comickCopy'
import { READ_STATUS_OPTIONS } from '../../../lib/mangaSeries'
import { useBooks, type QBook } from '../../../lib/quellenLibrary'
import type { QSource } from '../../../lib/quellen'
import { haptic } from '../../../lib/haptics'
import { later } from '../../../lib/later'
import { CoverImage } from '../../CoverImage'
import { ProgressBar, Stars, StatePills, useGrowingRows } from '../../MerkParts'
import { EmptyState } from '../../PageHead'
import { Loading, PAGE_GLYPHS } from '../../ShapeArt'
import { Button, Dialog, TextInput } from '../../ui/primitives'
import { ComickAccount } from './ComickTracking'
import { useTwinCount } from './TwinsLine'

const TwinsDialog = later(() => import('./Twins').then((module) => module.TwinsDialog))

/** „12,5“ — a chapter's number as it is written here. */
export const chapterText = (number: number) => String(Math.round(number * 100) / 100).replace('.', ',')

const HERE: Record<CopyRow['here'], string | null> = { copied: 'schon kopiert', source: 'schon gemerkt', library: 'in Ihrer Bibliothek', twice: 'doppelt bei Comick', new: null }

/** The mark of a chosen row, as on the tiles: a check in a flower. */
function Tick({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={`grid size-[24px] shrink-0 place-items-center [clip-path:var(--shape-flower)] ${on ? 'bg-ink text-on-ink' : 'bg-panel-mid text-transparent'}`}>
      <svg viewBox="0 0 16 16" className="size-[11px]" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3.5 8.5l3 3 6-7" />
      </svg>
    </span>
  )
}

function Row({ row, on, onToggle }: { row: CopyRow; on: boolean; onToggle: () => void }) {
  const [broken, setBroken] = useState(false)
  const state = READ_STATUS_OPTIONS.find((option) => option.value === row.state)?.label
  return (
    <li className="max-w-none border-b border-line">
      <button type="button" role="checkbox" aria-checked={on} onClick={onToggle} data-comick-row={row.hid} className="cv-row press flex w-full min-w-0 items-center gap-[12px] px-[4px] py-[8px] text-left hover:bg-panel-soft">
        <Tick on={on} />
        <span className="relative block h-[60px] w-[42px] shrink-0 overflow-hidden rounded-[8px] bg-panel-mid" aria-hidden>
          {row.cover && !broken ? <CoverImage src={row.cover} onError={() => setBroken(true)} /> : <span className="absolute inset-0 grid place-items-center text-body font-semibold text-prose">{row.title.slice(0, 1)}</span>}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
          <span className="line-clamp-2 text-small font-medium leading-snug text-ink sm:line-clamp-1">{row.title}</span>
          <span className="flex flex-wrap items-center gap-x-[8px] text-micro text-prose">
            <span>{[state, row.upTo > 0 ? `bis Kapitel ${chapterText(row.upTo)}` : null].filter(Boolean).join(' · ') || 'ohne Stand'}</span>
            <Stars value={row.stars || undefined} size="size-[10px]" />
            {HERE[row.here] ? <span className="font-medium text-ink sm:hidden">{HERE[row.here]}</span> : null}
            {row.as && row.as !== row.title ? <span className="min-w-0 [overflow-wrap:anywhere]">in Sondra „{row.as}“</span> : null}
          </span>
        </span>
        {/* What Sondra has it as, where that reads differently. */}
        {HERE[row.here] ? <span title={row.as && row.as !== row.title ? `In Sondra: „${row.as}“` : undefined} className="shrink-0 rounded-pill px-[10px] py-[3px] text-micro text-ink ring-1 ring-inset ring-rule max-sm:hidden">{HERE[row.here]}</span> : null}
      </button>
    </li>
  )
}

type Filter = 'all' | 'new' | 'reading' | 'later' | 'paused' | 'done' | 'dropped'

export function ComickLibraryDialog({ onClose, onQuellen, onConnect }: { onClose: () => void; /** Shows what was copied. */ onQuellen?: () => void; /** In the Android app: on to the sources with what was copied. */ onConnect?: () => void }) {
  const connected = useComick((state) => comickConnected(state.settings))
  const [titles, setTitles] = useState<ComickTitle[] | null>(null)
  const [complete, setComplete] = useState(true)
  const [count, setCount] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  const [chosen, setChosen] = useState<Set<string>>(() => new Set())
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [done, setDone] = useState<ReturnType<typeof copyTitles> | null>(null)
  const [cleaning, setCleaning] = useState(false)
  const twins = useTwinCount()
  const running = useRef<AbortController | null>(null)

  const load = useCallback(async () => {
    running.current?.abort()
    const stop = new AbortController()
    running.current = stop
    setProblem(null)
    setTitles(null)
    setCount(0)
    try {
      const got = await fetchComickLibrary(setCount, stop.signal)
      if (stop.signal.aborted) return
      setTitles(got.titles)
      setComplete(got.complete)
      // What is not over here yet is chosen; bringing the rest up to date is a click.
      setChosen(new Set(compareTitles(got.titles).filter(chosenAtFirst).map((row) => row.hid)))
    } catch (error) {
      if (!stop.signal.aborted) setProblem(comickProblem(error))
    }
  }, [])
  useEffect(() => {
    if (connected) void load()
    return () => running.current?.abort()
  }, [connected, load])

  const books = useBooks((state) => state.books)
  // As it was before copying: the rows must not turn to „schon kopiert“ under the result.
  const rows = useMemo(() => (titles ? compareTitles(titles, books) : []), [titles, books])
  const needle = query.trim().toLowerCase()
  const shown = rows.filter((row) => (filter === 'all' || (filter === 'new' ? row.here === 'new' : row.state === filter)) && (!needle || row.title.toLowerCase().includes(needle)))
  const { shown: drawn, sentinel } = useGrowingRows(shown.length, 80)
  const fresh = rows.filter((row) => row.here === 'new').length
  const allOn = shown.length > 0 && shown.every((row) => chosen.has(row.hid))
  const toggle = (hids: string[], on: boolean) =>
    setChosen((have) => {
      const next = new Set(have)
      for (const hid of hids) if (on) next.add(hid)
      else next.delete(hid)
      return next
    })
  const copy = () => {
    const picked = rows.filter((row) => chosen.has(row.hid))
    haptic('success')
    setDone(copyTitles(picked))
  }

  if (cleaning) return <TwinsDialog onClose={() => setCleaning(false)} />
  return (
    <Dialog open onClose={onClose} title="Von Comick kopieren" size="lg">
      <div className="flex flex-col gap-[16px]" data-comick-library>
        {!connected ? (
          <>
            <p className="m-0 max-w-[68ch] text-body text-prose">
              Melden Sie sich bei Comick an. Danach zeigt Sondra alles, was Sie dort gespeichert haben, und Sie wählen, was herüberkommt: Titel, Cover, Stand, Sterne und bis wohin Sie gelesen haben.
            </p>
            <ComickAccount />
          </>
        ) : done ? (
          <EmptyState
            shapes={['flower', 'cookie9', 'squircle']}
            glyph={<path d="M5.5 12.6l4.2 4.2 8.8-9.6" />}
            title={done.added > 0 ? `${done.added === 1 ? 'Ein Titel steht' : `${done.added} Titel stehen`} jetzt unter „Quellen“.` : 'Alles ist auf dem neusten Stand.'}
            actions={
              <>
                {onConnect ? <Button onClick={onConnect}>Mit einer Quelle verbinden …</Button> : null}
                {onQuellen ? (
                  <Button variant={onConnect ? 'quiet' : 'primary'} onClick={onQuellen}>
                    Ansehen
                  </Button>
                ) : null}
                <Button variant="quiet" onClick={onClose}>
                  Fertig
                </Button>
              </>
            }
          >
            <p data-comick-copied>
              {[
                done.updated > 0 ? `${done.updated === 1 ? 'Ein Titel war' : `${done.updated} Titel waren`} schon da und ${done.updated === 1 ? 'ist' : 'sind'} aufgefrischt.` : null,
                done.linked > 0 ? `${done.linked === 1 ? 'Einer stand' : `${done.linked} standen`} schon in Sondra — statt doppelt ${done.linked === 1 ? 'ist er' : 'sind sie'} jetzt mit Comick verknüpft.` : null,
                'Bei Comick hat sich nichts geändert.',
                onConnect ? 'Zum Lesen verbinden Sie die Titel mit einer Ihrer Quellen.' : null,
              ]
                .filter(Boolean)
                .join(' ')}
            </p>
            {twins.sure > 0 ? (
              <p>
                {twins.sure === 1 ? 'Ein Titel steht' : `${twins.sure} Titel stehen`} von früher doppelt da.{' '}
                <button type="button" onClick={() => setCleaning(true)} className="press font-semibold text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink" data-comick-twins>
                  Doppelte aufräumen …
                </button>
              </p>
            ) : null}
          </EmptyState>
        ) : problem ? (
          <EmptyState shapes={['cookie5', 'clover', 'gem']} glyph={PAGE_GLYPHS.lesen} title="Comick gab die Liste nicht heraus." actions={<Button onClick={() => void load()}>Erneut versuchen</Button>}>
            <p role="alert">{problem}</p>
          </EmptyState>
        ) : titles === null ? (
          <Loading>{count > 0 ? `${count} Titel gelesen …` : 'Comick wird gefragt …'}</Loading>
        ) : rows.length === 0 ? (
          <EmptyState shapes={['cookie5', 'clover', 'gem']} glyph={PAGE_GLYPHS.lesen} title="In Ihrer Comick-Bibliothek steht noch nichts.">
            <p>Was Sie dort speichern, holen Sie später an derselben Stelle.</p>
          </EmptyState>
        ) : (
          <>
            <p className="m-0 max-w-[72ch] text-small leading-[1.55] text-prose">
              Kopiert werden Titel, Cover, Stand, Sterne und bis wohin Sie gelesen haben — die Kapitel selbst gibt Comick nicht heraus. Was Sondra schon hat, wird nicht doppelt kopiert, auch wenn es etwas anders heisst; was dort eingetragen ist, bleibt.
              {complete ? '' : ` Comick gab ${rows.length} Titel heraus und sagt nicht, ob das alle sind. Fehlt etwas, liegt es daran.`}
            </p>
            <div className="flex flex-wrap items-center gap-[10px]">
              <StatePills<Filter>
                value={filter}
                onChange={setFilter}
                options={[
                  { value: 'all', label: 'Alle', count: rows.length },
                  { value: 'new', label: 'Noch nicht hier', count: fresh === rows.length ? 0 : fresh },
                  ...READ_STATUS_OPTIONS.map((option) => ({ value: option.value as Filter, label: option.label, count: rows.filter((row) => row.state === option.value).length })),
                ]}
              />
              {rows.length > 8 ? <TextInput type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Suchen" aria-label="In der Comick-Bibliothek suchen" className="min-w-0 flex-1 basis-[180px] font-sans sm:max-w-[240px]" /> : null}
            </div>
            <div className="flex flex-col">
              <div className="flex items-center justify-between gap-[12px] border-b border-line pb-[6px]">
                <button type="button" onClick={() => toggle(shown.map((row) => row.hid), !allOn)} className="press rounded-nav px-[4px] py-[6px] text-small font-semibold text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink">
                  {allOn ? 'Keine auswählen' : 'Alle auswählen'}
                </button>
                <span className="value text-small text-prose" aria-live="polite">
                  {chosen.size} von {rows.length}
                </span>
              </div>
              {shown.length === 0 ? <p className="m-0 py-[18px] text-small text-prose">Kein Titel passt dazu.</p> : null}
              <ul className="m-0 flex max-w-none list-none flex-col p-0" aria-label="Titel bei Comick">
                {shown.slice(0, drawn).map((row) => (
                  <Row key={row.hid} row={row} on={chosen.has(row.hid)} onToggle={() => (haptic('tick'), toggle([row.hid], !chosen.has(row.hid)))} />
                ))}
              </ul>
              {drawn < shown.length ? (
                <p ref={sentinel} className="m-0 py-[12px] text-small text-prose">
                  Noch {shown.length - drawn} …
                </p>
              ) : null}
            </div>
            <div className="sticky -bottom-[20px] -mx-[clamp(14px,4.6vw,24px)] -mb-[20px] flex flex-wrap items-center justify-end gap-[8px] border-t border-line bg-canvas px-[clamp(14px,4.6vw,24px)] py-[14px]">
              <Button variant="quiet" onClick={onClose} className="max-sm:px-[14px]">
                Abbrechen
              </Button>
              <Button disabled={chosen.size === 0} onClick={copy} className="max-sm:grow max-sm:px-[14px]" data-comick-copy>
                {chosen.size === 0 ? 'Kopieren' : `${chosen.size} Titel kopieren`}
              </Button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  )
}

/** In the Android app: copied titles looked up in the installed sources, each connected to the first that has it. */
export function ConnectDialog({ books, sources, onClose, onSearch, onInstall }: { books: QBook[]; sources: { source: QSource; label: string }[]; onClose: () => void; /** One title, searched for by hand. */ onSearch: (book: QBook) => void; onInstall: () => void }) {
  // As it was when the window opened: a connected title leaves the list outside.
  const [work] = useState(books)
  const [run, setRun] = useState<ConnectRun | null>(null)
  const [busy, setBusy] = useState(false)
  const stop = useRef<AbortController | null>(null)
  useEffect(() => () => stop.current?.abort(), [])
  const start = async () => {
    stop.current = new AbortController()
    setBusy(true)
    await connectBooks(work, sources, setRun, stop.current.signal)
    setBusy(false)
  }
  const open = run ? [...run.without, ...run.failed] : []
  return (
    <Dialog open onClose={onClose} title="Mit Quellen verbinden" size="md">
      <div className="flex flex-col gap-[18px]" data-connect-dialog>
        {sources.length === 0 ? (
          <EmptyState shapes={['squircle', 'gem', 'cookie7']} glyph={PAGE_GLYPHS.lesen} title="Noch keine Quelle installiert." actions={<Button onClick={onInstall}>Erweiterung installieren</Button>}>
            <p>Sobald eine Quelle da ist, verbindet Sondra Ihre Titel damit.</p>
          </EmptyState>
        ) : run === null ? (
          <>
            <p className="m-0 max-w-[64ch] text-body text-prose">
              Sondra sucht {work.length === 1 ? `„${work[0].title}“` : `${work.length} Titel, einen nach dem anderen,`} in {sources.length === 1 ? 'Ihrer Quelle' : `Ihren ${sources.length} Quellen`} und verbindet nur, was genau gleich heisst. Bis wohin Sie bei Comick gelesen haben, gilt danach auch dort.
            </p>
            <p role="note" className="m-0 max-w-none rounded-nav bg-panel-cool px-[14px] py-[10px] text-small leading-[1.5] text-ink ring-1 ring-inset ring-rule">
              Die Namen der Titel gehen dafür an die Seiten Ihrer Quellen.
            </p>
            <div className="flex flex-wrap justify-end gap-[8px]">
              <Button size="sm" variant="quiet" onClick={onClose}>
                Abbrechen
              </Button>
              <Button size="sm" onClick={() => void start()} data-connect-start>
                Verbinden
              </Button>
            </div>
          </>
        ) : (
          <>
            {busy ? <Loading className="py-[6px]">{run.now ? `Sucht „${run.now}“ …` : 'Beginnt …'}</Loading> : null}
            <div className="flex flex-col gap-[8px]">
              <ProgressBar fraction={run.total > 0 ? run.done / run.total : 1} label="Titel verbunden" thick />
              <p role="status" className="m-0 text-small text-prose" data-connect-state>
                {[`${run.done} von ${run.total}`, `${run.connected.length} verbunden`, run.without.length > 0 ? `${run.without.length} ohne Treffer` : null, run.failed.length > 0 ? `${run.failed.length} ohne Antwort` : null].filter(Boolean).join(' · ')}
              </p>
            </div>
            {!busy && run.connected.length > 0 ? (
              <ul className="m-0 flex max-h-[240px] max-w-none list-none flex-col overflow-y-auto p-0" aria-label="Verbunden">
                {run.connected.map((entry) => (
                  <li key={entry.title} className="flex max-w-none items-baseline justify-between gap-[12px] border-b border-line py-[7px] text-small">
                    <span className="min-w-0 truncate text-ink">{entry.title}</span>
                    <span className="shrink-0 text-prose">
                      {entry.source}
                      {entry.read > 0 ? ` · ${entry.read} gelesen` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            {!busy && open.length > 0 ? (
              <section aria-label="Ohne Treffer" className="flex flex-col">
                <h3 className="m-0 border-b border-line pb-[8px] text-small font-semibold text-ink">Ohne Treffer — selbst suchen</h3>
                <ul className="m-0 flex max-h-[260px] max-w-none list-none flex-col overflow-y-auto p-0">
                  {open.map((title) => {
                    const book = work.find((entry) => entry.title === title)
                    return (
                      <li key={title} className="flex max-w-none items-center justify-between gap-[12px] border-b border-line py-[6px]">
                        <span className="min-w-0 truncate text-small text-ink">{title}</span>
                        <Button size="sm" variant="quiet" disabled={!book} onClick={() => book && onSearch(book)}>
                          Suchen …
                        </Button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            ) : null}
            <div className="flex justify-end">
              {busy ? (
                <Button size="sm" variant="quiet" onClick={() => stop.current?.abort()}>
                  Anhalten
                </Button>
              ) : (
                <Button size="sm" onClick={onClose}>
                  Fertig
                </Button>
              )}
            </div>
          </>
        )}
      </div>
    </Dialog>
  )
}
