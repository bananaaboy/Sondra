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

export type DonationRoute = { kind: 'store' } | { kind: 'link'; url: string } | null

export type DonationList = { ok: true; items: Donation[] } | { ok: false; reason: string }

export type DonationResult = { status: 'done' } | { status: 'cancelled' } | { status: 'error'; reason: string }

/** A Store ID: twelve characters, capitals and digits. */
const STORE_ID = /^[0-9A-Z]{12}$/

/** An https address, or nothing. */
export function cleanLink(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  try {
    const url = new URL(raw.trim())
    return url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

const LINK = cleanLink(import.meta.env.VITE_SPENDEN_URL)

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
    return LINK ? { kind: 'link', url: LINK } : null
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
