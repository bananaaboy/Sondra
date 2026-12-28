/**
 * Covers from what Sondra is connected to (1.3.17): one search for one series, and one run for many.
 *
 * Which source is asked is always the person's choice — Comick and one's own sources answer at once because they were
 * connected for this, AniList only when its button is pressed. What is picked is an address, kept with the series; the
 * picture itself goes small to the device and to the person's Drive (`lib/coverStore.ts`).
 */

import { useEffect, useMemo, useRef, useState } from 'react'

import { coverProblem, coverSourcesFor, findCovers, keptCovers, runCovers, type CoverHit, type CoverJob, type CoverRun, type CoverSourceId, type CoverSubject } from '../lib/coverSources'
import { holdCover } from '../lib/coverStore'
import { driveLinked, useDrive } from '../lib/googleDrive'
import { haptic } from '../lib/haptics'
import type { TileFormat } from '../lib/merkliste'
import { shapeFor } from '../lib/shapes'
import type { BulkDone } from './BulkEdit'
import { ratioOf } from './CoverField'
import { CoverImage } from './CoverImage'
import { NamePoster, ProgressBar } from './MerkParts'
import { EmptyState } from './PageHead'
import { Loading, ShapeMark } from './ShapeArt'
import { Button, Dialog, TextInput, Toggle } from './ui/primitives'

const COVER_GLYPH = <path d="M6 3.8h12v16.4H6zM6 16l3.6-4 3 3 2.2-2.2L18 16M9.4 8h.01" />

/** The sources side by side; the one asked is filled. */
function SourcePills({ sources, value, onPick, disabled = false }: { sources: { id: CoverSourceId; label: string }[]; value: CoverSourceId | null; onPick: (id: CoverSourceId) => void; disabled?: boolean }) {
  return (
    <div role="group" aria-label="Woher das Cover kommt" className="flex flex-wrap gap-[8px]">
      {sources.map((source) => (
        <button
          key={source.id}
          type="button"
          aria-pressed={value === source.id}
          disabled={disabled}
          onClick={() => onPick(source.id)}
          data-cover-source={source.id}
          className={`press inline-flex min-h-[40px] items-center gap-[9px] rounded-pill px-[16px] text-small ${value === source.id ? 'bg-ink font-semibold text-on-ink' : 'text-ink ring-1 ring-inset ring-rule hover:bg-panel-soft'}`}
        >
          <ShapeMark shape={shapeFor(source.id)} tint={value === source.id ? 'bg-on-ink' : 'bg-ink'} className="size-[11px]" />
          {source.label}
        </button>
      ))}
    </div>
  )
}

/** Where the picture will lie: said once, on the tint kept for what leaves the device. */
function Tells({ children }: { children: string }) {
  const inDrive = useDrive((state) => driveLinked(state) && state.settings.cover)
  return (
    <p role="note" className="m-0 max-w-none rounded-nav bg-panel-cool px-[14px] py-[10px] text-small leading-[1.5] text-ink ring-1 ring-inset ring-rule">
      {children} {inDrive ? 'Das gewählte Bild legt Sondra klein in Ihrem Google Drive ab, für alle Ihre Geräte.' : 'Das gewählte Bild bleibt verschlüsselt auf diesem Gerät.'}
    </p>
  )
}

