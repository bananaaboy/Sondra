/**
 * Where a cover can come from besides a file and an address (1.3.17, Wunsch: „bei Lesen und Serien sollen die Covers von
 * anderen Quellen kommen können, mit denen sie verbunden sind“):
 *
 * - **Comick** — the title a series is linked to, or a search (only while signed in there);
 * - **Ihre Quellen** — the installed sources of the Android app, each for itself;
 * - **AniList** — only ever on a click, only the title goes there;
 * - **Seite der Serie** — the address stored with an entry of „Serien“.
 *
 * Which of them has the most is counted (1.3.18): for one series every connected source answers side by side, for many
 * a dozen of them are looked up at each (`countCovers`), and what the best one lacks may come from the others.
 *
 * What is chosen is an address, kept with the series as one typed by hand would be; the picture itself lies on the
 * device and in the person's Drive (`coverStore.ts`). For many at once only a title of exactly the series' name counts
 * — a near match would put another work's cover on it.
 */

import { AniListBusy, searchAniListCovers } from './anilist'
import { ANDROID_BRIDGE } from './android'
import { COMICK_SOURCE } from './bookList'
import { comickConnected, comickLinkOf, comickProblem, comickTitle, ComickError, fetchComickLibrary, linkKey, pickHit, sameName, searchComick, useComick } from './comick'
import { holdCover } from './coverStore'
import type { SeriesKind } from './mangaSeries'
import { fetchLinkMetadata, type CoverFrame } from './merkliste'
import { pictureUrl, problemText, quellen, type QSource } from './quellen'
import { searchableSources, useBooks, useLanguages } from './quellenLibrary'

/** Every installed source stands for itself (`q:<id>`, 1.3.18): only so can one see which of them has the most. */
export type CoverSourceId = 'comick' | 'page' | 'anilist' | `q:${string}`

/** What a cover is looked for: a series of „Lesen“, or an entry of „Serien“ (or a season of it). */
export interface CoverSubject {
  of: 'lesen' | 'serien'
  title: string
  /** The name shown, where it differs from the title it is linked by. */
  name?: string
  kind?: SeriesKind
  /** „Serien“: the address stored with the entry. */
  url?: string
}

export interface CoverHit {
  key: string
  cover: string
  title: string
  facts: string
  /** It is this very title, not one that sounds alike. */
  own?: boolean
  /** Fetches the picture where only the app can (a source's own headers). */
  load?: () => Promise<Blob>
}

export interface CoverSourceInfo {
  id: CoverSourceId
  label: string
  /** What goes where, in one sentence. */
  tells: string
}

const COUNTRY: Record<string, string> = { jp: 'Manga', kr: 'Manhwa', cn: 'Manhua' }
const factsOf = (year: number | null, country?: string | null) => [country ? (COUNTRY[country] ?? null) : null, year].filter(Boolean).join(' · ')

/** The sources there are for this subject on this device, the connected ones first (the app's own once `coverSourcesReady` answered). */
export function coverSourcesFor(of: CoverSubject['of'], url?: string): CoverSourceInfo[] {
  const list: CoverSourceInfo[] = []
  if (of === 'lesen') {
    if (comickConnected(useComick.getState().settings)) list.push({ id: 'comick', label: 'Comick', tells: 'Der Titel geht an Comick, mit Ihrem Konto dort.' })
    for (const source of installedNow ?? []) list.push({ id: `q:${source.id}`, label: `${source.name} (${source.lang.toUpperCase()})`, tells: `Der Titel geht an ${source.name}, eine Ihrer installierten Quellen.` })
  } else if (url === undefined || /^https?:\/\//i.test(url)) {
    list.push({ id: 'page', label: 'Seite der Serie', tells: 'Sondra liest die Adresse, die bei der Serie steht.' })
  }
  list.push({ id: 'anilist', label: 'AniList', tells: 'Der Titel geht an AniList; AniList sieht dabei Ihre IP-Adresse.' })
  return list
}

/** Covers of titles kept in „Quellen“ under this name: known already, nobody is asked. */
export function keptCovers(subject: CoverSubject): CoverHit[] {
  if (subject.of !== 'lesen') return []
  const names = [subject.title, subject.name].filter((name): name is string => Boolean(name))
  return useBooks
    .getState()
    .books.filter((book) => book.thumbnail?.startsWith('https://') && names.some((name) => sameName(name, book.title)))
    .map((book) => ({
      key: `${book.source}:${book.url}`,
      cover: book.thumbnail!,
      title: book.title,
      facts: book.sourceName,
      ...(ANDROID_BRIDGE && book.source !== COMICK_SOURCE ? { load: fromApp(book.source, book.thumbnail!) } : {}),
    }))
}

