/** Builds and seals Sondra's database beside the page's thread (`lib/databaseBytes.ts`, 1.3.19). */
import { sealWith, type Sealer } from '../lib/sealing'
import { serializeSondraSqlite, type SqliteMerklisteSnapshot } from '../lib/sqlite'

export interface DatabaseJob {
  id: number
  snapshot: SqliteMerklisteSnapshot<Record<string, unknown>>
  /** Whose key seals the copy for this device; absent where none is asked for. */
  sealer: Sealer | null
}
export interface DatabaseAnswer {
  id: number
  bytes?: Uint8Array<ArrayBuffer>
  sealed?: Uint8Array<ArrayBuffer>
}

const scope = self as unknown as DedicatedWorkerGlobalScope
scope.onmessage = ({ data }: MessageEvent<DatabaseJob>) => {
  const { id, snapshot, sealer } = data
  try {
    const bytes = serializeSondraSqlite(snapshot) as Uint8Array<ArrayBuffer>
    const sealed = sealer ? (sealWith(sealer, bytes) as Uint8Array<ArrayBuffer>) : undefined
    scope.postMessage({ id, bytes, sealed } satisfies DatabaseAnswer, [...new Set([bytes.buffer, ...(sealed ? [sealed.buffer] : [])])])
  } catch {
    scope.postMessage({ id } satisfies DatabaseAnswer)
  }
}
