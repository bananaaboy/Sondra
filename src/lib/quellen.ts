/**
 * „Quellen“ on the page: what the Android app (`ch.lizge.sondra.quellen`) runs —
 * extension stores as Mihon has them, their extensions, browsing a source and
 * chapters downloaded into `Download/Sondra/Lesen` in Mihon's layout.
 *
 * Nothing is built in (4.12.2026: „standardmässig sind keine Quellen gegeben“):
 * a store is added by its address, its signing key is shown before it is
 * trusted, and the app holds every extension to that key.
 *
 * Only in the Android app. Everything here goes through the bridge; the answers
 * are plain data, the errors short codes turned into sentences by `problemText`.
 */

import { ANDROID_BRIDGE } from './android'
import type { MangaRoot } from './manga'
import { blobSource } from './zipRead'
import { keptPath } from './mihonPaths'

export { keptPath }

export interface QStore {
  indexUrl: string
  name: string
  badge: string
  signingKey: string
  website: string
}

export interface QSource {
  /** 64-bit, as a string. */
  id: string
  name: string
  lang: string
  latest: boolean
  browsable: boolean
}

export interface QInstalled {
  pkg: string
  name: string
  version: string
  versionCode: number
  lang: string
  nsfw: boolean
  sources: QSource[]
}

export interface QOffer {
  name: string
  pkg: string
  icon: string
  lang: string
  version: string
  versionCode: number
  nsfw: boolean
  supported: boolean
  installed: number | null
  sources: { name: string; lang: string }[]
}

export interface QManga {
  url: string
  title: string
  thumbnail: string | null
  author?: string | null
  artist?: string | null
  description?: string | null
  genre?: string | null
  status?: number
  web?: string | null
  /**
   * What the source noted on the title for itself (Mihon's `SManga.memo`, JSON as text): handed back untouched.
   * Missing from an app before 1.2.15.
   */
  memo?: string | null
}

export interface QChapter {
  url: string
  name: string
  scanlator: string | null
  number: number
  date: number
  /** Already in Download/Sondra/Lesen. */
  kept: boolean
  /** Where it lies then (`downloads/…`, served under /__app/mihon/); missing from an app before 1.2.13. */
  path?: string | null
  /**
   * What the source noted on the chapter for itself (`SChapter.memo`, JSON as text). Newer extensions keep the
   * chapter's id there and answer „Refresh the chapter list“ without it — so it goes back with every chapter.
   */
  memo?: string | null
}

export interface QJob {
  id: string
  source: string
  title: string
  chapter: string
  url: string
  state: 'queued' | 'running' | 'done' | 'failed' | 'cancelled'
  page: number
  pages: number
  /** A code (`network`, `storage`, `source`, `no-pages` …); from 1.2.14 on the exception is in `detail`. */
  error: string | null
  detail?: string | null
  where: string | null
}

export interface QStatus {
  stores: QStore[]
  installed: QInstalled[]
  broken: Record<string, string>
  jobs: QJob[]
}

export class QuellenError extends Error {
  constructor(
    readonly code: string,
    readonly detail?: string,
  ) {
    super(code)
  }
}

/** Whether this page can offer Quellen at all: only inside the Android app. */
export const QUELLEN_HERE = ANDROID_BRIDGE !== null

async function call<T>(action: string, fields: Record<string, unknown> = {}): Promise<T> {
  if (!ANDROID_BRIDGE) throw new QuellenError('no-app')
  const answer = await ANDROID_BRIDGE.quellen(action, fields)
  if (!answer || answer.ok !== true) {
    throw new QuellenError(String(answer?.error ?? 'rejected'), answer?.detail ? String(answer.detail) : undefined)
  }
  return answer as T
}

