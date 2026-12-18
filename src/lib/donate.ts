/**
 * Donations: Sondra stays free, open source and without ads, and a donation unlocks nothing.
 *
 * Two ways, never both in one place:
 * - the Microsoft Store build asks the app (desktop/storeDonate.mjs → SondraStore.exe): the add-ons of the kind
 *   „Developer-managed consumable“ in Partner Center are the amounts, the Store's own dialog takes the money;
 * - everywhere else — website, setup, portable, Android app — a link, if one was set at build time
 *   (`SPENDEN_URL` or `VITE_SPENDEN_URL`, https only). Nothing is built in: without it there is no donation part.
 * The Store build shows no link even when one is set: there the Store's way is the one.
 */

import { useEffect, useState } from 'react'
import { APP_BRIDGE } from './desktop'

export interface Donation {
  id: string
  title: string
  description: string
  /** As the Store formats it for this person: „CHF 3.00“, „3,00 €“. */
  price: string
}

/**
 * A link either just opens the donation page, or — with `{betrag}` in it, as in `https://paypal.me/name/{betrag}` —
 * takes the amount chosen here (`amounts`), in the currency set beside it (`SPENDEN_WAEHRUNG`, default CHF).
 */
export type DonationRoute = { kind: 'store' } | { kind: 'link'; url: string; amounts: boolean; currency: string } | null

export type DonationList = { ok: true; items: Donation[] } | { ok: false; reason: string }

export type DonationResult = { status: 'done' } | { status: 'cancelled' } | { status: 'error'; reason: string }

/** A Store ID: twelve characters, capitals and digits. */
const STORE_ID = /^[0-9A-Z]{12}$/

/** Where the chosen amount goes in a donation link. */
export const AMOUNT_MARK = '{betrag}'

/** An https address (with at most one `{betrag}` in it), or nothing. */
export function cleanLink(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  const text = raw.trim()
  if (text.split(AMOUNT_MARK).length > 2) return null
  try {
    const url = new URL(text.replace(AMOUNT_MARK, '0'))
    if (url.protocol !== 'https:') return null
    return text.includes(AMOUNT_MARK) ? text : url.href
  } catch {
    return null
  }
}

/** The link for one amount: „7“ or „7.50“ in place of `{betrag}`. */
export function linkFor(template: string, amount: number): string {
  const value = Math.round(amount * 100) / 100
  return template.replace(AMOUNT_MARK, encodeURIComponent(Number.isInteger(value) ? String(value) : value.toFixed(2)))
}

const LINK = cleanLink(import.meta.env.VITE_SPENDEN_URL)
const CURRENCY = (typeof import.meta.env.VITE_SPENDEN_WAEHRUNG === 'string' && /^[A-Za-z€$£¥ ]{1,8}$/.test(import.meta.env.VITE_SPENDEN_WAEHRUNG.trim())
  ? import.meta.env.VITE_SPENDEN_WAEHRUNG.trim()
  : 'CHF')

/** The amounts a link with `{betrag}` offers before „Eigener Betrag“. */
export const LINK_AMOUNTS = [2, 4, 8, 15, 30]

/** The highest amount typed in by hand. */
export const MAX_OWN_AMOUNT = 1000

/* -- Names ----------------------------------------------------------------------------------------------------------- */

/**
 * Sondra's own names for the amounts, from small to large — the Store's titles are not shown, so the names stay the
 * same whatever Partner Center calls the add-ons. A name belongs to amounts up to `upTo`; two amounts that would share
 * one, the larger takes the next name up.
 */
export const DONATION_NAMES: { name: string; line: string; upTo: number }[] = [
  { name: 'Ein Kaffee', line: 'Für die nächste lange Nacht am Code.', upTo: 2 },
  { name: 'Eine Folge', line: 'Klein, aber es kommt an.', upTo: 4 },
  { name: 'Ein Filmabend', line: 'Ein Abend Arbeit an neuen Funktionen.', upTo: 9 },
  { name: 'Eine Staffel', line: 'Hilft, Sondra über Wochen weiterzubauen.', upTo: 19 },
  { name: 'Die ganze Serie', line: 'Ein grosser Schub für alles, was noch kommt.', upTo: 49 },
  { name: 'Das ganze Studio', line: 'Trägt Sondra ein gutes Stück durchs Jahr.', upTo: Number.POSITIVE_INFINITY },
]