function Hit({ hit, ratio, chosen, onPick }: { hit: CoverHit; ratio: string; chosen: boolean; onPick: () => void }) {
  // A source's picture only the app can fetch is there before the tile asks for its address.
  const [ready, setReady] = useState(!hit.load)
  const [broken, setBroken] = useState(false)
  useEffect(() => {
    if (!hit.load) return undefined
    let live = true
    void holdCover(hit.cover, hit.load).then((there) => live && (setReady(true), setBroken(!there)))
    return () => {
      live = false
    }
  }, [hit])
  return (
    <button type="button" onClick={onPick} disabled={broken} aria-label={`${hit.title}${hit.facts ? `, ${hit.facts}` : ''} als Cover nehmen`} data-cover-hit={hit.key} className="press group flex w-full min-w-0 flex-col gap-[7px] text-left disabled:opacity-50">
      <span className={`relative block w-full overflow-hidden rounded-card bg-panel-mid ${chosen ? 'ring-2 ring-ink ring-offset-2 ring-offset-canvas' : 'group-hover:ring-2 group-hover:ring-rule'}`} style={{ aspectRatio: ratio }}>
        {broken ? <NamePoster title={hit.title} /> : ready ? <CoverImage src={hit.cover} onError={() => setBroken(true)} /> : null}
        {chosen ? (
          <span aria-hidden className="absolute left-[8px] top-[8px] grid size-[28px] place-items-center bg-ink text-on-ink [clip-path:var(--shape-flower)]">
            <svg viewBox="0 0 16 16" className="size-[13px]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3.5 8.5l3 3 6-7" />
            </svg>
          </span>
        ) : null}
      </span>
      <span className="line-clamp-2 text-small font-medium leading-snug text-ink">{hit.title}</span>
      {hit.facts ? <span className="-mt-[4px] truncate text-micro text-prose">{hit.facts}</span> : null}
    </button>
  )
}

const GRID = 'm-0 grid max-w-none list-none grid-cols-2 gap-x-[12px] gap-y-[18px] p-0 min-[420px]:grid-cols-3 sm:grid-cols-4 lg:grid-cols-6'

