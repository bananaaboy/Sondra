/**
 * The bytes of Sondra's database, built in a worker (1.3.19): with a long reading list that was most of a second on a
 * phone during which nothing scrolled — after every chapter, every tick, every star. On the page itself only where there
 * is no worker, and when the page is being put away: then nobody waits, and a worker might not finish.
 */
import type { DatabaseAnswer, DatabaseJob } from '../workers/database.worker'
import { sealWith, type Sealer } from './sealing'
import { serializeSondraSqlite, type SqliteMerklisteSnapshot } from './sqlite'

type Snapshot = SqliteMerklisteSnapshot<Record<string, unknown>>
export interface DatabaseBytes {
  bytes: Uint8Array
  /** As it is to lie on this device: sealed, or the bytes themselves without any key. */
  sealed: Uint8Array
}

const onPage = (snapshot: Snapshot, sealer: Sealer | null): DatabaseBytes => {
  const bytes = serializeSondraSqlite(snapshot)
  return { bytes, sealed: sealer ? sealWith(sealer, bytes) : bytes }
}

/** A worker that says nothing for this long has died without a word. */
const PATIENCE = 20_000
/** It goes again once there has been nothing to build for a while. */
const IDLE = 30_000
let worker: Worker | null = null
let idle = 0
let last = 0
const waiting = new Map<number, (answer: DatabaseAnswer | null) => void>()

function stop(): void {
  worker?.terminate()
  worker = null
  for (const answer of waiting.values()) answer(null)
  waiting.clear()
}
function start(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('../workers/database.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data }: MessageEvent<DatabaseAnswer>) => waiting.get(data.id)?.(data)
  worker.onerror = stop
  return worker
}

export async function databaseBytes(snapshot: Snapshot, sealer: Sealer | null = null): Promise<DatabaseBytes> {
  if (typeof Worker === 'undefined' || typeof document === 'undefined' || document.visibilityState === 'hidden') return onPage(snapshot, sealer)
  window.clearTimeout(idle)
  const id = (last += 1)
  const answer = await new Promise<DatabaseAnswer | null>((resolve) => {
    const late = window.setTimeout(stop, PATIENCE)
    // Put away meanwhile: the page does it itself, now.
    const hidden = () => document.visibilityState === 'hidden' && end(null)
    const end = (given: DatabaseAnswer | null) => {
      window.clearTimeout(late)
      document.removeEventListener('visibilitychange', hidden)
      waiting.delete(id)
      resolve(given)
    }
    waiting.set(id, end)
    document.addEventListener('visibilitychange', hidden)
    try {
      start().postMessage({ id, snapshot, sealer } satisfies DatabaseJob)
    } catch {
      end(null)
    }
  })
  if (waiting.size === 0) idle = window.setTimeout(stop, IDLE)
  return answer?.bytes ? { bytes: answer.bytes, sealed: answer.sealed ?? answer.bytes } : onPage(snapshot, sealer)
}
