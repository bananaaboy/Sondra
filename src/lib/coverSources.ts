/**
 * Where a cover can come from besides a file and an address (1.3.17, Wunsch: „bei Lesen und Serien sollen die Covers von
 * anderen Quellen kommen können, mit denen sie verbunden sind“):
 *
 * - **Comick** — the title a series is linked to, or a search (only while signed in there);
 * - **Ihre Quellen** — the installed sources of the Android app;
 * - **AniList** — only ever on a click, only the title goes there;
 * - **Seite der Serie** — the address stored with an entry of „Serien“.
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

export type CoverSourceId = 'comick' | 'sources' | 'page' | 'anilist'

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

/** The sources there are for this subject on this device, the connected ones first. */
export function coverSourcesFor(of: CoverSubject['of'], url?: string): CoverSourceInfo[] {
  const list: CoverSourceInfo[] = []
  if (of === 'lesen') {
    if (comickConnected(useComick.getState().settings)) list.push({ id: 'comick', label: 'Comick', tells: 'Der Titel geht an Comick, mit Ihrem Konto dort.' })
    if (ANDROID_BRIDGE) list.push({ id: 'sources', label: 'Ihre Quellen', tells: 'Der Titel geht an die Anbieter Ihrer installierten Quellen.' })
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

let installedSources: Promise<QSource[]> | null = null
/** The sources searched for covers: those of the languages chosen, eight at most — each is a question to a website. */
async function sourcesHere(): Promise<QSource[]> {
  installedSources ??= quellen.status().then((status) => searchableSources(status.installed, useLanguages.getState().langs))
  installedSources.catch(() => (installedSources = null))
  return (await installedSources).slice(0, 8)
}

/** Covers a source has for these words; for Comick's linked title that one first. */
export async function findCovers(source: CoverSourceId, words: string, subject: CoverSubject, signal?: AbortSignal): Promise<CoverHit[]> {
  if (source === 'anilist') {
    const found = await searchAniListCovers(words, subject.of === 'lesen' ? 'MANGA' : 'ANIME', signal)
    return found.map((hit) => ({ key: `a${hit.id}`, cover: hit.cover, title: hit.title, facts: factsOf(hit.year, subject.of === 'lesen' ? hit.country : null) }))
  }
  if (source === 'page') {
    const meta = subject.url ? await fetchLinkMetadata(subject.url, signal) : null
    return meta?.coverUrl?.startsWith('https://') ? [{ key: 'page', cover: meta.coverUrl, title: meta.seriesTitle ?? subject.title, facts: new URL(meta.coverUrl).host }] : []
  }
  if (source === 'comick') {
    const link = comickLinkOf(subject.title)
    const linked = link && sameName(words, subject.name ?? subject.title) ? await comickTitle(link.hid).catch(() => null) : null
    const hits = await searchComick(words)
    return [...(linked ? [linked] : []), ...hits.filter((hit) => hit.hid !== linked?.hid)]
      .filter((hit) => hit.cover?.startsWith('https://'))
      .map((hit) => ({ key: hit.hid, cover: hit.cover!, title: hit.title, facts: [hit.hid === linked?.hid ? 'verknüpft' : null, factsOf(hit.year, hit.country)].filter(Boolean).join(' · ') }))
  }
  const sources = await sourcesHere()
  const answers = await Promise.allSettled(sources.map((one) => quellen.browse(one.id, 'popular', words, 1).then((page) => ({ one, mangas: page.mangas }))))
  if (sources.length > 0 && answers.every((answer) => answer.status === 'rejected')) throw (answers[0] as PromiseRejectedResult).reason
  return answers
    .flatMap((answer) => (answer.status === 'fulfilled' ? answer.value.mangas.slice(0, 6).map((manga) => ({ one: answer.value.one, manga })) : []))
    .filter(({ manga }) => manga.thumbnail?.startsWith('https://'))
    .sort((a, b) => Number(sameName(b.manga.title, words)) - Number(sameName(a.manga.title, words)))
    .slice(0, 30)
    .map(({ one, manga }) => ({ key: `${one.id}:${manga.url}`, cover: manga.thumbnail!, title: manga.title, facts: `${one.name} (${one.lang.toUpperCase()})`, load: fromApp(one.id, manga.thumbnail!) }))
}

/** A refusal in a sentence, whoever refused. */
export function coverProblem(source: CoverSourceId, error: unknown): string {
  if (error instanceof ComickError) return comickProblem(error)
  if (error instanceof AniListBusy) return error.message
  if (source === 'sources') return problemText(error)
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

export interface CoverRun {
  done: number
  total: number
  now: string
  /** Ids of the series that got one. */
  given: string[]
  /** Had one already, and it stays. */
  kept: number
  /** The source has no title of exactly this name, or no cover for it. */
  without: { id: string; title: string }[]
  problem: string | null
}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, ms)
    signal.addEventListener('abort', () => (window.clearTimeout(timer), resolve()), { once: true })
  })