/** „Cover suchen …“ for one series. */
export function CoverSearchDialog({ subject, current, format, onClose, onPick }: { subject: CoverSubject; current?: string; format?: TileFormat; onClose: () => void; onPick: (cover: string) => void }) {
  const sources = useMemo(() => coverSourcesFor(subject.of, subject.url ?? ''), [subject.of, subject.url])
  const kept = useMemo(() => keptCovers(subject), [subject])
  const start = subject.name?.trim() || subject.title
  const [words, setWords] = useState(start)
  const [source, setSource] = useState<CoverSourceId | null>(null)
  const [hits, setHits] = useState<CoverHit[] | null>(null)
  const [asked, setAsked] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const running = useRef<AbortController | null>(null)

  const ask = async (from: CoverSourceId, text = words) => {
    running.current?.abort()
    const stop = new AbortController()
    running.current = stop
    setSource(from)
    setBusy(true)
    setProblem(null)
    setHits(null)
    setAsked(text.trim())
    try {
      const found = await findCovers(from, text.trim(), subject, stop.signal)
      if (!stop.signal.aborted) setHits(found)
    } catch (error) {
      if (!stop.signal.aborted) setProblem(coverProblem(from, error))
    } finally {
      if (!stop.signal.aborted) setBusy(false)
    }
  }
  // Connected ones answer at once; AniList waits for its button.
  useEffect(() => {
    const first = sources[0]
    if (first && first.id !== 'anilist') void ask(first.id, start)
    return () => running.current?.abort()
    // Once, when the window opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const take = (hit: CoverHit) => {
    haptic('tick')
    onPick(hit.cover)
    onClose()
  }
  const ratio = ratioOf(format)
  const info = sources.find((entry) => entry.id === source)

  return (
    <Dialog open onClose={onClose} title="Cover suchen" size="lg">
      <div className="flex flex-col gap-[18px]" data-cover-search>
        <form
          role="search"
          className="flex flex-wrap gap-[8px]"
          onSubmit={(event) => {
            event.preventDefault()
            if (words.trim()) void ask(source ?? sources[0].id)
          }}
        >
          <TextInput type="search" aria-label="Titel, nach dem gesucht wird" value={words} onChange={(event) => setWords(event.target.value)} className="min-w-0 flex-1 basis-[130px] font-sans" enterKeyHint="search" />
          <Button type="submit" disabled={busy || !words.trim()}>
            {busy ? 'Sucht …' : 'Suchen'}
          </Button>
        </form>
        <SourcePills sources={sources} value={source} onPick={(id) => void ask(id)} />

        {kept.length > 0 ? (
          <section aria-label="Schon in Sondra" className="flex flex-col gap-[12px]">
            <h3 className="m-0 text-small font-semibold text-ink">Schon in Sondra</h3>
            <ul className={GRID}>
              {kept.map((hit) => (
                <li key={hit.key} className="min-w-0 max-w-none">
                  <Hit hit={hit} ratio={ratio} chosen={hit.cover === current} onPick={() => take(hit)} />
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {problem ? (
          <p role="alert" className="m-0 text-small font-medium text-ink">
            <span aria-hidden className="mr-[8px] inline-block size-[8px] rounded-pill align-middle ring-2 ring-inset ring-ink" />
            {problem}
          </p>
        ) : busy ? (
          <Loading>{info ? `${info.label} wird gefragt …` : 'Sucht …'}</Loading>
        ) : hits === null ? (
          <EmptyState shapes={['squircle', 'gem', 'cookie7']} glyph={COVER_GLYPH} title="Wo soll Sondra suchen?">
            <p>Drücken Sie oben auf eine Quelle. {sources[0]?.tells}</p>
          </EmptyState>
        ) : hits.length === 0 ? (
          <EmptyState shapes={['cookie5', 'clover', 'gem']} glyph={COVER_GLYPH} title="Kein Cover gefunden.">
            <p>
              {source === 'page' ? 'Auf der Seite der Serie steht kein Bild, das sich lesen lässt.' : `${info?.label ?? 'Die Quelle'} kennt nichts zu „${asked}“. Versuchen Sie den englischen oder den Originalnamen.`}
            </p>
          </EmptyState>
        ) : (
          <ul className={`rise-list ${GRID}`} aria-label={`Cover von ${info?.label ?? ''}`}>
            {hits.map((hit) => (
              <li key={hit.key} className="min-w-0 max-w-none">
                <Hit hit={hit} ratio={ratio} chosen={hit.cover === current} onPick={() => take(hit)} />
              </li>
            ))}
          </ul>
        )}
        <Tells>{(info ?? sources[0]).tells}</Tells>
      </div>
    </Dialog>
  )
}

/** „Cover holen …“ for many series: one source, one after the other, only where the name is exactly the same. */
export function CoverRunDialog({ of, jobs, format, onClose, onDone }: { of: CoverSubject['of']; jobs: CoverJob[]; format?: TileFormat; onClose: () => void; /** Told once covers came in, with the way back. */ onDone?: (done: BulkDone) => void }) {
  // Kept as it was when the window opened: what arrives changes the list outside.
  const [work] = useState(jobs)
  const sources = useMemo(() => {
    const list = coverSourcesFor(of)
    return list.filter((source) => source.id !== 'page' || work.some((job) => /^https?:\/\//i.test(job.subject.url ?? '')))
  }, [of, work])
  const without = work.filter((job) => !job.before).length
  const [source, setSource] = useState<CoverSourceId>(sources[0].id)
  const [replace, setReplace] = useState(without === 0)
  const [run, setRun] = useState<CoverRun | null>(null)
  const [undo, setUndo] = useState<(() => void) | null>(null)
  const [undone, setUndone] = useState(false)
  const [searching, setSearching] = useState<CoverJob | null>(null)
  const [found, setFound] = useState<Set<string>>(() => new Set())
  const stop = useRef<AbortController | null>(null)
  useEffect(() => () => stop.current?.abort(), [])

  const running = run !== null && undo === null
  const wanted = replace ? work.length : without
  const start = async () => {
    stop.current = new AbortController()
    setUndone(false)
    setUndo(null)
    setRun({ done: 0, total: wanted, now: '', given: [], kept: 0, without: [], problem: null })
    const result = await runCovers(source, work, replace, setRun, stop.current.signal)
    setRun(result.run)
    setUndo(() => result.undo)
    if (result.run.given.length > 0) onDone?.({ said: `${result.run.given.length === 1 ? 'Ein Cover' : `${result.run.given.length} Cover`} geholt.`, undo: result.undo })
  }
  const info = sources.find((entry) => entry.id === source) ?? sources[0]

  return (
    <Dialog open onClose={onClose} title="Cover holen" size="md">
      <div className="flex flex-col gap-[18px]" data-cover-run>
        {run === null ? (
          <>
            <p className="m-0 max-w-[64ch] text-body text-prose">
              Für {work.length === 1 ? 'eine Serie' : `${work.length} Serien`}. Genommen wird nur ein Titel mit genau demselben Namen — was nicht passt, bleibt, wie es ist.
            </p>
            <SourcePills sources={sources} value={source} onPick={setSource} />
            {without < work.length ? (
              <Toggle
                label="Auch wo schon ein eigenes Cover gewählt ist"
                hint={work.length === 1 ? 'Diese Serie hat schon eines.' : without === 0 ? 'Alle gewählten Serien haben schon eines.' : `${work.length - without} von ${work.length} ${work.length - without === 1 ? 'hat' : 'haben'} schon eines; ohne diesen Schalter ${work.length - without === 1 ? 'bleibt es' : 'bleiben sie'}.`}
                checked={replace}
                onChange={setReplace}
              />
            ) : null}
            <Tells>{info.tells}</Tells>
            <div className="flex flex-wrap justify-end gap-[8px]">
              <Button variant="quiet" size="sm" onClick={onClose}>
                Abbrechen
              </Button>
              <Button size="sm" disabled={wanted === 0} onClick={() => void start()} data-cover-run-start>
                {wanted === 1 ? 'Ein Cover holen' : `${wanted} Cover holen`}
              </Button>
            </div>
          </>
        ) : (
          <>
            {running ? <Loading className="py-[6px]">{run.now ? `${info.label}: ${run.now}` : 'Beginnt …'}</Loading> : null}
            <div className="flex flex-col gap-[8px]">
              <ProgressBar fraction={run.total > 0 ? run.done / run.total : 1} label="Cover geholt" thick />
              <p role="status" className="m-0 text-small text-prose" data-cover-run-state>
                {undone
                  ? 'Zurückgenommen — die Cover sind wieder wie vorher.'
                  : [
                      `${run.done} von ${run.total}`,
                      run.given.length > 0 ? `${run.given.length} mit Cover` : null,
                      run.without.length > 0 ? `${run.without.length} ohne Treffer` : null,
                      run.kept > 0 ? `${run.kept} ${run.kept === 1 ? 'behielt' : 'behielten'} ihr eigenes` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
              </p>
            </div>
            {run.problem ? (
              <p role="alert" className="m-0 text-small font-medium text-ink">
                <span aria-hidden className="mr-[8px] inline-block size-[8px] rounded-pill align-middle ring-2 ring-inset ring-ink" />
                {run.problem}
              </p>
            ) : null}
            {!running && run.without.length > 0 ? (
              <section aria-label="Ohne Treffer" className="flex flex-col">
                <h3 className="m-0 border-b border-line pb-[8px] text-small font-semibold text-ink">Ohne Treffer — selbst suchen</h3>
                <ul className="m-0 flex max-h-[280px] max-w-none list-none flex-col overflow-y-auto p-0">
                  {run.without.map((entry) => (
                    <li key={entry.id} className="flex max-w-none items-center justify-between gap-[12px] border-b border-line py-[6px]">
                      <span className="min-w-0 truncate text-small text-ink">{entry.title}</span>
                      {found.has(entry.id) ? (
                        <span className="shrink-0 px-[10px] text-small text-prose">✓ gewählt</span>
                      ) : (
                        <Button size="sm" variant="quiet" onClick={() => setSearching(work.find((job) => job.id === entry.id) ?? null)}>
                          Suchen …
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            <div className="flex flex-wrap justify-end gap-[8px]">
              {running ? (
                <Button size="sm" variant="quiet" onClick={() => stop.current?.abort()}>
                  Anhalten
                </Button>
              ) : (
                <>
                  {undo && run.given.length > 0 && !undone ? (
                    <Button size="sm" variant="quiet" onClick={() => (undo(), setUndone(true))}>
                      Rückgängig
                    </Button>
                  ) : null}
                  <Button size="sm" onClick={onClose}>
                    Fertig
                  </Button>
                </>
              )}
            </div>
          </>
        )}
      </div>
      {searching ? (
        <CoverSearchDialog
          subject={searching.subject}
          format={format}
          onClose={() => setSearching(null)}
          onPick={(cover) => {
            searching.put(cover, undefined)
            setFound((have) => new Set(have).add(searching.id))
          }}
        />
      ) : null}
    </Dialog>
  )
}
