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

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const isChromium = () => typeof navigator !== 'undefined' && /Chrom(e|ium)\//.test(navigator.userAgent)

let running: Promise<boolean> | null = null
/** True once it is done (or not needed in this browser); false when there was no room for it. One at a time. */
export function sweepOldBytes(): Promise<boolean> {
  if (typeof indexedDB === 'undefined' || typeof Worker === 'undefined' || !isChromium()) return Promise.resolve(true)
  running ??= new Promise<boolean>((resolve) => {
    // In a worker (`workers/sweep.worker.ts`): on the page itself it held up every scroll meanwhile.
    const worker = new Worker(new URL('../workers/sweep.worker.ts', import.meta.url), { type: 'module' })
    const end = (swept: boolean) => {
      worker.terminate()
      running = null
      resolve(swept)
    }
    worker.onmessage = ({ data }: MessageEvent<boolean>) => end(data)
    worker.onerror = () => end(false)
  }).catch(() => {
    // No worker may begin here: the next start tries again.
    running = null
    return false
  })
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
