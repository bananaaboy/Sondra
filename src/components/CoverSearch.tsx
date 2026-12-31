/**
 * Covers from what Sondra is connected to (1.3.17): one search for one series, and one run for many.
 *
 * Comick and one's own sources answer at once because they were connected for this, AniList only when its button is
 * pressed. Since 1.3.18 each source stands for itself with how much it has: for one series the one with the most covers
 * of it comes first, for many the one that knows the most of them. What is picked is an address, kept with the series; the
 * picture itself goes small to the device and to the person's Drive (`lib/coverStore.ts`).
 */

import { useEffect, useMemo, useRef, useState } from 'react'

import {
  byCount,
  connectedSource,
  countCovers,
  coverProblem,
  coverSourcesFor,
  coverSourcesReady,
  findCovers,
  keptCovers,
  runCovers,
  COMPARED,
  type CoverCount,
  type CoverHit,
  type CoverJob,
  type CoverRun,
  type CoverSourceId,
  type CoverSourceInfo,
  type CoverSubject,
} from '../lib/coverSources'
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

/** What one source answered for one series. */
interface Answer {
  busy: boolean
  hits: CoverHit[] | null
  problem: string | null
}
const ownOf = (answer: Answer | undefined) => answer?.hits?.filter((hit) => hit.own).length ?? 0

