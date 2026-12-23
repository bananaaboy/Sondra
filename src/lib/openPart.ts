/**
 * An address that names a part of a tool (1.3.10, for the widgets of the Android app): `#merkliste/<id>` opens that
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
  if (slug === 'merkliste') requestOpenSeries(part)
  else if (slug === 'lesen' && part === 'neu') {
    newWanted = true
    window.dispatchEvent(new Event(OPEN_NEW_EVENT))
  }
}
