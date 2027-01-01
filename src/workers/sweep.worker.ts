/**
 * The noise of `lib/sweep.ts` for IndexedDB, written beside the page's thread (1.3.19): thirty megabytes of it on the page
 * held every scroll and every tap up for a quarter of a second at a time, in the first minute after an update.
 */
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


const scope = self as unknown as DedicatedWorkerGlobalScope
void (async () => {
  try {
    for (let i = 0; i < TIMES; i += 1) {
      await round()
      await wait(PAUSE)
    }
    scope.postMessage(true)
  } catch {
    scope.postMessage(false)
  }
})()
