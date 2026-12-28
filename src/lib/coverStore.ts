/**
 * Covers that come from another address — Comick, AniList, a source, a page — kept in the person's own Drive (1.3.17,
 * Wunsch: „Covers von Comick holen, wo es im Drive speichert und dann nutzt“).
 *
 * The lists keep the address, as before; `Sondra/Cover` keeps the picture, small (at most 600 px high). A device that
 * does not have a picture yet takes it from there and only then asks the host: a cover whose page is gone, or that only
 * the Android app could fetch, shows everywhere, and the host does not learn anew on every device what one follows.
 *
 * - A file's name is the hash of the address, so nothing in the folder says which series are followed. Holds the lock
 *   for the account (`driveSeal.ts`), the picture is sealed, the name is `<key>-<hash>.sondra`, and the hash is made
 *   with the key: nobody can try addresses against it.
 * - One device's round puts in what is missing, one after the other, while Sondra is open. A picture nothing uses any
 *   more goes into Drive's bin after 30 days — another device's list may know more than this one's for a while.
 * - On the device the picture lies sealed (`mangaCache.ts`), as before.
 *
 * Hosts that do not let a page read their pictures are asked through Sondra's own function `api/cover.js` (in the
 * Windows app through its own server), which keeps nothing.
 */

import { create } from 'zustand'

import { ANDROID_BRIDGE } from './android'
import { BOOKS_KEY, COMICK_SOURCE, readBookList } from './bookList'
import { IN_DESKTOP_APP } from './desktop'
import { DriveSealed, fromDrive, toDrive } from './driveSeal'
import { driveLinked, driveProblemText, driveReadable, putIntoSondra, readDriveFile, readDriveTree, trashDriveFiles, useDrive } from './googleDrive'
import { getLesen, onLesenChange } from './lesenStore'
import { cover, smallCover } from './mangaCache'
import { useSeriesPrefs } from './mangaSeries'
import { merkItems, onMerkliste } from './merkliste'
import { pictureUrl } from './quellen'
import { accountKey, accountKeysKnown, onVaultOpen, vaultOpen, vaultSettings, vaultWritable } from './vault'

export const COVERS_IN_DRIVE = ['Cover']
const UNUSED_DAYS = 30

/** Under which a cover's address lies in the device's own store. */
const keyOf = (address: string) => `adresse:${address}`

/* -- From the host ------------------------------------------------------------------------------------------ */

/** What a picture's first bytes say it is; null for anything else (a page saying „nicht gefunden“). */
function pictureType(bytes: Uint8Array): string | null {
  const text = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (text(1, 4) === 'PNG') return 'image/png'
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'image/webp'
  if (text(0, 3) === 'GIF') return 'image/gif'
  if (text(4, 8) === 'ftyp' && /avi[fs]/.test(text(8, 32))) return 'image/avif'
  return null
}

async function pictureOf(answer: Response): Promise<Blob> {
  if (!answer.ok) throw new Error(String(answer.status))
  const bytes = new Uint8Array(await answer.arrayBuffer())
  const stated = answer.headers.get('content-type')?.split(';')[0].trim() ?? ''
  const type = pictureType(bytes) ?? (stated.startsWith('image/') ? stated : null)
  if (!type) throw new Error('no-picture')
  return new Blob([bytes], { type })
}

/** Hosts that do not let a page read their pictures, found out once per visit. */
const closed = new Set<string>()
/** Set where Sondra's functions do not run (a plain file server): then such a picture is shown the ordinary way. */
let noService = false

/** The kept title of a source this address is the picture of: the app fetches it with the headers that source wants. */
const sourceOf = (address: string): string | null =>
  ANDROID_BRIDGE ? (readBookList(getLesen(BOOKS_KEY)).find((book) => book.thumbnail === address && book.source !== COMICK_SOURCE)?.source ?? null) : null