export const quellen = {
  status: () => call<QStatus>('status'),
  inspect: (url: string) => call<{ store: QStore; count: number; nsfw: number }>('inspect', { url }),
  addStore: (url: string, key: string) => call<{ store: QStore }>('add-store', { url, key }),
  removeStore: (indexUrl: string) => call<object>('remove-store', { indexUrl }),
  catalogue: (indexUrl: string) => call<{ extensions: QOffer[] }>('catalogue', { indexUrl }).then((a) => a.extensions),
  install: (indexUrl: string, pkg: string) => call<{ extension: QInstalled }>('install', { indexUrl, pkg }).then((a) => a.extension),
  uninstall: (pkg: string) => call<object>('uninstall', { pkg }),
  browse: (source: string, kind: 'popular' | 'latest', query: string, page: number) =>
    call<{ mangas: QManga[]; hasNext: boolean }>('browse', { source, kind, query, page }),
  manga: (source: string, manga: QManga) =>
    call<{ manga: QManga; chapters: QChapter[] }>('manga', { source, url: manga.url, title: manga.title, thumbnail: manga.thumbnail ?? '', memo: manga.memo ?? '' }),
  download: (source: string, manga: QManga, chapters: QChapter[]) =>
    call<{ added: number }>('download', {
      source,
      url: manga.url,
      title: manga.title,
      thumbnail: manga.thumbnail ?? '',
      memo: manga.memo ?? '',
      chapters: chapters.map(({ url, name, scanlator, number, date, memo }) => ({ url, name, scanlator: scanlator ?? '', number, date, memo: memo ?? '' })),
    }),
  cancel: (job?: string) => call<object>('download-cancel', job ? { job } : {}),
  /** Failed chapters (or one) queued again; `rejected` from an app before 1.2.13. */
  retry: (job?: string) => call<{ again: number }>('download-retry', job ? { job } : {}).then((a) => a.again),
  clearJobs: () => call<object>('download-clear'),
  /** How many pages a chapter has, asked of the source (read without downloading). */
  pages: (source: string, chapter: string, memo?: string | null) => call<{ count: number }>('pages', { source, chapter, memo: memo ?? '' }).then((a) => a.count),
  kept: () => call<{ files: { path: string; size: number; at: number }[] }>('kept').then((a) => a.files),
  onJob: (callback: (job: QJob) => void) => ANDROID_BRIDGE?.onQuellenJob((job) => callback(job as QJob)) ?? (() => undefined),
}

/** A source's picture, fetched by the app with the source's own headers. */
export function pictureUrl(source: string, address: string | null | undefined): string | null {
  if (!address) return null
  return `/__app/quellen/bild?q=${encodeURIComponent(source)}&u=${encodeURIComponent(address)}`
}

/** Mihon's language codes, as people read them. */
export function languageName(code: string): string {
  if (code === 'all') return 'Mehrsprachig'
  if (code === 'other' || !code) return 'Andere'
  try {
    return new Intl.DisplayNames(['de'], { type: 'language' }).of(code.replace('_', '-')) ?? code
  } catch {
    return code
  }
}

/** The short code an answer carries, as a sentence. */
/**
 * Why a chapter did not come down, as a [QuellenError]. An app of 1.2.13 sends the exception itself as
 * `error` („SocketTimeoutException: timeout“, „HttpException: HTTP error 403“) — read as a code, it matched
 * nothing, and the page said only „Die Quelle meldete einen Fehler.“ From 1.2.14 on code and detail come apart.
 */
export function jobProblem(job: Pick<QJob, 'error' | 'detail'>): QuellenError {
  const error = job.error ?? ''
  if (/^[a-z-]+$/.test(error)) return new QuellenError(error, job.detail ?? undefined)
  if (/nicht beschreibbar|nicht anlegbar|IOException: rename|EACCES|ENOSPC|No space|Permission denied|SecurityException/i.test(error)) return new QuellenError('storage', error)
  if (/HttpException|Timeout|UnknownHost|ConnectException|SSL|Socket|EOFException|IOException|connection/i.test(error)) return new QuellenError('network', error)
  return new QuellenError('source', error || undefined)
}

/** A reason in plain words: „HttpException: HTTP error 403“ is „HTTP 403“, a timeout says so. */
function plainDetail(detail?: string): string | undefined {
  if (!detail) return undefined
  const http = /HTTP error (\d+)/.exec(detail)
  if (http) return `HTTP ${http[1]}`
  if (/Timeout/i.test(detail)) return 'Zeitüberschreitung'
  if (/UnknownHost/i.test(detail)) return 'keine Verbindung zum Internet oder Adresse unbekannt'
  return detail
}

