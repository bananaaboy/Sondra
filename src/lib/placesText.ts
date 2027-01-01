/**
 * How the places of „Lesen“ are written down on this device (1.3.15): the
 * chapters read (`sondra:lesen:stand`) and the ones made unread
 * (`sondra:lesen:entfernt`), each filed under `serie|kapitel`.
 *
 * Until 1.3.14 every place was a line of its own with the series' name in it,
 * and to keep that small only 5 000 were kept — so whoever had read more could
 * mark what they liked: a chapter ticked by hand carries the oldest date, was
 * cut off in the same breath, and stood there unread. Written by series, with
 * a ticked chapter as one number, twenty thousand places weigh what five
 * thousand did, and nothing needs cutting.
 *
 * Short lists stay as they were — one object, readable by anything —, and both
 * forms are read, also mixed: a page of an older version still open may have
 * written its lines beside.
 *
 * What is read is remembered with its text, and handed out as the same object
 * until that text changes: nobody writes into it.
 */

import type { ReadStand } from './manga'

/** Above this many entries they are written by series. */
const PLAIN_UP_TO = 1500

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** `{ v: 2, s: { serie: { kapitel: … } }, x: { key: … } }` — `x` for keys that name no chapter. */
function pack<T>(map: Record<string, T>, brief: (value: T) => unknown): string {
  const keys = Object.keys(map)
  if (keys.length <= PLAIN_UP_TO) return JSON.stringify(map)
  const series: Record<string, Record<string, unknown>> = {}
  const other: Record<string, unknown> = {}
  for (const key of keys) {
    const cut = key.indexOf('|')
    if (cut < 0) other[key] = brief(map[key])
    else (series[key.slice(0, cut)] ??= {})[key.slice(cut + 1)] = brief(map[key])
  }
  return JSON.stringify({ v: 2, s: series, ...(Object.keys(other).length > 0 ? { x: other } : {}) })
}

function unpack<T>(text: string, full: (value: unknown) => T | null): Record<string, T> {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return {}
  }
  if (!isObject(raw)) return {}
  const out: Record<string, T> = {}
  const take = (key: string, value: unknown) => {
    const entry = full(value)
    if (entry !== null) out[key] = entry
  }
  const packed = raw.v === 2 && isObject(raw.s)
  if (packed) {
    for (const [title, chapters] of Object.entries(raw.s as Record<string, unknown>)) {
      if (isObject(chapters)) for (const [chapter, value] of Object.entries(chapters)) take(`${title}|${chapter}`, value)
    }
    if (isObject(raw.x)) for (const [key, value] of Object.entries(raw.x)) take(key, value)
  }
  for (const [key, value] of Object.entries(raw)) if (!packed || !['v', 's', 'x'].includes(key)) take(key, value)
  return out
}

/** A chapter ticked by hand (page 1 of 1, the oldest date) is the time it was ticked; any other place its numbers. */
function briefStand(stand: ReadStand): unknown {
  if (stand.page === 0 && stand.total === 1 && stand.at === 1) return stand.mt ?? 0
  const rest = stand.mt === undefined ? [] : [stand.mt === stand.at ? 0 : stand.mt]
  return [stand.page, stand.total, stand.at, ...rest]
}
function fullStand(value: unknown): ReadStand | null {
  if (isNumber(value)) return { page: 0, total: 1, at: 1, ...(value > 0 ? { mt: value } : {}) }
  if (Array.isArray(value)) {
    const [page, total, at, mt] = value as unknown[]
    if (!isNumber(page) || !isNumber(total) || !isNumber(at)) return null
    return { page, total, at, ...(isNumber(mt) ? { mt: mt === 0 ? at : mt } : {}) }
  }
  return isObject(value) ? (value as unknown as ReadStand) : null
}

function remembered<T>(read: (text: string) => Record<string, T>, write: (map: Record<string, T>) => string) {
  let last: { text: string; map: Record<string, T> } | null = null
  return {
    read(text: string | null): Record<string, T> {
      if (!text) return {}
      if (last?.text !== text) last = { text, map: read(text) }
      return last.map
    },
    write(map: Record<string, T>): string {
      const text = write(map)
      last = { text, map }
      return text
    },
  }
}

export const standsText = remembered<ReadStand>(
  (text) => unpack(text, fullStand),
  (stands) => pack(stands, briefStand),
)
/** The few places of the reader that is open, beside the long list (`savePlace` in `manga.ts`). */
export const hereText = remembered<ReadStand>(
  (text) => unpack(text, fullStand),
  (stands) => JSON.stringify(stands),
)
export const removedText = remembered<number>(
  (text) => unpack(text, (value) => (isNumber(value) ? value : null)),
  (removed) => pack(removed, (at) => at),
)

/**
 * How many times longer a copy of the whole may wait: the database and the round with Drive carry every place each
 * time, and in the middle of a chapter that is several megabytes for one page turned. Leaving the page or putting it
 * away still writes at once.
 */
export const patience = (text: string | null): number => Math.min(8, 1 + Math.floor((text?.length ?? 0) / 250_000))
