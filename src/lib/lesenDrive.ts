/**
 * „Lesen“ in step with Google Drive, as the Merkliste is — and in the same
 * file: `Sondra/Merkliste/Sondra-Merkliste.sqlite` holds the Merkliste and
 * „Lesen“ side by side (`lesen_*` tables, `lib/sqlite.ts`). Every device of
 * the account reads it, merges (`lesenMerge.ts`: per thing the later change
 * wins, nothing is asked) and writes back unless it holds exactly that already.
 *
 * One round does both halves (`sharedRound` in `googleDrive.ts`), so two
 * rounds never write the file over each other; `lesenStep` is the „Lesen“
 * half of it. What goes: the places in the chapters, the stars, notes, tags,
 * covers and the way each series is read, the general settings, the links to
 * Comick titles, and the titles kept in „Quellen“ (1.3.17). Rounds run when Sondra starts and when Lesen opens, 2.5 s after any change, at once when the
 * page is left or put away, each minute while it is open, and whenever Sondra comes back to the front.
 * A device signed in to Comick sends on what a round brought (`reportFromDatabase` in `comick.ts`).
 *
 * The talk to Drive is `LesenIo`, so the rounds can be tested without Drive
 * (`npm run verify:lesen-drive`); `lesenDriveIo.ts` is the real one.
 */

import { getLesen, lesenTime, onLesenChange, setLesen } from './lesenStore'
import { emptyLesen, lesenKey, mergeLesen, type LesenFile } from './lesenMerge'
import { useLesenSync } from './lesenSyncState'
import { foldPlaces } from './manga'
import { readingNow, whenNotReading } from './readingNow'
import { patience, removedText, standsText } from './placesText'
import { vaultWritable } from './vault'
import { BOOKS_GONE_KEY, BOOKS_KEY, readBookList, readGone, travellingBooks, withTravelled } from './bookList'

export interface LesenIo {
  /** Signed in, switched on, and a token to use right now. */
  ready(): boolean
  /** Signs in (a click); answers whether it is possible now. */
  connect(): Promise<boolean>
  /** The real one runs the shared round of the file with Drive (Merkliste and „Lesen“ together) instead of `read`/`write`. */
  round?(quiet: boolean): Promise<void>
  /** What the file holds of „Lesen“; null when nothing yet. Throws `unreadable` for a file that is not Sondra's. */
  read(): Promise<LesenFile | null>
  write(file: LesenFile): Promise<void>
  /** A refusal or failure, in words; `expired` is not worth a message. */
  problem(error: unknown): { code: string; text: string }
}

const KEYS = { stands: 'sondra:lesen:stand', removed: 'sondra:lesen:entfernt', series: 'sondra:lesen:serien', settings: 'sondra:lesen:einstellungen', links: 'sondra:comick:links' } as const
const DELAY = 2500

function parse<T>(key: string, fallback: T): T {
  try {
    const value = JSON.parse(getLesen(key) ?? 'null') as T | null
    return value ?? fallback
  } catch {
    return fallback
  }
}

/** This device's copy, as the file would hold it. */
export function localLesen(): LesenFile {
  const file = emptyLesen()
  file.stands = standsText.read(getLesen(KEYS.stands))
  file.removed = removedText.read(getLesen(KEYS.removed))
  file.series = parse(KEYS.series, {})
  const settings = getLesen(KEYS.settings)
  file.settings = settings === null ? null : { value: settings, at: lesenTime(KEYS.settings) }
  file.comickLinks = parse(KEYS.links, {})
  file.books = travellingBooks(readBookList(getLesen(BOOKS_KEY)))
  file.booksGone = readGone(parse(BOOKS_GONE_KEY, {}))
  return file
}

/** Set while a round puts the merged copy in place, so that is not taken for a change of the person's. */
let applying = false
const appliedHooks = new Set<() => void>()
/** Told when a round brought something in, so what shows can be read again. */
export function onLesenApplied(hook: () => void): () => void {
  appliedHooks.add(hook)
  return () => appliedHooks.delete(hook)
}

const sorted = <T>(map: Record<string, T>) => Object.entries(map).sort(([a], [b]) => (a < b ? -1 : 1))