async function fromHost(address: string): Promise<Blob> {
  const keepNot: RequestInit = { cache: 'no-store' }
  if (IN_DESKTOP_APP) return pictureOf(await fetch(`/api/bild?u=${encodeURIComponent(address)}`, keepNot))
  const source = sourceOf(address)
  if (source) {
    const own = await fetch(pictureUrl(source, address)!, keepNot).then(pictureOf, () => null)
    if (own) return own
  }
  const { host } = new URL(address)
  if (!closed.has(host)) {
    try {
      return await pictureOf(await fetch(address, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', ...keepNot }))
    } catch (failure) {
      // Only a refusal to be read says something about the host; a missing picture does not, nor does being offline.
      if (!(failure instanceof TypeError) || navigator.onLine === false) throw failure
      closed.add(host)
    }
  }
  if (noService) throw new Error('closed')
  const answer = await fetch('/api/cover', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ u: address }), ...keepNot })
  if (answer.status === 404 || answer.status === 405) noService = true
  return pictureOf(answer)
}

/* -- From Drive --------------------------------------------------------------------------------------------- */

interface Kept {
  id: string
  name: string
  modified: number
}
/** What lies in `Sondra/Cover`: by name without its ending. */
let listing: Promise<Map<string, Kept>> | null = null

const stem = (name: string) => name.replace(/\.[a-z]+$/, '')
/** The key a sealed cover names (`<key>-<hash>.sondra`); null for a readable one. */
const keyIn = (name: string): string | null => /^([0-9a-f]{16})-[0-9a-f]{40}\.sondra$/.exec(name)?.[1] ?? null

async function listCovers(): Promise<Map<string, Kept>> {
  const { files } = await readDriveTree({ under: COVERS_IN_DRIVE, make: false, limit: 20_000 })
  return new Map(files.map((file) => [stem(file.name), { id: file.id, name: file.name, modified: Date.parse(file.modifiedTime ?? '') || 0 }]))
}
function listed(anew = false): Promise<Map<string, Kept>> {
  if (anew || !listing) {
    const asked = listCovers()
    listing = asked
    asked.catch(() => {
      if (listing === asked) listing = null
    })
  }
  return listing!
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
/** The name a cover has in Drive: readable, or — with the account's key — sealed. */
async function nameFor(address: string, key: { id: string; key: Uint8Array } | null): Promise<string> {
  const text = new TextEncoder().encode(`Sondra Cover ${address}`)
  if (!key) return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', text))).slice(0, 40)
  const signing = await crypto.subtle.importKey('raw', key.key as Uint8Array<ArrayBuffer>, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return `${key.id}-${hex(new Uint8Array(await crypto.subtle.sign('HMAC', signing, text))).slice(0, 40)}`
}

const within = <T>(work: Promise<T>, ms: number): Promise<T> =>
  new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('slow')), ms)
    work.then(resolve, reject).finally(() => window.clearTimeout(timer))
  })

/** Whether Drive can be read without a click — waiting a moment for its sign-in at the start of a visit, once. */
let signIn: Promise<boolean> | null = null
function driveSoon(): Promise<boolean> {
  if (driveReadable()) return Promise.resolve(true)
  if (!driveLinked()) return Promise.resolve(false)
  signIn ??= new Promise((resolve) => {
    const timer = window.setTimeout(() => done(false), 3000)
    const stop = useDrive.subscribe(() => driveReadable() && done(true))
    function done(there: boolean) {
      window.clearTimeout(timer)
      stop()
      resolve(there)
    }
  })
  return signIn.then((there) => there || driveReadable())
}

async function fromStore(address: string): Promise<Blob | null> {
  if (!useDrive.getState().settings.cover || !(await driveSoon())) return null
  const files = await within(listed(), 5000)
  if (files.size === 0) return null
  const key = await accountKey()
  const file = (key && files.get(await nameFor(address, key))) || files.get(await nameFor(address, null))
  if (!file) return null
  const { plain } = await fromDrive(await within(readDriveFile(file.id), 12_000))
  const type = pictureType(plain)
  return type ? new Blob([plain as Uint8Array<ArrayBuffer>], { type }) : null
}

