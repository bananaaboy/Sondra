/**
 * An address that names a part of a tool (1.3.10, for the widgets of the Android app): `#serien/<id>` opens that
 * series, `#lesen/neu` the list of new chapters. Read by `usePanelRoute`, which then leaves only the tool in the address.
 */
import { requestOpenSeries } from './merkliste'

export const OPEN_NEW_EVENT = 'sondra:lesen-neu'
let newWanted = false

/** Asked for before „Lesen“ was there: taken when it opens. */
export function takeNewChaptersWanted(): boolean {
  const wanted = newWanted
  newWanted = false
  return wanted
}

/** The tool of an address, and what in it is asked for. */
export function splitHash(hash: string): { slug: string; part: string } {
  let text = hash.replace(/^#/, '')
  try {
    text = decodeURIComponent(text)
  } catch {
    // An address cut in the middle of a sign: read as it stands.
  }
  const [slug, ...rest] = text.split('/')
  return { slug: slug.trim().toLowerCase(), part: rest.join('/').trim() }
}

export function openPart(slug: string, part: string): void {
  if (slug === 'serien') requestOpenSeries(part)
  else if (slug === 'lesen' && part === 'neu') {
    newWanted = true
    window.dispatchEvent(new Event(OPEN_NEW_EVENT))
  }
}

/** Told on `window` when a series is asked for while „Lesen“ stands (the same name as in `globalSearch.ts`). */
export const OPEN_LESEN_EVENT = 'sondra:lesen-open'
export interface OpenLesenRequest {
  title?: string
  seriesId?: string
}
/**
 * A series of „Lesen“ asked for from elsewhere — the search over everything, a kept title —, taken when the library
 * stands. Only in memory: until 1.3.16 it went through `sessionStorage`, which the browser writes to its disk as it is.
 */
let lesenWanted: OpenLesenRequest | null = null
export function wantLesen(request: OpenLesenRequest): void {
  const title = request.title?.trim() || undefined
  const seriesId = request.seriesId?.trim() || undefined
  lesenWanted = title || seriesId ? { title, seriesId } : null
}
export const lesenAsked = (): OpenLesenRequest | null => lesenWanted
export function takeLesen(): OpenLesenRequest | null {
  const wanted = lesenWanted
  lesenWanted = null
  return wanted
}