export function problemText(error: unknown): string {
  const code = error instanceof QuellenError ? error.code : 'source'
  const detail = plainDetail(error instanceof QuellenError ? error.detail : error instanceof Error ? error.message : undefined)
  switch (code) {
    case 'rejected':
      return 'Diese Fassung der App kennt Quellen noch nicht. Aktualisieren Sie Sondra (oben „Nach Updates suchen“).'
    case 'android-too-old':
      return 'Quellen brauchen Android 8 oder neuer — wie Mihon.'
    case 'not-https':
      return 'Die Adresse muss mit https:// beginnen.'
    case 'not-a-store':
    case 'legacy-address':
      return 'Unter dieser Adresse liegt kein Store. Gemeint ist die Adresse, die Sie in Mihon unter „Erweiterungs-Repos“ eintragen würden.'
    case 'no-key':
      return 'Dieser Store nennt keinen Schlüssel — Sondra fügt ihn deshalb nicht hinzu.'
    case 'key-changed':
      return 'Der Store nennt inzwischen einen anderen Schlüssel als beim Hinzufügen. Sondra vertraut ihm deshalb nicht mehr; entfernen Sie ihn und fügen Sie ihn nur neu hinzu, wenn Sie wissen, warum.'
    case 'wrong-key':
      return 'Diese Erweiterung ist nicht mit dem Schlüssel des Stores signiert und wurde nicht installiert.'
    case 'unsigned':
      return 'Diese Erweiterung ist nicht signiert und wurde nicht installiert.'
    case 'lib':
      return 'Diese Erweiterung ist für eine andere Fassung von Mihon geschrieben (nur 1.4 und 1.6 laufen).'
    case 'downgrade':
      return 'Installiert ist schon eine neuere Fassung.'
    case 'not-apk':
    case 'not-extension':
    case 'wrong-package':
    case 'malformed':
      return 'Die geladene Datei ist keine Erweiterung für Mihon.'
    case 'untrusted':
      return 'Der Store dieser Erweiterung ist nicht mehr hinzugefügt.'
    case 'too-large':
      return 'Die Datei ist ungewöhnlich gross; Sondra hat sie nicht geladen.'
    case 'no-source':
      return 'Diese Quelle ist nicht mehr installiert.'
    case 'no-pages':
      return 'Die Quelle nannte für dieses Kapitel keine Seiten.'
    case 'storage':
      return `Sondra konnte das Kapitel nicht in „Download/Sondra/Lesen“ speichern${detail ? ` (${detail})` : ''}.`
    case 'permission':
      return 'Ohne Erlaubnis für den Speicher kann Sondra nichts nach „Download“ schreiben.'
    case 'network':
      return `Die Seite antwortete nicht${detail ? ` (${detail})` : ''}.`
    case 'no-app':
      return 'Quellen gibt es nur in der Android-App.'
    default:
      return `Die Quelle meldete einen Fehler${detail ? `: ${detail}` : ''}.`
  }
}

/**
 * What Sondra downloaded onto this phone, as a library root (`downloads/<Quelle>/<Titel>/<Kapitel>.cbz`
 * like Mihon's folder). The app serves exactly the files on its kept list under `/__app/mihon/`, with
 * Range, so a CBZ is read from its end as from a folder or Drive.
 */
export async function phoneRoot(): Promise<MangaRoot> {
  const files = await quellen.kept()
  // The app lists `downloads/<Quelle>/…` and serves exactly that path; the library wants the same form.
  const sizes = new Map(files.map((file) => [keptPath(file.path), file.size]))
  const asked = new Map(files.map((file) => [keptPath(file.path), file.path]))
  const address = (path: string) => `/__app/mihon/${(asked.get(path) ?? path).split('/').map(encodeURIComponent).join('/')}`
  const fetched = async (path: string, init?: RequestInit) => {
    const response = await fetch(address(path), { cache: 'no-store', ...init })
    if (!response.ok) throw new Error(response.status === 404 ? 'Die Datei liegt nicht mehr auf dem Handy.' : `Antwort ${response.status}`)
    return response
  }
  return {
    name: 'Auf diesem Handy',
    id: 'phone:mihon',
    paths: [...sizes.keys()],
    truncated: false,
    blob: async (path) => (await fetched(path)).blob(),
    byteSource: async (path) => {
      const size = sizes.get(path) ?? 0
      let whole: Promise<Blob> | null = null
      return {
        size,
        async read(start, end) {
          if (!whole) {
            const response = await fetched(path, { headers: { Range: `bytes=${start}-${end - 1}` } })
            if (response.status === 206) return new Uint8Array(await response.arrayBuffer())
            // The whole file came back; keep it rather than ask again for every piece.
            whole = response.blob()
          }
          return blobSource(await whole).read(start, end)
        },
      }
    },
  }
}

/** One page of a chapter read without downloading it, fetched by the app from the source. */
export function onlinePageUrl(source: string, chapter: string, index: number): string {
  return `/__app/quellen/seite?q=${encodeURIComponent(source)}&c=${encodeURIComponent(chapter)}&i=${index}`
}