/* -- For the tiles -------------------------------------------------------------------------------------------- */

/**
 * Where a tile finds its cover: the device's own sealed copy, else Drive's, else the host's. An address as it is when
 * none of them gives it to the page — then the browser shows it the ordinary way, if it can.
 */
export function coverAddress(src: string): Promise<string> {
  if (!src.startsWith('https://')) return Promise.resolve(src)
  return cover(keyOf(src), async () => (await fromStore(src).catch(() => null)) ?? (await fromHost(src))).then((kept) => kept ?? src, () => src)
}

/** Fetches a cover just chosen — `load` where the page alone could not (a source's picture, in the app) — and keeps it. */
export async function holdCover(address: string, load?: () => Promise<Blob>): Promise<boolean> {
  try {
    await smallCover(keyOf(address), load ?? (() => fromHost(address)))
    return true
  } catch {
    return false
  }
}

/* -- Into Drive ------------------------------------------------------------------------------------------------ */

export interface CoverStoreState {
  running: boolean
  /** Covers with an address in use, and how many of them lie in Drive. */
  total: number
  kept: number
  /** Pictures that nobody gives any more: neither the host nor this device has them. */
  lost: number
  at: number
  problem: string | null
}
export const useCoverStore = create<CoverStoreState>(() => ({ running: false, total: 0, kept: 0, lost: 0, at: 0, problem: null }))

/** The covers with an address that Serien, „Lesen“ and what is kept in „Quellen“ use. */
export function coversInUse(): string[] {
  const all = new Set<string>()
  const add = (address: string | null | undefined) => {
    if (address?.startsWith('https://')) all.add(address)
  }
  for (const item of merkItems()) {
    add(item.cover)
    for (const season of item.seasons ?? []) {
      add(season.cover)
      for (const part of season.parts ?? []) add(part.cover)
    }
  }
  for (const prefs of Object.values(useSeriesPrefs.getState().map)) add(prefs.cover)
  for (const book of readBookList(getLesen(BOOKS_KEY))) add(book.thumbnail)
  return [...all]
}