const fromApp = (source: string, address: string) => async () => {
  const answer = await fetch(pictureUrl(source, address)!, { cache: 'no-store' })
  if (!answer.ok) throw new Error(String(answer.status))
  return answer.blob()
}

let installedNow: QSource[] | null = null
/** The app's installed sources, of the languages chosen: asked for once, before the window shows its list. */
export async function coverSourcesReady(of: CoverSubject['of']): Promise<void> {
  if (of !== 'lesen' || !ANDROID_BRIDGE) return
  installedNow = await quellen.status().then((status) => searchableSources(status.installed, useLanguages.getState().langs), () => installedNow ?? [])
}
/** Connected for this, so asked without a further click; AniList is not. */
export const connectedSource = (id: CoverSourceId) => id !== 'anilist'

/** Covers a source has for these words, those of this very title first; for Comick's linked title that one before all. */
export async function findCovers(source: CoverSourceId, words: string, subject: CoverSubject, signal?: AbortSignal): Promise<CoverHit[]> {
  const mine = (title: string) => [words, subject.title, subject.name].some((name) => Boolean(name) && sameName(title, name!))
  const ownFirst = (hits: CoverHit[]) => hits.sort((a, b) => Number(b.own ?? false) - Number(a.own ?? false))
  if (source === 'anilist') {
    const found = await searchAniListCovers(words, subject.of === 'lesen' ? 'MANGA' : 'ANIME', signal)
    return ownFirst(found.map((hit) => ({ key: `a${hit.id}`, cover: hit.cover, title: hit.title, facts: factsOf(hit.year, subject.of === 'lesen' ? hit.country : null), own: [hit.title, ...hit.names].some(mine) })))
  }
  if (source === 'page') {
    const meta = subject.url ? await fetchLinkMetadata(subject.url, signal) : null
    return meta?.coverUrl?.startsWith('https://') ? [{ key: 'page', cover: meta.coverUrl, title: meta.seriesTitle ?? subject.title, facts: new URL(meta.coverUrl).host, own: true }] : []
  }
  if (source === 'comick') {
    const link = comickLinkOf(subject.title)
    const linked = link && sameName(words, subject.name ?? subject.title) ? await comickTitle(link.hid).catch(() => null) : null
    const hits = await searchComick(words)
    return ownFirst(
      [...(linked ? [linked] : []), ...hits.filter((hit) => hit.hid !== linked?.hid)]
        .filter((hit) => hit.cover?.startsWith('https://'))
        .map((hit) => ({ key: hit.hid, cover: hit.cover!, title: hit.title, facts: [hit.hid === linked?.hid ? 'verknüpft' : null, factsOf(hit.year, hit.country)].filter(Boolean).join(' · '), own: hit.hid === linked?.hid || mine(hit.title) })),
    )
  }
  const id = source.slice(2)
  const page = await quellen.browse(id, 'popular', words, 1)
  return ownFirst(
    page.mangas
      .filter((manga) => manga.thumbnail?.startsWith('https://'))
      .slice(0, 40)
      .map((manga) => ({ key: `${id}:${manga.url}`, cover: manga.thumbnail!, title: manga.title, facts: '', own: mine(manga.title), load: fromApp(id, manga.thumbnail!) })),
  )
}

/** A refusal in a sentence, whoever refused. */
export function coverProblem(source: CoverSourceId, error: unknown): string {
  if (error instanceof ComickError) return comickProblem(error)
  if (error instanceof AniListBusy) return error.message
  if (source.startsWith('q:')) return problemText(error)
  return source === 'anilist' ? 'AniList antwortet gerade nicht. Versuchen Sie es in einer Minute noch einmal.' : 'Das ging gerade nicht. Versuchen Sie es noch einmal.'
}

/* -- For many at once ---------------------------------------------------------------------------------------- */

/** One series to get a cover, and how it is put there. */
export interface CoverJob {
  id: string
  subject: CoverSubject
  /** The cover chosen before, if any: kept unless the person says otherwise, and put back by „Rückgängig“. */
  before?: string
  frame?: CoverFrame
  put: (cover: string | undefined, frame?: CoverFrame) => void
}

/** A cover found for a series, and how the app gets at it. */
export interface CoverFound {
  cover: string
  load?: () => Promise<Blob>
}