/** Between two questions: AniList takes thirty a minute, the pages of the series are fetched gently. Comick paces itself. */
export const coverPace = { anilist: 2100, page: 1200 }

/**
 * Gets covers for many series from one source, one after another. Answers how it went and the way back; the covers are
 * in place as they come, so stopping keeps what is there.
 */
export async function runCovers(source: CoverSourceId, jobs: CoverJob[], replace: boolean, onRun: (run: CoverRun) => void, signal: AbortSignal): Promise<{ run: CoverRun; undo: () => void }> {
  const work = jobs.filter((job) => replace || !job.before)
  const run: CoverRun = { done: 0, total: work.length, now: '', given: [], kept: jobs.length - work.length, without: [], problem: null }
  const changed: CoverJob[] = []
  const tell = () => onRun({ ...run, given: [...run.given], without: [...run.without] })

  // Many titles linked to Comick: its list has all their covers in a few answers instead of one question each.
  const shelf = new Map<string, string>()
  if (source === 'comick' && work.filter((job) => comickLinkOf(job.subject.title)).length > 3) {
    run.now = 'Ihre Comick-Bibliothek'
    tell()
    const library = await fetchComickLibrary(undefined, signal).catch(() => null)
    for (const title of library?.titles ?? []) if (title.cover) shelf.set(title.hid, title.cover)
  }

  const one = async ({ subject }: CoverJob): Promise<{ cover: string; load?: () => Promise<Blob> } | null> => {
    const names = [...new Set([subject.name, subject.title].filter((name): name is string => Boolean(name?.trim())))]
    if (source === 'comick') {
      const link = comickLinkOf(subject.title)
      const linked = link ? (shelf.get(link.hid) ?? (await comickTitle(link.hid))?.cover) : null
      if (linked?.startsWith('https://')) return { cover: linked }
      for (const name of names) {
        const hit = pickHit(name, await searchComick(name), subject.kind)
        if (hit?.cover?.startsWith('https://')) return { cover: hit.cover }
      }
      return null
    }
    if (source === 'anilist') {
      for (const [index, name] of names.entries()) {
        if (index > 0) await pause(coverPace.anilist, signal)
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
    const hits = await findCovers(source, names[0], subject, signal)
    const hit = source === 'page' ? hits[0] : hits.find((entry) => names.some((name) => sameName(entry.title, name)))
    return hit ? { cover: hit.cover, load: hit.load } : null
  }

  let refused = 0
  for (const job of work) {
    if (signal.aborted) break
    run.now = job.subject.name ?? job.subject.title
    tell()
    try {
      const found = await one(job)
      if (signal.aborted) break
      if (found) {
        if (found.load) await holdCover(found.cover, found.load)
        if (found.cover !== job.before) {
          job.put(found.cover, undefined)
          changed.push(job)
        }
        run.given.push(job.id)
      } else run.without.push({ id: job.id, title: run.now })
      refused = 0
    } catch (error) {
      if (signal.aborted) break
      refused += 1
      run.without.push({ id: job.id, title: run.now })
      // Refused three times in a row: it is the source, not the title.
      if (refused === 3 || (error instanceof ComickError && error.code === 'unauthorized')) {
        run.problem = coverProblem(source, error)
        run.without.splice(-refused)
        break
      }
    }
    run.done += 1
    tell()
    if (source === 'anilist' || source === 'page') await pause(coverPace[source], signal)
  }
  run.now = ''
  tell()
  return { run, undo: () => changed.forEach((job) => job.put(job.before, job.frame)) }
}
