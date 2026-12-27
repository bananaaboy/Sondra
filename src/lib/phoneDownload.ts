/**
 * Downloading on the phone, in the Android app (`YtDlp.java`, 1.3.16).
 *
 * The app brings yt-dlp and FFmpeg and writes straight into a file. The page only says what it wants and shows how it
 * goes: a film never lies in the page's memory, which on a phone ends the page and, with it, everything open in it.
 *
 * The jobs live in this module, not in a panel: leaving the tool and coming back still shows them, and a page loaded
 * anew asks the app what is still running. An event can get lost (the page was asleep), so whoever waits asks as well.
 */
import { useSyncExternalStore } from 'react'

import { ANDROID_BRIDGE, type YtdlpEvent, type YtdlpInfo } from './android'
import type { StudioResult, StudioStream } from './studio'

/** The app's own version, as its user agent says it; null outside the app. */
const appVersion = typeof navigator === 'undefined' ? null : (/\bSondraAndroid\/(\d+)\.(\d+)\.(\d+)/.exec(navigator.userAgent)?.slice(1).map(Number) ?? null)

/**
 * Whether the app downloads by itself. Every app before 1.3.16 ended at the first start of yt-dlp, so none of them is
 * asked for it: the page of an old app is this one, too.
 */
export const PHONE_DOWNLOADS = ANDROID_BRIDGE !== null && appVersion !== null && appVersion[0] * 10000 + appVersion[1] * 100 + appVersion[2] >= 10316
/** An app that has to be updated before anything but Sondra's own sites can be downloaded in it. */
export const PHONE_OUTDATED = ANDROID_BRIDGE !== null && !PHONE_DOWNLOADS

export interface PhoneJob {
  job: string
  title: string
  label: string
  status: YtdlpEvent['status'] | 'starting'
  progress: number
  eta: number
  savedPath?: string
  offeredUrl?: string
  name?: string
  bytes?: number
  error?: string
  /** Shown where it was started (a row of the list), so not a second time under „Auf dem Telefon“. */
  quiet?: boolean
}

let jobs: PhoneJob[] = []
const listeners = new Set<() => void>()
const setJobs = (next: PhoneJob[]) => {
  jobs = next
  for (const listener of listeners) listener()
}
const over = (job: PhoneJob) => job.status === 'done' || job.status === 'error' || job.status === 'cancelled'

function take(event: YtdlpEvent) {
  setJobs(
    jobs.map((entry) => {
      // What is over stays as it ended: a late „läuft“ does not wake it again.
      if (entry.job !== event.job || over(entry)) return entry
      return {
        ...entry,
        status: event.status,
        progress: event.status === 'done' ? 100 : (event.progress ?? entry.progress),
        eta: event.eta ?? -1,
        name: event.name ?? entry.name,
        savedPath: event.savedPath ?? entry.savedPath,
        offeredUrl: event.offeredUrl ?? entry.offeredUrl,
        bytes: event.bytes ?? entry.bytes,
        error: event.error,
      }
    }),
  )
}

/** Asks the app for what is still open here; a job it does not know any more ended with the app. */
async function catchUp() {
  if (!PHONE_DOWNLOADS || !ANDROID_BRIDGE || !jobs.some((entry) => !over(entry))) return
  const known = await ANDROID_BRIDGE.ytdlpState().catch(() => null)
  if (!known) return
  for (const event of known) take(event)
  const names = new Set(known.map((event) => event.job))
  if (jobs.some((entry) => !over(entry) && !names.has(entry.job))) {
    setJobs(jobs.map((entry) => (over(entry) || names.has(entry.job) ? entry : { ...entry, status: 'error', error: 'Sondra wurde unterwegs beendet.' })))
  }
}

let clock: ReturnType<typeof setInterval> | undefined
function keepAsking() {
  if (clock !== undefined) return
  clock = setInterval(() => {
    if (jobs.some((entry) => !over(entry))) void catchUp()
    else {
      clearInterval(clock)
      clock = undefined
    }
  }, 3000)
}

if (PHONE_DOWNLOADS && ANDROID_BRIDGE) {
  ANDROID_BRIDGE.onYtdlp(take)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void catchUp())
  // This page may be a new one while the app still downloads (WebView ended and was built anew).
  void ANDROID_BRIDGE.ytdlpState().then((known) => {
    const missing = known.filter((event) => event.status === 'running' && !jobs.some((entry) => entry.job === event.job))
    if (!missing.length) return
    setJobs([...jobs, ...missing.map((event) => ({ job: event.job, title: event.title ?? '', label: '', status: event.status, progress: event.progress ?? 0, eta: event.eta ?? -1 }))])
    keepAsking()
  }, () => undefined)
}

export function usePhoneJobs(): PhoneJob[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => jobs,
  )
}