function allowed(): boolean {
  if (!useDrive.getState().settings.cover || !driveReadable()) return false
  // Locked: the lists were not read, and nothing readable goes to an account whose lists are sealed.
  if (!vaultWritable() || (vaultSettings()?.shared && !vaultOpen())) return false
  return !(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
}

/** Addresses that gave nothing on this visit; asked again on the next one. */
const failed = new Set<string>()
const ENDINGS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' }

async function round(): Promise<void> {
  const used = coversInUse()
  const files = await listed(true)
  let key = await accountKey()
  const known = () => new Set([...(key ? [key.id] : []), ...accountKeysKnown().map((entry) => entry.id)])
  const names = async () => new Map(await Promise.all(used.map(async (address) => [address, await nameFor(address, key)] as const)))
  let wanted = await names()
  const wrong = () => [...files.values()].filter((file) => (keyIn(file.name) ?? null) !== (key?.id ?? null))
  if (wrong().length > 0 || used.some((address) => !files.has(wanted.get(address)!))) {
    // Before anything is laid down: is the lock still the one the account has?
    const { checkAccountPin } = await import('./vaultShare')
    await checkAccountPin()
    key = await accountKey()
    wanted = await names()
  }
  // Sealed by a lock this device does not know: then nothing readable is laid down beside it.
  const strange = wrong().filter((file) => keyIn(file.name) && !known().has(keyIn(file.name)!))
  if (!key && strange.length > 0) throw new DriveSealed()

  const lies = () => used.filter((address) => files.has(wanted.get(address)!)).length
  const tell = () => useCoverStore.setState({ total: used.length, kept: lies(), lost: used.filter((address) => failed.has(address) && !files.has(wanted.get(address)!)).length })
  tell()
  for (const address of used) {
    const name = wanted.get(address)!
    if (files.has(name) || failed.has(address)) continue
    if (!allowed()) return
    let small: Blob
    try {
      small = await smallCover(keyOf(address), async () => (await fromStore(address).catch(() => null)) ?? (await fromHost(address)))
    } catch {
      if (navigator.onLine === false) return
      failed.add(address)
      tell()
      continue
    }
    const bytes = await toDrive(new Uint8Array(await small.arrayBuffer()))
    const file = key ? `${name}.sondra` : `${name}.${ENDINGS[small.type] ?? 'jpg'}`
    const { id } = await putIntoSondra(COVERS_IN_DRIVE, file, new Blob([bytes]), key ? 'application/octet-stream' : small.type || 'image/jpeg', 'replace')
    files.set(name, { id, name: file, modified: Date.now() })
    tell()
    await new Promise((resolve) => window.setTimeout(resolve, 150))
  }

  // What lies there the wrong way (the lock came, went or changed) and has its right copy by now, or that nothing uses.
  const right = new Set(wanted.values())
  const { settings, merkSync } = useDrive.getState()
  const listsFresh = settings.merkliste && settings.lesen && Date.now() - (merkSync.at || 0) < 60 * 60_000
  const old = Date.now() - UNUSED_DAYS * 24 * 60 * 60_000
  const gone = [...files.values()].filter((file) => {
    const by = keyIn(file.name)
    if (by && !known().has(by)) return false
    if ((by ?? null) !== (key?.id ?? null)) return true
    return listsFresh && !right.has(stem(file.name)) && file.modified > 0 && file.modified < old
  })
  if (gone.length > 0 && allowed()) {
    const { trashed } = await trashDriveFiles(gone.slice(0, 200).map((file) => file.id))
    for (const file of gone) if (trashed.includes(file.id)) files.delete(stem(file.name))
  }
}

let running: Promise<void> | null = null
/** A round now; one at a time. */
export function syncCovers(): Promise<void> {
  if (!allowed()) return Promise.resolve()
  running ??= (async () => {
    useCoverStore.setState({ running: true })
    try {
      await round()
      useCoverStore.setState({ at: Date.now(), problem: null })
    } catch (error) {
      useCoverStore.setState({ problem: driveProblemText(error) })
    } finally {
      useCoverStore.setState({ running: false })
      running = null
    }
  })()
  return running
}

/** Sealed covers whose key nobody here has: noise once the account's lock is given up (`startAnewInDrive`). */
export async function coversNobodyOpens(): Promise<string[]> {
  await accountKey()
  const known = new Set(accountKeysKnown().map((entry) => entry.id))
  return [...(await listed(true)).values()].filter((file) => keyIn(file.name) && !known.has(keyIn(file.name)!)).map((file) => file.id)
}

let watching = false
/** Rounds while Sondra is open: a moment after the start and after a list changed, and every half hour. */
export function watchCovers(): void {
  if (watching || typeof window === 'undefined') return
  watching = true
  let timer = 0
  let last = ''
  const soon = (ms = 8000) => {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => void syncCovers(), ms)
  }
  // The lists change with every episode; only another set of covers is worth a round.
  const changed = () => {
    if (!allowed()) return
    const now = coversInUse().join('\n')
    if (now === last) return
    last = now
    soon()
  }
  let waiting = 0
  const look = () => {
    window.clearTimeout(waiting)
    waiting = window.setTimeout(changed, 1500)
  }
  onMerkliste(look)
  useSeriesPrefs.subscribe(look)
  onLesenChange((key) => {
    if (key === BOOKS_KEY) look()
  })
  useDrive.subscribe((state, before) => {
    if (state.connected !== before.connected || state.settings.email !== before.settings.email) {
      listing = null
      signIn = null
    }
    if (state.connected && !before.connected) soon(12_000)
    if (state.settings.cover && !before.settings.cover) soon(500)
  })
  onVaultOpen(() => soon())
  soon(20_000)
  window.setInterval(() => void syncCovers(), 30 * 60_000)
}
