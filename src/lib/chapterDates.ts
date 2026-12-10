/**
 * When each chapter of „Lesen“ came (1.3.2, „man soll sehen, von wann jedes Chapter ist“). A chapter is a file, and
 * the date is the file's: when it was put into the folder, Drive or the phone — for a chapter from „Quellen“ that is
 * when it was loaded; the date the source gives (`date_upload`) stands on the chapter in „Quellen“ itself.
 *
 * Where the listing says it (Drive, the phone, a picked folder) it costs nothing. A folder on the device is asked one
 * file at a time, only for the series that is open, six at once, and kept (`mangaCache`, store `dates`) — the second
 * visit reads nothing.
 */
import { useEffect, useState } from 'react'
import type { Chapter, MangaRoot, Series } from './manga'
import { keepDates, keptDates } from './mangaCache'

/** The file whose date a chapter has: itself, or the first page of a folder of pages. */
function fileOf(chapter: Chapter, paths: readonly string[]): string | null {
  if (chapter.type !== 'folder') return chapter.path
  const inside = `${chapter.path}/`
  let first: string | null = null
  for (const path of paths) if (path.startsWith(inside) && (first === null || path < first)) first = path
  return first
}

/** Chapter id → ms, filled as the dates come. */
export function useChapterDates(root: MangaRoot | null, series: Series | null): Record<string, number> {
  const [dates, setDates] = useState<Record<string, number>>({})
  useEffect(() => {
    setDates({})
    if (!root || !series) return undefined
    let stopped = false
    const below = series.dir ? root.paths.filter((path) => path.startsWith(`${series.dir}/`)) : root.paths
    const files = new Map(series.chapters.map((chapter) => [chapter.id, fileOf(chapter, below)]))
    const known: Record<string, number> = {}
    const missing: [string, string][] = []
    for (const [id, file] of files) {
      const time = file ? root.times?.[file] : undefined
      if (time) known[id] = time
      else if (file) missing.push([id, file])
    }
    setDates(known)
    if (!missing.length || !root.timeOf) return undefined
    const key = `${root.id ?? root.name}|${series.dir}`
    void (async () => {
      const kept = (await keptDates(key).catch(() => null)) ?? {}
      const found: Record<string, number> = {}
      const asked: [string, string][] = []
      for (const [id, file] of missing) {
        if (kept[file]) found[id] = kept[file]
        else asked.push([id, file])
      }
      if (stopped) return
      if (Object.keys(found).length) setDates((now) => ({ ...now, ...found }))
      if (!asked.length) return
      const fresh: Record<string, number> = { ...kept }
      let at = 0
      const worker = async () => {
        while (!stopped && at < asked.length) {
          const [id, file] = asked[at++]
          const time = await root.timeOf!(file).catch(() => null)
          if (time) {
            fresh[file] = time
            if (!stopped) setDates((now) => ({ ...now, [id]: time }))
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(6, asked.length) }, worker))
      void keepDates(key, fresh)
    })()
    return () => {
      stopped = true
    }
  }, [root, series])
  return dates
}

const SHORT = new Intl.DateTimeFormat('de-CH', { day: 'numeric', month: 'short' })
const LONG = new Intl.DateTimeFormat('de-CH', { day: 'numeric', month: 'numeric', year: 'numeric' })
const FULL = new Intl.DateTimeFormat('de-CH', { dateStyle: 'long', timeStyle: 'short' })

/** „Heute“, „Gestern“, „12. Nov.“ this year, „12.11.2025“ before. */
export function chapterDay(ms: number, now = Date.now()): string {
  const day = (value: number) => new Date(value).toDateString()
  if (day(ms) === day(now)) return 'Heute'
  if (day(ms) === day(now - 86_400_000)) return 'Gestern'
  return new Date(ms).getFullYear() === new Date(now).getFullYear() ? SHORT.format(ms) : LONG.format(ms)
}

/**
 * What a chapter row says: when the file came, said as that — a hundred chapters downloaded today all say
 * „hinzugefügt heute“, which must not read as the day they came out.
 */
export function chapterAdded(ms: number, now = Date.now()): string {
  const day = chapterDay(ms, now)
  return `hinzugefügt ${day === 'Heute' || day === 'Gestern' ? day.toLowerCase() : day}`
}

/** For a tooltip: the whole date and time. */
export const chapterWhen = (ms: number): string => FULL.format(ms)