/** The sources side by side, each with how many covers it has; the one shown is filled. */
function SourcePills({ sources, value, answers, onPick }: { sources: CoverSourceInfo[]; value: CoverSourceId | null; answers: Partial<Record<CoverSourceId, Answer>>; onPick: (id: CoverSourceId) => void }) {
  return (
    <div role="group" aria-label="Woher das Cover kommt" className="flex flex-wrap gap-[8px]">
      {sources.map((source) => {
        const answer = answers[source.id]
        const on = value === source.id
        return (
          <button
            key={source.id}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(source.id)}
            data-cover-source={source.id}
            className={`press inline-flex min-h-[40px] items-center gap-[9px] rounded-pill px-[16px] text-small ${on ? 'bg-ink font-semibold text-on-ink' : 'text-ink ring-1 ring-inset ring-rule hover:bg-panel-soft'}`}
          >
            <ShapeMark shape={shapeFor(source.id)} tint={on ? 'bg-on-ink' : 'bg-ink'} className={`size-[11px] ${answer?.busy ? 'animate-pulse' : ''}`} />
            {source.label}
            {answer?.hits ? (
              <span className={`value text-micro ${on ? 'text-on-ink' : 'text-prose'}`} data-cover-count>
                {answer.hits.length}
                <span className="sr-only"> Cover</span>
              </span>
            ) : answer?.problem ? (
              <span aria-label="antwortet nicht" className="text-micro font-semibold">
                !
              </span>
            ) : null}
          </button>
        )
      })}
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

function Hits({ hits, ratio, current, label, onPick }: { hits: CoverHit[]; ratio: string; current?: string; label: string; onPick: (hit: CoverHit) => void }) {
  return (
    <ul className={`rise-list ${GRID}`} aria-label={label}>
      {hits.map((hit) => (
        <li key={hit.key} className="min-w-0 max-w-none">
          <Hit hit={hit} ratio={ratio} chosen={hit.cover === current} onPick={() => onPick(hit)} />
        </li>
      ))}
    </ul>
  )
}

/** „Cover suchen …“ for one series: every connected source answers at once, the one with the most of it is shown. */
export function CoverSearchDialog({ subject, current, format, onClose, onPick }: { subject: CoverSubject; current?: string; format?: TileFormat; onClose: () => void; onPick: (cover: string) => void }) {
  const [sources, setSources] = useState<CoverSourceInfo[]>(() => coverSourcesFor(subject.of, subject.url ?? ''))
  const kept = useMemo(() => keptCovers(subject), [subject])
  const start = subject.name?.trim() || subject.title
  const [words, setWords] = useState(start)
  const [asked, setAsked] = useState(start)
  const [answers, setAnswers] = useState<Partial<Record<CoverSourceId, Answer>>>({})
  /** Chosen by hand; until then the one with the most is shown. */
  const [chosen, setChosen] = useState<CoverSourceId | null>(null)
  const running = useRef<AbortController | null>(null)

  const askOne = async (from: CoverSourceId, text: string, stop: AbortController) => {
    const tell = (answer: Answer) => !stop.signal.aborted && setAnswers((now) => ({ ...now, [from]: answer }))
    tell({ busy: true, hits: null, problem: null })
    try {
      tell({ busy: false, hits: await findCovers(from, text, subject, stop.signal), problem: null })
    } catch (error) {
      tell({ busy: false, hits: null, problem: coverProblem(from, error) })
    }
  }
  /** Four at a time: an app may have twenty sources installed. */
  const askAll = async (list: CoverSourceId[], text: string) => {
    running.current?.abort()
    const stop = new AbortController()
    running.current = stop
    setAsked(text)
    setAnswers(Object.fromEntries(list.map((id) => [id, { busy: true, hits: null, problem: null }])))
    const queue = [...list]
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let next = queue.shift(); next && !stop.signal.aborted; next = queue.shift()) await askOne(next, text, stop)
      }),
    )
  }
  // Connected ones answer at once; AniList waits for its button.
  useEffect(() => {
    let live = true
    void coverSourcesReady(subject.of).then(() => {
      if (!live) return
      const list = coverSourcesFor(subject.of, subject.url ?? '')
      setSources(list)
      const connected = list.map((source) => source.id).filter(connectedSource)
      if (connected.length > 0) void askAll(connected, start)
    })
    return () => {
      live = false
      running.current?.abort()
    }
    // Once, when the window opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const settled = sources.every((source) => !answers[source.id]?.busy)
  const sorted = useMemo(() => {
    // While answers come in the row stands still; then the one with the most covers of this title is first.
    if (!settled) return sources
    return [...sources].sort((a, b) => ownOf(answers[b.id]) - ownOf(answers[a.id]) || (answers[b.id]?.hits?.length ?? -1) - (answers[a.id]?.hits?.length ?? -1))
  }, [settled, sources, answers])
  const first = sorted.find((source) => (answers[source.id]?.hits?.length ?? 0) > 0) ?? sorted.find((source) => answers[source.id])
  const shown = chosen ?? first?.id ?? null
  const answer = shown ? answers[shown] : undefined
  const info = sources.find((entry) => entry.id === shown)

  const pick = (id: CoverSourceId) => {
    setChosen(id)
    if (answers[id]?.hits || answers[id]?.busy) return
    const stop = running.current && !running.current.signal.aborted ? running.current : (running.current = new AbortController())
    void askOne(id, asked, stop)
  }
  const search = () => {
    const text = words.trim()
    if (!text) return
    // What was asked before is asked again, AniList only where its button was pressed.
    const list = sources.map((source) => source.id).filter((id) => connectedSource(id) || answers[id])
    if (list.length > 0) void askAll(list, text)
    else setAsked(text)
  }
  const take = (hit: CoverHit) => {
    haptic('tick')
    onPick(hit.cover)
    onClose()
  }
  const ratio = ratioOf(format)
  const own = answer?.hits?.filter((hit) => hit.own) ?? []
  const alike = answer?.hits?.filter((hit) => !hit.own) ?? []

  return (
    <Dialog open onClose={onClose} title="Cover suchen" size="lg">
      <div className="flex flex-col gap-[18px]" data-cover-search>
        <form
          role="search"
          className="flex flex-wrap gap-[8px]"
          onSubmit={(event) => {
            event.preventDefault()
            search()
          }}
        >
          <TextInput type="search" aria-label="Titel, nach dem gesucht wird" value={words} onChange={(event) => setWords(event.target.value)} className="min-w-0 flex-1 basis-[130px] font-sans" enterKeyHint="search" />
          <Button type="submit" disabled={!words.trim()}>
            Suchen
          </Button>
        </form>
        <SourcePills sources={sorted} value={shown} answers={answers} onPick={pick} />
        {settled && first && sorted[0] === first && sorted.length > 1 && ownOf(answers[first.id]) > ownOf(answers[sorted[1].id]) && Object.keys(answers).length > 1 ? (
          <p role="status" className="m-0 text-small text-prose" data-cover-most>
            {first.label} hat die meisten Cover dieses Titels.
          </p>
        ) : null}

        {kept.length > 0 ? (
          <section aria-label="Schon in Sondra" className="flex flex-col gap-[12px]">
            <h3 className="m-0 text-small font-semibold text-ink">Schon in Sondra</h3>
            <Hits hits={kept} ratio={ratio} current={current} label="Schon in Sondra" onPick={take} />
          </section>
        ) : null}

        {answer?.problem ? (
          <p role="alert" className="m-0 text-small font-medium text-ink">
            <span aria-hidden className="mr-[8px] inline-block size-[8px] rounded-pill align-middle ring-2 ring-inset ring-ink" />
            {answer.problem}
          </p>
        ) : answer?.busy ? (
          <Loading>{info ? `${info.label} wird gefragt …` : 'Sucht …'}</Loading>
        ) : !answer?.hits ? (
          <EmptyState shapes={['squircle', 'gem', 'cookie7']} glyph={COVER_GLYPH} title="Wo soll Sondra suchen?">
            <p>Drücken Sie oben auf eine Quelle. {sources[0]?.tells}</p>
          </EmptyState>
        ) : answer.hits.length === 0 ? (
          <EmptyState shapes={['cookie5', 'clover', 'gem']} glyph={COVER_GLYPH} title="Kein Cover gefunden.">
            <p>
              {shown === 'page' ? 'Auf der Seite der Serie steht kein Bild, das sich lesen lässt.' : `${info?.label ?? 'Die Quelle'} kennt nichts zu „${asked}“. Versuchen Sie den englischen oder den Originalnamen.`}
            </p>
          </EmptyState>
        ) : (
          <div key={shown} className="flex flex-col gap-[20px]">
            {own.length > 0 ? <Hits hits={own} ratio={ratio} current={current} label={`Cover von ${info?.label ?? ''}`} onPick={take} /> : null}
            {alike.length > 0 ? (
              <section aria-label="Ähnliche Titel" className="flex flex-col gap-[12px]">
                {own.length > 0 ? <h3 className="m-0 text-small font-semibold text-ink">Ähnliche Titel</h3> : null}
                <Hits hits={alike} ratio={ratio} current={current} label="Ähnliche Titel" onPick={take} />
              </section>
            ) : null}
          </div>
        )}
        <Tells>{(info ?? sources[0]).tells}</Tells>
      </div>
    </Dialog>
  )
}

/** One source as a row to choose: its name, how many of the series it has a cover of, and that as a bar. */
function CountRow({ source, count, best, chosen, sampled, onPick, onCount }: { source: CoverSourceInfo; count?: CoverCount; best: boolean; chosen: boolean; sampled: boolean; onPick: () => void; onCount?: () => void }) {
  const share = count && count.asked > 0 ? count.has / count.asked : 0
  return (
    <li className="max-w-none" data-cover-row={source.id}>
      <div className={`flex items-center gap-[6px] rounded-card transition-colors ${chosen ? 'bg-panel-mid' : 'bg-panel-soft hover:bg-panel-mid/70'}`}>
        <button type="button" role="radio" aria-checked={chosen} onClick={onPick} data-cover-source={source.id} className="press flex min-w-0 flex-1 items-center gap-[12px] rounded-card px-[14px] py-[12px] text-left">
          <span aria-hidden className={`grid size-[26px] shrink-0 place-items-center transition-[clip-path,background-color] duration-200 ease-[var(--ease-settle)] ${chosen ? 'bg-ink text-on-ink [clip-path:var(--shape-flower)]' : 'bg-canvas text-transparent [clip-path:var(--shape-squircle)]'}`}>
            <svg viewBox="0 0 16 16" className="size-[12px]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3.5 8.5l3 3 6-7" />
            </svg>
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-[7px]">
            <span className="flex flex-wrap items-baseline gap-x-[10px] gap-y-[2px]">
              <span className="min-w-0 text-small font-semibold text-ink [overflow-wrap:anywhere]">{source.label}</span>
              {best ? <span className="rounded-pill bg-ink px-[9px] py-[1px] text-micro font-semibold text-on-ink">hat die meisten</span> : null}
              <span className="ml-auto text-micro text-prose" data-cover-has>
                {!count ? 'noch nicht gezählt' : count.problem ? 'antwortet nicht' : `${count.has} von ${count.asked}${sampled ? ' geprüften' : ''}${count.busy ? ' …' : ''}`}
              </span>
            </span>
            {count && !count.problem ? (
              <span aria-hidden className="block h-[6px] w-full overflow-hidden rounded-pill bg-rule/80">
                <span className="block h-full w-full origin-left rounded-pill bg-ink transition-transform duration-[var(--dur-slow)] ease-[var(--ease-settle)]" style={{ transform: `scaleX(${share})` }} />
              </span>
            ) : count?.problem ? (
              <span className="text-micro leading-[1.5] text-prose">{count.problem}</span>
            ) : null}
          </span>
        </button>
        {onCount && !count ? (
          <button type="button" onClick={onCount} className="press shrink-0 px-[14px] py-[10px] text-small font-semibold text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink">
            Zählen
          </button>
        ) : null}
      </div>
    </li>
  )
}

/** „Cover holen …“ for many series: the sources with how many of them they have, then one after the other. */
export function CoverRunDialog({ of, jobs, format, onClose, onDone }: { of: CoverSubject['of']; jobs: CoverJob[]; format?: TileFormat; onClose: () => void; /** Told once covers came in, with the way back. */ onDone?: (done: BulkDone) => void }) {
  // Kept as it was when the window opened: what arrives changes the list outside.
  const [work] = useState(jobs)
  const listed = () => coverSourcesFor(of).filter((source) => source.id !== 'page' || work.some((job) => /^https?:\/\//i.test(job.subject.url ?? '')))
  const [sources, setSources] = useState<CoverSourceInfo[]>(listed)
  const without = work.filter((job) => !job.before).length
  const [chosen, setChosen] = useState<CoverSourceId | null>(null)
  const [counts, setCounts] = useState<Partial<Record<CoverSourceId, CoverCount>>>({})
  const [others, setOthers] = useState(true)
  const [replace, setReplace] = useState(without === 0)
  const [run, setRun] = useState<CoverRun | null>(null)
  const [undo, setUndo] = useState<(() => void) | null>(null)
  const [undone, setUndone] = useState(false)
  const [searching, setSearching] = useState<CoverJob | null>(null)
  const [found, setFound] = useState<Set<string>>(() => new Set())
  const stop = useRef<AbortController | null>(null)
  const counting = useRef<AbortController | null>(null)

  const count = (id: CoverSourceId) => {
    counting.current ??= new AbortController()
    // Those that will get one are what matters; with nothing left to give, all of them.
    const look = work.filter((job) => !job.before)
    return countCovers(id, look.length > 0 ? look : work, (now) => setCounts((all) => ({ ...all, [id]: now })), counting.current.signal)
  }
  useEffect(() => {
    let live = true
    void coverSourcesReady(of).then(async () => {
      if (!live) return
      const list = listed()
      setSources(list)
      // Two or more connected: which has the most is found out at once, three at a time. AniList only on its button.
      const queue = list.map((source) => source.id).filter(connectedSource)
      if (queue.length < 2) return
      await Promise.all(Array.from({ length: 3 }, async () => {
        for (let next = queue.shift(); next && live && !counting.current?.signal.aborted; next = queue.shift()) await count(next)
      }))
    })
    return () => {
      live = false
      counting.current?.abort()
      stop.current?.abort()
    }
    // Once, when the window opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const busy = Object.values(counts).some((one) => one?.busy)
  // The row moves only once all have answered; until then the numbers grow where they are.
  const sorted = useMemo(() => (busy ? sources : byCount(sources, counts)), [busy, sources, counts])
  const counted = sorted.filter((source) => counts[source.id] && !counts[source.id]!.problem)
  const shareOf = (id: CoverSourceId) => (counts[id]?.asked ? counts[id]!.has / counts[id]!.asked : 0)
  const best = !busy && counted.length > 1 && shareOf(counted[0].id) > 0 ? counted[0].id : null
  /** Said only where it is so: two that have the same have neither the most. */
  const most = best && shareOf(best) > shareOf(counted[1].id) ? best : null
  const source = chosen ?? best ?? sorted[0].id
  const looked = without > 0 ? without : work.length
  const sampled = looked > COMPARED
  /** After the chosen one: the connected others and what was counted by hand, the fullest first. */
  const chain = [source, ...(others ? sorted.map((entry) => entry.id).filter((id) => id !== source && (connectedSource(id) || counts[id]) && !counts[id]?.problem) : [])]
  const canOthers = sorted.some((entry) => entry.id !== source && (connectedSource(entry.id) || counts[entry.id]) && !counts[entry.id]?.problem)

  const running = run !== null && undo === null
  const wanted = replace ? work.length : without
  const start = async () => {
    counting.current?.abort()
    stop.current = new AbortController()
    setUndone(false)
    setUndo(null)
    setRun({ done: 0, total: wanted, now: '', given: [], from: {}, kept: 0, without: [], problem: null })
    const result = await runCovers(chain, work, replace, setRun, stop.current.signal, counts)
    setRun(result.run)
    setUndo(() => result.undo)
    if (result.run.given.length > 0) onDone?.({ said: `${result.run.given.length === 1 ? 'Ein Cover' : `${result.run.given.length} Cover`} geholt.`, undo: result.undo })
  }
  const info = sources.find((entry) => entry.id === source) ?? sources[0]
  const nameOf = (id: string) => sources.find((entry) => entry.id === id)?.label ?? ''
  const from = (Object.entries(run?.from ?? {}) as [string, number][]).sort((a, b) => b[1] - a[1])

  return (
    <Dialog open onClose={onClose} title="Cover holen" size="md">
      <div className="flex flex-col gap-[18px]" data-cover-run>
        {run === null ? (
          <>
            <p className="m-0 max-w-[64ch] text-body text-prose">
              Für {work.length === 1 ? 'eine Serie' : `${work.length} Serien`}. Genommen wird nur ein Titel mit genau demselben Namen — was nicht passt, bleibt, wie es ist.
            </p>
            <ul role="radiogroup" aria-label="Woher die Cover kommen" className="m-0 flex max-w-none list-none flex-col gap-[8px] p-0" data-cover-sources>
              {sorted.map((entry) => (
                <CountRow
                  key={entry.id}
                  source={entry}
                  count={counts[entry.id]}
                  best={most === entry.id}
                  chosen={source === entry.id}
                  sampled={sampled}
                  onPick={() => (haptic('tick'), setChosen(entry.id))}
                  onCount={() => void count(entry.id)}
                />
              ))}
            </ul>
            {canOthers ? <Toggle label="Was dort fehlt, aus den anderen holen" hint={`Danach ${chain.length > 1 ? chain.slice(1).map(nameOf).join(', ') : 'niemand'}.`} checked={others} onChange={setOthers} /> : null}
            {without < work.length ? (
              <Toggle
                label="Auch wo schon ein eigenes Cover gewählt ist"
                hint={work.length === 1 ? 'Diese Serie hat schon eines.' : without === 0 ? 'Alle gewählten Serien haben schon eines.' : `${work.length - without} von ${work.length} ${work.length - without === 1 ? 'hat' : 'haben'} schon eines; ohne diesen Schalter ${work.length - without === 1 ? 'bleibt es' : 'bleiben sie'}.`}
                checked={replace}
                onChange={setReplace}
              />
            ) : null}
            <Tells>{chain.length > 1 ? `Die Titel gehen an ${chain.map(nameOf).join(', ')}.` : info.tells}</Tells>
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
            {running ? <Loading className="py-[6px]">{run.now || 'Beginnt …'}</Loading> : null}
            <div className="flex flex-col gap-[8px]">
              <ProgressBar fraction={run.total > 0 ? run.done / run.total : 1} label="Cover geholt" thick />
              <p role="status" className="m-0 text-small text-prose" data-cover-run-state>
                {undone
                  ? 'Zurückgenommen — die Cover sind wieder wie vorher.'
                  : [
                      `${run.done} von ${run.total}`,
                      run.given.length > 0 ? `${run.given.length} mit Cover` : null,
                      run.without.length > 0 ? `${run.without.length} ohne Treffer` : null,
                      run.kept > 0 ? `${run.kept} ${run.kept === 1 ? 'behielt ihres' : 'behielten ihres'}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
              </p>
              {from.length > 1 && !undone ? <p className="m-0 text-small text-prose">{from.map(([id, many]) => `${many} von ${nameOf(id)}`).join(', ')}</p> : null}
            </div>
            {run.problem ? (
              <p role="alert" className="m-0 text-small font-medium text-ink">
                <span aria-hidden className="mr-[8px] inline-block size-[8px] rounded-pill align-middle ring-2 ring-inset ring-ink" />
                {chain.length > 1 ? `${nameOf(run.problem.source)}: ` : ''}
                {run.problem.text}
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