export interface PhoneOrder {
  url: string
  mode: 'video' | 'audio'
  /** At most this many lines; 0 for the best. */
  height?: number
  audioFormat?: 'm4a' | 'mp3' | 'opus' | 'flac' | 'wav'
  title: string
  /** „Video · 1080p“, shown beside the title. */
  label: string
  name?: string
  subFolder?: string
  keep?: boolean
  offer?: boolean
  quiet?: boolean
}

/** Hands a download to the app; returns the job's name. Throws with a sentence when it did not start. */
export async function startOnPhone(order: PhoneOrder): Promise<string> {
  if (!ANDROID_BRIDGE || !PHONE_DOWNLOADS) throw new Error('Das geht in der Android-App ab Sondra 1.3.16.')
  const { label, quiet, ...fields } = order
  const answer = await ANDROID_BRIDGE.ytdlpDownload({ audioFormat: 'm4a', ...fields, height: order.height ?? 0 })
  if (!answer.ok || !answer.job) {
    throw new Error(answer.error === 'permission' ? 'Ohne Speicher-Erlaubnis kann Sondra nicht in Downloads speichern.' : (answer.error ?? 'Der Download liess sich nicht starten.'))
  }
  setJobs([{ job: answer.job, title: order.title || order.url, label, status: 'starting', progress: 0, eta: -1, quiet }, ...jobs])
  keepAsking()
  return answer.job
}

/** Ends a download. It is over here at once; the app clears up what is half written. */
export function cancelOnPhone(job: string): void {
  void ANDROID_BRIDGE?.ytdlpCancel(job)
  take({ job, status: 'cancelled' })
}

/** Starts a download and waits until it lies where it should; `onProgress` with 0–100. */
export async function downloadOnPhone(order: PhoneOrder, options: { signal?: AbortSignal; onProgress?: (percent: number) => void } = {}): Promise<PhoneJob> {
  const { signal, onProgress } = options
  const aborted = () => new DOMException('Übertragung abgebrochen.', 'AbortError')
  if (signal?.aborted) throw aborted()
  const job = await startOnPhone(order)
  return new Promise<PhoneJob>((resolve, reject) => {
    const stop = () => cancelOnPhone(job)
    const settle = () => {
      listeners.delete(look)
      signal?.removeEventListener('abort', stop)
    }
    const look = () => {
      const entry = jobs.find((one) => one.job === job)
      if (!entry) return
      if (!over(entry)) return onProgress?.(entry.progress)
      settle()
      if (entry.status === 'done') resolve(entry)
      else if (entry.status === 'cancelled') reject(aborted())
      else reject(new Error(entry.error ?? 'Nicht geladen.'))
    }
    listeners.add(look)
    signal?.addEventListener('abort', stop, { once: true })
    if (signal?.aborted) stop()
    look()
  })
}

/* -- What goes to the app ------------------------------------------------------------------------------------------ */

/** AniWorld and its hosters keep Sondra's own extractors; every other address goes to yt-dlp. */
const OWN_EXTRACTORS =
  /(?:^|\.)(?:aniworld\.(?:to|la)|s\.to|serienstream\.(?:to|sx)|voe\.sx|filemoon\.(?:sx|to|in|nl|wf)|vidmoly\.(?:to|me|net)|doodstream\.com|dood\.(?:to|so|ws|wf)|streamtape\.com|vidoza\.net)$/i

export function forDevice(url: string): boolean {
  if (!PHONE_DOWNLOADS) return false
  try {
    return !OWN_EXTRACTORS.test(new URL(url).hostname)
  } catch {
    return false
  }
}

/** Files up to here may still pass through the page, for the session's sake. */
export const PAGE_LIMIT = 60 * 1024 * 1024

/** What yt-dlp found, in the shape the downloader's lists know: one stream per height, fetched by the app. */
export function phoneResult(url: string, info: YtdlpInfo): StudioResult {
  const base = { ext: 'mp4', mime: 'video/mp4', bytes: null, token: '', width: null, hasAudio: true }
  const heights = info.heights.filter((height, index, all) => all.indexOf(height) === index)
  const streams: StudioStream[] = info.video
    ? (heights.length ? heights : [0]).map((height, index) => ({
        ...base,
        id: `phone-${height}`,
        label: height ? `${height}p` : 'Video',
        hasVideo: true,
        height: height || null,
        // The first is „the best there is“: asked for without a height, it also finds what has none.
        phone: { url, height: index === 0 ? 0 : height },
      }))
    : [{ ...base, id: 'phone-audio', label: 'Ton', ext: 'm4a', mime: 'audio/mp4', hasVideo: false, height: null, phone: { url, height: 0 } }]
  return { source: 'direct', kind: 'direct', title: info.title || url, author: info.uploader || null, durationSeconds: info.duration || null, thumbnail: info.thumbnail || null, streams }
}