/** A name for each amount, in the order given (smallest first); beyond the last name, „Grosszügig“, „Grosszügig 2“ … */
export function nameAmounts(values: number[]): { name: string; line: string }[] {
  let next = 0
  return values.map((value) => {
    let index = DONATION_NAMES.findIndex((entry) => value <= entry.upTo)
    if (index < next) index = next
    next = index + 1
    const beyond = index - DONATION_NAMES.length
    return DONATION_NAMES[index] ?? { name: beyond === 0 ? 'Grosszügig' : `Grosszügig ${beyond + 1}`, line: 'Danke für so viel Vertrauen.' }
  })
}

/**
 * The amount in a formatted price, for ordering only: „CHF 1’000.50“ → 1000.5, „3,00 €“ → 3. The last „.“ or „,“
 * followed by one or two digits is the decimal point; every other separator groups thousands.
 */
export function priceValue(price: string): number {
  const digits = price.replace(/[^\d.,]/g, '')
  if (!digits) return Number.POSITIVE_INFINITY
  const decimal = /[.,](\d{1,2})$/.exec(digits)
  const whole = (decimal ? digits.slice(0, decimal.index) : digits).replace(/[.,]/g, '')
  const value = Number(`${whole || '0'}.${decimal ? decimal[1] : '0'}`)
  return Number.isFinite(value) ? value : Number.POSITIVE_INFINITY
}

/** What the helper answered, checked field by field; smallest amount first. */
export function readDonations(answer: unknown): DonationList {
  if (!answer || typeof answer !== 'object') return { ok: false, reason: 'helper' }
  const value = answer as { ok?: unknown; reason?: unknown; products?: unknown }
  if (value.ok !== true) return { ok: false, reason: typeof value.reason === 'string' ? value.reason : 'helper' }
  const text = (field: unknown, max: number) => (typeof field === 'string' ? field.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '')
  const items: Donation[] = []
  for (const entry of Array.isArray(value.products) ? value.products : []) {
    if (!entry || typeof entry !== 'object') continue
    const product = entry as Record<string, unknown>
    // Checked whole, never cut to length: a longer string is no Store ID.
    const id = typeof product.id === 'string' ? product.id.trim() : ''
    if (!STORE_ID.test(id)) continue
    items.push({ id, title: text(product.title, 80) || 'Spende', description: text(product.description, 300), price: text(product.price, 32) })
  }
  items.sort((a, b) => priceValue(a.price) - priceValue(b.price) || a.title.localeCompare(b.title, 'de'))
  return { ok: true, items }
}

/** What a purchase came to. */
export function readPurchase(answer: unknown): DonationResult {
  if (!answer || typeof answer !== 'object') return { status: 'error', reason: 'helper' }
  const value = answer as { ok?: unknown; status?: unknown; reason?: unknown }
  if (value.ok === true && value.status === 'done') return { status: 'done' }
  if (value.ok === true && value.status === 'cancelled') return { status: 'cancelled' }
  return { status: 'error', reason: typeof value.reason === 'string' ? value.reason : 'helper' }
}

let route: Promise<DonationRoute> | null = null

/** Which way to donate exists here; asked once. */
export function donationRoute(): Promise<DonationRoute> {
  route ??= (async (): Promise<DonationRoute> => {
    const ask = APP_BRIDGE?.donate
    if (ask) {
      try {
        const status = (await ask('status')) as { available?: boolean; store?: boolean } | null
        if (status?.available) return { kind: 'store' }
        if (status?.store) return null
      } catch {
        // an app without the door: as if none
      }
    }
    return LINK ? { kind: 'link', url: LINK, amounts: LINK.includes(AMOUNT_MARK), currency: CURRENCY } : null
  })()
  return route
}

/** The way to donate, once known (null until then, and where there is none). */
export function useDonationRoute(): DonationRoute {
  const [known, setKnown] = useState<DonationRoute>(null)
  useEffect(() => {
    let live = true
    void donationRoute().then((value) => {
      if (live) setKnown(value)
    })
    return () => {
      live = false
    }
  }, [])
  return known
}

