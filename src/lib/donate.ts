/**
 * Donations: Sondra stays free, open source and without ads, and a donation unlocks nothing.
 *
 * One way everywhere — website, setup, portable, Store build, Android app: a donation page set at build time
 * (`SPENDEN_URL` or `VITE_SPENDEN_URL`, https only). Nothing is built in: without it there is no donation part.
 * The page is someone else's (Stripe, PayPal …); Sondra opens it in the browser and sees no payment data.
 *
 * The setting takes three forms:
 * - one address: a button, the amount is chosen on that page (a Stripe Payment Link with „Kunden wählen den Betrag“);
 * - one address with `{betrag}` in it (`https://paypal.me/name/{betrag}`): the named amounts and one of one's own,
 *   put into the address;
 * - a list `5=https://buy.stripe.com/…, 10=https://…, frei=https://…`: a Stripe Payment Link cannot take an amount
 *   from its address, so each amount has its own link, and `frei` (a link where the amount is chosen there) is the
 *   tile „Eigener Betrag“.
 * The currency beside the amounts is `SPENDEN_WAEHRUNG` (default CHF); the page itself says what is charged.
 */

import { useSyncExternalStore } from 'react'

export type DonationRoute =
  | { kind: 'page'; url: string }
  | { kind: 'template'; url: string; currency: string }
  | { kind: 'links'; amounts: { value: number; url: string }[]; free: string | null; currency: string }
  | null

/** Where the chosen amount goes in a donation link. */
export const AMOUNT_MARK = '{betrag}'

/** At most this many amounts in a list. */
export const MAX_LINKS = 8

/** An https address (with at most one `{betrag}` in it), or nothing. */
export function cleanLink(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  const text = raw.trim()
  if (text.split(AMOUNT_MARK).length > 2) return null
  try {
    const url = new URL(text.replace(AMOUNT_MARK, '0'))
    if (url.protocol !== 'https:' || url.username || url.password) return null
    return text.includes(AMOUNT_MARK) ? text : url.href
  } catch {
    return null
  }
}

const ENTRY = /^(\d{1,4}(?:\.\d{1,2})?|frei)\s*=\s*(\S+)$/i

/**
 * The setting as a way to donate: one address, an address with `{betrag}`, or a list of `amount=address` (and
 * `frei=address`), separated by commas, semicolons or lines. A list with one bad entry is no list — better no donation
 * part than a tile that opens the wrong page.
 */
export function readDonationSetting(raw: unknown, currency = 'CHF'): DonationRoute {
  if (typeof raw !== 'string' || !raw.trim()) return null
  const text = raw.trim()
  if (!/^(\d|frei\s*=)/i.test(text)) {
    const url = cleanLink(text)
    if (!url) return null
    return url.includes(AMOUNT_MARK) ? { kind: 'template', url, currency } : { kind: 'page', url }
  }
  const amounts: { value: number; url: string }[] = []
  let free: string | null = null
  for (const part of text.split(/[,;\n]+/).map((entry) => entry.trim()).filter(Boolean)) {
    const match = ENTRY.exec(part)
    if (!match) return null
    const url = cleanLink(match[2])
    if (!url || url.includes(AMOUNT_MARK)) return null
    if (match[1].toLowerCase() === 'frei') {
      if (free) return null
      free = url
      continue
    }
    const value = Number(match[1])
    if (!(value > 0) || value > MAX_OWN_AMOUNT || amounts.some((entry) => entry.value === value)) return null
    amounts.push({ value, url })
  }
  if (!amounts.length && !free) return null
  if (amounts.length > MAX_LINKS) return null
  amounts.sort((a, b) => a.value - b.value)
  // Only an open amount: that is one page with a button.
  if (!amounts.length && free) return { kind: 'page', url: free }
  return { kind: 'links', amounts, free, currency }
}

/** The link for one amount: „7“ or „7.50“ in place of `{betrag}`. */
export function linkFor(template: string, amount: number): string {
  const value = Math.round(amount * 100) / 100
  return template.replace(AMOUNT_MARK, encodeURIComponent(Number.isInteger(value) ? String(value) : value.toFixed(2)))
}

const CURRENCY = (typeof import.meta.env.VITE_SPENDEN_WAEHRUNG === 'string' && /^[A-Za-z€$£¥ ]{1,8}$/.test(import.meta.env.VITE_SPENDEN_WAEHRUNG.trim())
  ? import.meta.env.VITE_SPENDEN_WAEHRUNG.trim()
  : 'CHF')

/**
 * Donations are on hiatus (22.12.2026, 1.3.9): whatever address a build was given, no way to donate is shown anywhere.
 * `false` brings the part back as it was — nothing else has to change.
 */
export const DONATIONS_PAUSED: boolean = true

/** The setting that counts: the scenarios' own one, nothing while donations rest, else the build's. */
export function donationSetting(seam: string | undefined, built: unknown, paused = DONATIONS_PAUSED): unknown {
  return seam ?? (paused ? '' : built)
}

let route: DonationRoute | undefined

/** Which way to donate exists here: fixed at build time, read on first use. */
export function donationRoute(): DonationRoute {
  // The seam for the browser scenarios: a setting without a build of its own.
  const seam = (globalThis as { __sondraSpendenTest?: string }).__sondraSpendenTest
  if (route === undefined) route = readDonationSetting(donationSetting(seam, import.meta.env.VITE_SPENDEN_URL), CURRENCY)
  return route
}

const never = () => () => {}

/** The way to donate (null where there is none). */
export function useDonationRoute(): DonationRoute {
  return useSyncExternalStore(never, donationRoute, donationRoute)
}

/** An amount as the tiles write it: „CHF 5“, „CHF 7.50“. */
export function money(currency: string, value: number): string {
  return `${currency} ${Number.isInteger(value) ? value : value.toFixed(2)}`
}

/** The amounts a link with `{betrag}` offers before „Eigener Betrag“. */
export const LINK_AMOUNTS = [2, 4, 8, 15, 30]

/** The highest amount typed in by hand. */
export const MAX_OWN_AMOUNT = 1000

/* -- Names ----------------------------------------------------------------------------------------------------------- */

/**
 * Sondra's own names for the amounts, from small to large — the same whatever the donation page calls its products.
 * A name belongs to amounts up to `upTo`; two amounts that would share one, the larger takes the next name up.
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

/** A typed amount: „7“, „7.5“, „7,50“ → 7.5; anything else, or out of range, NaN. */
export function readAmount(text: string): number {
  const clean = text.trim().replace(/[’' ]/g, '').replace(',', '.')
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(clean)) return Number.NaN
  const value = Number(clean)
  return value > 0 && value <= MAX_OWN_AMOUNT ? value : Number.NaN
}