/** Puts the merged copy in place; answers whether anything changed. */
function apply(file: LesenFile): boolean {
  let changed = false
  const put = (key: string, value: string | null) => {
    if (value === null || getLesen(key) === value) return
    setLesen(key, value)
    changed = true
  }
  applying = true
  try {
    put(KEYS.stands, standsText.write(file.stands))
    put(KEYS.removed, removedText.write(file.removed))
    put(KEYS.series, JSON.stringify(file.series))
    put(KEYS.settings, file.settings ? file.settings.value : null)
    put(KEYS.links, JSON.stringify(file.comickLinks))
    // Only when a title came, went or changed: what this device alone knows of each stays as it is.
    const books = readBookList(getLesen(BOOKS_KEY))
    const kept = withTravelled(books, file.books)
    if (JSON.stringify(sorted(travellingBooks(books))) !== JSON.stringify(sorted(travellingBooks(kept)))) put(BOOKS_KEY, JSON.stringify(kept))
    if (Object.keys(file.booksGone).length > 0 || getLesen(BOOKS_GONE_KEY) !== null) put(BOOKS_GONE_KEY, JSON.stringify(file.booksGone))
  } finally {
    applying = false
  }
  return changed
}

let round: Promise<void> | null = null
let again = false

/**
 * The „Lesen“ half of a round: merges what the file holds (`remote`, null when
 * it holds nothing of „Lesen“) into this device's copy, puts the result in
 * place here, and answers what the file should hold now and whether it has to
 * be written.
 */
export function lesenStep(remote: LesenFile | null): { file: LesenFile; write: boolean; received: number; changed: boolean } {
  const local = localLesen()
  const merged = remote ? mergeLesen(local, remote) : { file: local, received: { stands: 0, series: 0 } }
  const changed = remote ? apply(merged.file) : false
  const write = !remote || lesenKey(merged.file) !== lesenKey(remote)
  if (write) merged.file.savedAt = Date.now()
  if (changed) for (const hook of appliedHooks) hook()
  return { file: merged.file, write, received: merged.received.stands + merged.received.series, changed }
}

async function once(io: LesenIo, quiet: boolean): Promise<void> {
  if (!vaultWritable()) return
  if (!io.ready()) {
    if (!quiet) useLesenSync.setState({ running: false, problem: 'Bei Google Drive ist die Anmeldung abgelaufen. Melden Sie sich neu an.' })
    return
  }
  if (io.round) return io.round(quiet)
  useLesenSync.setState({ running: true })
  try {
    const remote = await io.read()
    foldPlaces()
    const step = lesenStep(remote)
    if (step.write) await io.write(step.file)
    useLesenSync.setState({ running: false, at: Date.now(), received: step.received, problem: null })
  } catch (error) {
    const { code, text } = io.problem(error)
    useLesenSync.setState({ running: false, problem: code === 'expired' && quiet ? null : text })
  }
}

/** One round; rounds never overlap — a call during one asks for another right after it. */
export function syncLesen(io: LesenIo, { quiet = true }: { quiet?: boolean } = {}): Promise<void> {
  if (round) {
    again = true
    return round
  }
  round = (async () => {
    do {
      again = false
      await once(io, quiet)
    } while (again)
  })().finally(() => {
    round = null
  })
  return round
}

/** A round from a click: signing in first where the hour of the website's sign-in is up. */
export async function syncLesenNow(io: LesenIo): Promise<void> {
  if (!io.ready() && !(await io.connect())) return
  return syncLesen(io, { quiet: false })
}

/** Rounds after changes: watches what is kept, and syncs once things have been quiet for a moment. */
export function watchLesen(io: LesenIo): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null
  // What waits goes now: the page is left or put away, and the next device may be picked up in a moment (1.3.10).
  const flush = () => {
    if (!timer) return
    clearTimeout(timer)
    timer = null
    if (io.ready()) void syncLesen(io, { quiet: true })
  }
  const away = () => document.visibilityState === 'hidden' && flush()
  const page = typeof document === 'undefined' ? null : document
  page?.addEventListener('visibilitychange', away)
  const stop = onLesenChange(() => {
    if (applying || !io.ready()) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      whenNotReading('drive', () => void syncLesen(io, { quiet: true }))
    }, DELAY * patience(getLesen(KEYS.stands)))
  })
  return () => {
    stop()
    page?.removeEventListener('visibilitychange', away)
    flush()
  }
}

/**
 * While „Lesen“ stands open another device may be reading too: a look now and each minute. It costs one small question
 * while the file is the same (`sharedRound`).
 */
export function lookForLesen(io: LesenIo): () => void {
  void syncLesen(io)
  const timer = setInterval(() => {
    if (document.visibilityState === 'visible' && !readingNow() && io.ready()) void syncLesen(io, { quiet: true })
  }, 60_000)
  return () => clearInterval(timer)
}