export async function loadDonations(): Promise<DonationList> {
  const ask = APP_BRIDGE?.donate
  if (!ask) return { ok: false, reason: 'unavailable' }
  try {
    return readDonations(await ask('products'))
  } catch {
    return { ok: false, reason: 'helper' }
  }
}

export async function giveDonation(id: string): Promise<DonationResult> {
  const ask = APP_BRIDGE?.donate
  if (!ask || !STORE_ID.test(id)) return { status: 'error', reason: 'unavailable' }
  try {
    return readPurchase(await ask('buy', id))
  } catch {
    return { status: 'error', reason: 'helper' }
  }
}

/** One sentence for what went wrong. */
export function donationProblem(reason: string): string {
  switch (reason) {
    case 'network':
      return 'Keine Verbindung zum Microsoft Store. Bitte später noch einmal.'
    case 'server':
    case 'store':
      return 'Der Microsoft Store hat die Spende nicht abgeschlossen.'
    case 'busy':
      return 'Es ist schon ein Fenster des Stores offen.'
    case 'timeout':
      return 'Der Microsoft Store hat nicht geantwortet.'
    default:
      return 'Das hat nicht geklappt. Bitte später noch einmal.'
  }
}

/* -- An amount of one's own ------------------------------------------------------------------------------------------ */

/**
 * The Store sells fixed prices only, so an amount of one's own is made of the add-ons there: the fewest purchases that
 * add up to it exactly, else the nearest below it — each one its own confirmation in the Store's window. Worked in
 * cents; at most `MAX_STEPS` purchases.
 */
export const MAX_STEPS = 6

export interface DonationPlan {
  steps: Donation[]
  /** What the steps add up to. */
  total: number
  /** Whether that is the amount asked for. */
  exact: boolean
}

export function planDonation(items: Donation[], wanted: number): DonationPlan | null {
  const coins = items
    .map((item) => ({ item, cents: Math.round(priceValue(item.price) * 100) }))
    .filter((coin) => Number.isFinite(coin.cents) && coin.cents > 0)
  const target = Math.round(wanted * 100)
  if (!coins.length || !(target > 0) || target > MAX_OWN_AMOUNT * 100) return null
  // Fewest coins for every sum up to the target; -1 where it cannot be made.
  const fewest = new Int16Array(target + 1).fill(-1)
  const last = new Int16Array(target + 1).fill(-1)
  fewest[0] = 0
  for (let sum = 1; sum <= target; sum += 1) {
    for (let index = 0; index < coins.length; index += 1) {
      const before = sum - coins[index].cents
      if (before < 0 || fewest[before] < 0) continue
      const count = fewest[before] + 1
      if (fewest[sum] < 0 || count < fewest[sum]) {
        fewest[sum] = count
        last[sum] = index
      }
    }
  }
  for (let sum = target; sum > 0; sum -= 1) {
    if (fewest[sum] < 0 || fewest[sum] > MAX_STEPS) continue
    const steps: Donation[] = []
    for (let rest = sum; rest > 0; rest -= coins[last[rest]].cents) steps.push(coins[last[rest]].item)
    steps.sort((a, b) => priceValue(b.price) - priceValue(a.price))
    return { steps, total: sum / 100, exact: sum === target }
  }
  return null
}

/** An amount written the way a price from the Store is written: „CHF 7.00“ after „CHF 3.00“, „7,00 €“ after „3,00 €“. */
export function formatLike(sample: string, value: number): string {
  const match = /\d[\d.,’' ]*/.exec(sample)
  const comma = match ? /,\d{1,2}\s*$/.test(match[0].trim()) : false
  const text = value.toFixed(2).replace('.', comma ? ',' : '.')
  if (!match) return text
  return sample.slice(0, match.index) + text + (match[0].endsWith(' ') ? ' ' : '') + sample.slice(match.index + match[0].length)
}

/** A typed amount: „7“, „7.5“, „7,50“ → 7.5; anything else, or out of range, NaN. */
export function readAmount(text: string): number {
  const clean = text.trim().replace(/[’' ]/g, '').replace(',', '.')
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(clean)) return Number.NaN
  const value = Number(clean)
  return value > 0 && value <= MAX_OWN_AMOUNT ? value : Number.NaN
}
