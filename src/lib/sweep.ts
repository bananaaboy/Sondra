/**
 * What was written over goes from the disk too (1.3.13).
 *
 * Chromium — Chrome, Edge, both apps — keeps IndexedDB in files it only ever adds to: a record written anew leaves the
 * old one lying there until the browser gets round to putting its files together, days or weeks later, and deleting a
 * database changes nothing about that. So after an update everything read as sealed, and the readable Merkliste of the
 * version before still stood in the profile's files. Filling a database that is thrown away again makes the browser put
 * them together now. It takes thirty megabytes in one go, not a little many times: the old file
 * soon lies two levels down, and the browser only works its way there once the level above holds more than ten (seen in
 * the directory of the database itself: six small rounds left it alone in three cases out of four). And it needs a
 * moment for that before the noise is deleted, or the deleting empties the level above first.
 *
 * `localStorage` lies in files of the same kind, but there the browser writes at its own pace: about once a minute. So
 * 64 KB of noise go down at once and then once a minute, seven times over (`sweepValues`) — after the fourth the old
 * values are gone. Closed before, it begins again at the next start, and what the starts before wrote counts as well.
 *
 * One thing the noise cannot reach: what was written there in one go of more than 64 KB while that part was still empty
 * lies two levels down for good — the browser comes back to it only with ten megabytes on the level above. The Windows
 * app has the storage written anew instead (`storageRewrite.ts`); a page in a browser has no way to ask for that.
 *
 * Firefox and Safari keep theirs in SQLite, which uses the room of old records again.
 */
import { rewriteAtNextStart } from './storageRewrite'

const DB = 'sondra-fegen'
const TIMES = 2
/** Transactions of five megabytes each. */
const FILLS = 6
/** Under 64 KB each, or the browser lays them down as files of their own. */
const PIECE = 58_000
const PIECES = 90
/** What the browser gets for its own part, which it does after it has answered. */
const PAUSE = 2500

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const done = (request: IDBOpenDBRequest): Promise<IDBDatabase | undefined> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('blocked'))
  })

async function round(): Promise<void> {
  const opening = indexedDB.open(DB, 1)
  opening.onupgradeneeded = () => opening.result.createObjectStore('s')
  const db = (await done(opening))!
  try {
    for (let fill = 0; fill < FILLS; fill += 1)
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('s', 'readwrite')
        for (let i = 0; i < PIECES; i += 1) tx.objectStore('s').put(crypto.getRandomValues(new Uint8Array(PIECE)), fill * PIECES + i)
        tx.oncomplete = () => resolve()
        tx.onerror = tx.onabort = () => reject(tx.error)
      })
    await wait(PAUSE)
  } finally {
    db.close()
    await done(indexedDB.deleteDatabase(DB))
  }
}

const isChromium = () => typeof navigator !== 'undefined' && /Chrom(e|ium)\//.test(navigator.userAgent)

let running: Promise<boolean> | null = null
/** True once it is done (or not needed in this browser); false when there was no room for it. One at a time. */
export function sweepOldBytes(): Promise<boolean> {
  if (typeof indexedDB === 'undefined' || !isChromium()) return Promise.resolve(true)
  running ??= (async () => {
    try {
      for (let i = 0; i < TIMES; i += 1) {
        await round()
        await wait(PAUSE)
      }
      return true
    } catch {
      return false
    } finally {
      running = null
    }
  })()
  return running
}

/** Sorts after every other name of Sondra's: what is written with it spans them all. */
export const FILL = 'sondra:~fegen'
/** Two bytes each: as much as the browser gathers before it begins a new file. */
const CHARS = 32_768
let filling: Promise<boolean> | null = null
/** The same for `localStorage`, past the shim: noise written over noise, no faster than the browser takes it. */
export function sweepValues(store: { set(key: string, value: string): void; remove(key: string): void }, gap = 65_000): Promise<boolean> {
  if (!isChromium()) return Promise.resolve(true)
  filling ??= (async () => {
    try {
      if (await rewriteAtNextStart()) return true
      for (let i = 0; i < 7; i += 1) {
        let text = ''
        for (const one of crypto.getRandomValues(new Uint16Array(CHARS))) text += String.fromCharCode(0x3400 + (one & 0x7fff))
        store.set(FILL, text)
        await wait(gap)
      }
      return true
    } catch {
      return false
    } finally {
      store.remove(FILL)
      filling = null
    }
  })()
  return filling
}