export interface CoverRun {
  done: number
  total: number
  now: string
  /** Ids of the series that got one. */
  given: string[]
  /** How many came from which source. */
  from: Partial<Record<CoverSourceId, number>>
  /** Had one already, and it stays. */
  kept: number
  /** No source asked has a title of exactly this name, or no cover for it. */
  without: { id: string; title: string }[]
  /** A source that stopped answering, and in a sentence why. */
  problem: { source: CoverSourceId; text: string } | null
}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve()
    const timer = window.setTimeout(resolve, ms)
    signal.addEventListener('abort', () => (window.clearTimeout(timer), resolve()), { once: true })
  })

/** Between two questions: AniList takes thirty a minute, the pages of the series are fetched gently. Comick paces itself. */
export const coverPace: Record<string, number> = { anilist: 2100, page: 1200 }
const paceOf = (source: CoverSourceId) => coverPace[source] ?? 0

/** Many titles linked to Comick: its list has all their covers in a few answers instead of one question each. */
let shelf: { at: number; covers: Promise<Map<string, string>> } | null = null
function comickShelf(signal: AbortSignal): Promise<Map<string, string>> {
  if (!shelf || Date.now() - shelf.at > 5 * 60_000) {
    const covers = fetchComickLibrary(undefined, signal).then((library) => new Map(library.titles.flatMap((title) => (title.cover ? [[title.hid, title.cover] as const] : []))))
    shelf = { at: Date.now(), covers }
    covers.catch(() => (shelf = null))
  }
  return shelf.covers.catch(() => new Map())
}

/** One source's cover for one series: only of a title with exactly its name. */
async function askFor(source: CoverSourceId, subject: CoverSubject, many: boolean, signal: AbortSignal): Promise<CoverFound | null> {
  const names = [...new Set([subject.name, subject.title].filter((name): name is string => Boolean(name?.trim())))]
  if (source === 'comick') {
    const link = comickLinkOf(subject.title)
    const linked = link ? ((many ? (await comickShelf(signal)).get(link.hid) : null) ?? (await comickTitle(link.hid))?.cover) : null
    if (linked?.startsWith('https://')) return { cover: linked }
    for (const name of names) {
      const hit = pickHit(name, await searchComick(name), subject.kind)
      if (hit?.cover?.startsWith('https://')) return { cover: hit.cover }
    }
    return null
  }
  if (source === 'anilist') {
    for (const [index, name] of names.entries()) {
      if (index > 0) await pause(paceOf(source), signal)
      const ask = () => searchAniListCovers(name, subject.of === 'lesen' ? 'MANGA' : 'ANIME', signal)
      const hits = await ask().catch(async (error) => {
        if (!(error instanceof AniListBusy)) throw error
        await pause(error.wait * 1000, signal)
        return ask()
      })
      const same = hits.filter((hit) => hit.names.some((other) => linkKey(other) === linkKey(name) || sameName(other, name)))
      const country = subject.kind === 'manhwa' ? 'kr' : subject.kind === 'manga' ? 'jp' : null
      const hit = same.find((entry) => country && entry.country === country) ?? same[0]
      if (hit) return { cover: hit.cover }
    }
    return null
  }
  const hit = (await findCovers(source, names[0], subject, signal)).find((entry) => entry.own)
  return hit ? { cover: hit.cover, load: hit.load } : null
}

const manyLinked = (jobs: CoverJob[]) => jobs.filter((job) => comickLinkOf(job.subject.title)).length > 3
/** Refused three times in a row, or signed out: it is the source, not the title. */
const isSource = (error: unknown, refused: number) => refused >= 3 || (error instanceof ComickError && error.code === 'unauthorized')

/* -- Which source has the most -------------------------------------------------------------------------------- */

/** What one source has of the series looked at. What it answered is kept, so the run asks nothing twice. */
export interface CoverCount {
  has: number
  asked: number
  busy: boolean
  problem: string | null
  answers: Map<string, CoverFound | null>
}

/** Looked at to compare: all up to a dozen, else a dozen spread evenly over the list. */
export const COMPARED = 12
export function sampleOf<T>(list: T[], size = COMPARED): T[] {
  if (list.length <= size) return list
  return Array.from({ length: size }, (_, index) => list[Math.floor((index * list.length) / size)])
}

