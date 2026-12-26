/**
 * What was written over goes from the disk too (1.3.13).
 *
 * Chromium — Chrome, Edge, both apps — keeps IndexedDB in files it only ever adds to: a record written anew leaves the
 * old one lying there until the browser gets round to putting its files together, days or weeks later, and deleting a
 * database changes nothing about that. So after an update everything read as sealed, and the readable Merkliste of the
 * version before still stood in the profile's files. Filling a database that is thrown away again makes the browser put
 * them together now: six rounds of five megabytes, a fifth of a second (measured on the files themselves, with little
 * and with much in them).
 *
 * `localStorage` lies in files of the same kind, but there the browser writes at its own pace, so many bytes an hour.
 * That part waits until the page has been open a while and then writes 64 KB six times over (`sweepValues`). Closed
 * before, it begins again at the next start — and each start adds a file of its own, so after about four of them the
 * browser has put them together anyway.
 *
 * Firefox and Safari keep theirs in SQLite, which uses the room of old records again.
 */
const DB = 'sondra-fegen'
const ROUNDS = 6
/** Under 64 KB each, or the browser lays them down as files of their own. */
const PIECE = 58_000
const PIECES = 90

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
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('s', 'readwrite')
      for (let i = 0; i < PIECES; i += 1) tx.objectStore('s').put(crypto.getRandomValues(new Uint8Array(PIECE)), i)
      tx.oncomplete = () => resolve()
      tx.onerror = tx.onabort = () => reject(tx.error)
    })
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
      for (let i = 0; i < ROUNDS; i += 1) await round()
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
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

let filling: Promise<boolean> | null = null
/** The same for `localStorage`, past the shim: noise written over noise. `after` and `gap` keep to the browser's pace. */
export function sweepValues(store: { set(key: string, value: string): void; remove(key: string): void }, after = 8 * 60_000, gap = 8_000): Promise<boolean> {
  if (!isChromium()) return Promise.resolve(true)
  filling ??= (async () => {
    try {
      await wait(after)
      for (let i = 0; i < ROUNDS; i += 1) {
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