/** Asks one source for the series compared and counts those it has a cover of. */
export async function countCovers(source: CoverSourceId, jobs: CoverJob[], onCount: (count: CoverCount) => void, signal: AbortSignal): Promise<CoverCount> {
  const look = sampleOf(jobs)
  const count: CoverCount = { has: 0, asked: 0, busy: true, problem: null, answers: new Map() }
  const many = manyLinked(jobs)
  const tell = () => onCount({ ...count })
  tell()
  let refused = 0
  for (const [index, job] of look.entries()) {
    if (signal.aborted) break
    try {
      const found = await askFor(source, job.subject, many, signal)
      if (signal.aborted) break
      count.answers.set(job.id, found)
      count.asked += 1
      if (found) count.has += 1
      refused = 0
    } catch (error) {
      if (signal.aborted) break
      refused += 1
      if (isSource(error, refused)) {
        count.problem = coverProblem(source, error)
        break
      }
      count.asked += 1
    }
    tell()
    if (index < look.length - 1 && paceOf(source)) await pause(paceOf(source), signal)
  }
  count.busy = false
  tell()
  return count
}

/** The sources in the order of how much they have; the same order as before where it is a tie, refusals last. */
export function byCount(sources: CoverSourceInfo[], counts: Partial<Record<CoverSourceId, CoverCount>>): CoverSourceInfo[] {
  const share = (id: CoverSourceId) => {
    const count = counts[id]
    return !count ? -1 : count.problem ? -2 : count.asked > 0 ? count.has / count.asked : 0
  }
  return sources.map((source, index) => ({ source, index })).sort((a, b) => share(b.source.id) - share(a.source.id) || a.index - b.index).map(({ source }) => source)
}

/**
 * Gets covers for many series, one after another, from the first of these sources that has one. Answers how it went
 * and the way back; the covers are in place as they come, so stopping keeps what is there.
 */
export async function runCovers(
  sources: CoverSourceId[],
  jobs: CoverJob[],
  replace: boolean,
  onRun: (run: CoverRun) => void,
  signal: AbortSignal,
  counts: Partial<Record<CoverSourceId, CoverCount>> = {},
): Promise<{ run: CoverRun; undo: () => void }> {
  const work = jobs.filter((job) => replace || !job.before)
  const run: CoverRun = { done: 0, total: work.length, now: '', given: [], from: {}, kept: jobs.length - work.length, without: [], problem: null }
  const changed: CoverJob[] = []
  const tell = () => onRun({ ...run, from: { ...run.from }, given: [...run.given], without: [...run.without] })
  const many = manyLinked(work)
  if (many && sources[0] === 'comick') {
    run.now = 'Ihre Comick-Bibliothek'
    tell()
    await comickShelf(signal)
  }
  const left = [...sources]
  const refused = new Map<CoverSourceId, number>()
  /** Asked the last time, so the next question waits its turn. */
  const askedAt = new Map<CoverSourceId, number>()
  /** The last ones, which got no answer rather than a „no“. */
  let unanswered = 0

  for (const job of work) {
    if (signal.aborted) break
    run.now = job.subject.name ?? job.subject.title
    tell()
    let given = false
    let failed = false
    for (const source of [...left]) {
      const known = counts[source]?.answers
      try {
        let found = known?.get(job.id) ?? null
        if (!known?.has(job.id)) {
          const wait = (askedAt.get(source) ?? 0) + paceOf(source) - Date.now()
          if (wait > 0) await pause(wait, signal)
          if (signal.aborted) break
          try {
            found = await askFor(source, job.subject, many, signal)
          } finally {
            askedAt.set(source, Date.now())
          }
        }
        if (signal.aborted) break
        refused.set(source, 0)
        if (!found) continue
        if (found.load) await holdCover(found.cover, found.load)
        if (found.cover !== job.before) {
          job.put(found.cover, undefined)
          changed.push(job)
        }
        run.given.push(job.id)
        run.from[source] = (run.from[source] ?? 0) + 1
        given = true
        break
      } catch (error) {
        if (signal.aborted) break
        failed = true
        refused.set(source, (refused.get(source) ?? 0) + 1)
        if (isSource(error, refused.get(source)!)) {
          run.problem = { source, text: coverProblem(source, error) }
          left.splice(left.indexOf(source), 1)
        }
      }
    }
    if (signal.aborted) break
    if (left.length === 0) {
      // Nobody is left to ask: what got no answer is not „without a cover“, it was never looked up.
      if (unanswered > 0) run.without.splice(-unanswered)
      run.done -= unanswered
      break
    }
    if (!given) run.without.push({ id: job.id, title: run.now })
    unanswered = !given && failed ? unanswered + 1 : 0
    run.done += 1
    tell()
  }
  run.now = ''
  tell()
  return { run, undo: () => changed.forEach((job) => job.put(job.before, job.frame)) }
}
