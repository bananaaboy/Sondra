/**
 * Parallel HTTP Range downloader (`downloadMultipartRange`) shared by Sondra's
 * browser/web downloader. Kept dependency-free (no FFmpeg or DOM imports) so
 * it can be verified directly in Node as well as bundled in the web app.
 */

export interface StreamProgress {
  loaded: number
  total: number | null
  /** Moving throughput in bytes per second when available. */
  bytesPerSecond?: number
  /** Active parallel HTTP Range connections (> 1 when multipart is active). */
  connections?: number
  /** How far, 0–1, where only that is known: a download in the Android app counts no bytes to the page. */
  fraction?: number
}

/** How far a download is, 0–1; null while that cannot be said. */
export function progressShare(progress: StreamProgress | null | undefined): number | null {
  if (!progress) return null
  if (progress.fraction !== undefined) return Math.max(0, Math.min(1, progress.fraction))
  return progress.total && progress.total > 0 ? Math.min(1, progress.loaded / progress.total) : null
}

export class StudioError extends Error {
  code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'StudioError'
    this.code = code
  }
}

/** Four megabytes: big enough that the per-request overhead disappears, small
 *  enough that a chunk always finishes well inside the function's time limit. */
export const MULTIPART_CHUNK_BYTES = 4 * 1024 * 1024

/** Parallel HTTP Range connections used when a host serves 206 Partial Content. */
export const MULTIPART_CONCURRENCY = 4

/** Largest declared length preallocated in browser memory (1.5 GB). */
const MAX_PREALLOCATE = 1_500_000_000

export interface ByteRange {
  start: number
  end: number
}

/**
 * Splits the remaining byte range `[startOffset, totalBytes - 1]` into
 * fixed-size inclusive HTTP Range slices for parallel workers.
 */
export function planMultipartChunks(
  totalBytes: number,
  chunkSize = MULTIPART_CHUNK_BYTES,
  startOffset = 0,
): ByteRange[] {
  if (!Number.isFinite(totalBytes) || totalBytes <= startOffset || chunkSize <= 0) return []
  const slices: ByteRange[] = []
  for (let start = startOffset; start < totalBytes; start += chunkSize) {
    slices.push({ start, end: Math.min(totalBytes - 1, start + chunkSize - 1) })
  }
  return slices
}

async function readResponseBytes(
  response: Response,
  onChunk?: (bytesSoFar: number) => void,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const reader = response.body?.getReader()
  if (!reader) {
    const buf = new Uint8Array(await response.arrayBuffer())
    onChunk?.(buf.byteLength)
    return buf
  }
  const chunks: Uint8Array[] = []
  let received = 0
  for (;;) {
    if (signal?.aborted) {
      await reader.cancel().catch(() => {})
      throw new DOMException('Aborted', 'AbortError')
    }
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    received += value.byteLength
    onChunk?.(received)
  }
  if (chunks.length === 1) return chunks[0]
  const out = new Uint8Array(received)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.byteLength
  }
  return out
}

async function fetchRangeChunk(
  url: string,
  start: number,
  end: number,
  options: {
    signal?: AbortSignal
    isProxy: boolean
    onChunk?: (received: number) => void
  },
): Promise<{ response: Response; buffer: Uint8Array; rangeEnd: number | null; declaredTotal: number | null }> {
  const { signal, isProxy, onChunk } = options
  let lastError: unknown = null
  for (let attempt = 0; attempt < 3; attempt++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    try {
      const response = await fetch(url, {
        headers: { range: `bytes=${start}-${end}` },
        cache: 'no-store',
        signal,
        ...(isProxy ? {} : { credentials: 'omit' as RequestCredentials }),
      })
      if (isProxy && response.status === 403) {
        throw new StudioError('expired', 'Der Link ist abgelaufen. Bitte die Adresse noch einmal suchen.')
      }
      if (response.status === 416) {
        return { response, buffer: new Uint8Array(0), rangeEnd: null, declaredTotal: null }
      }
      if (!response.ok) {
        if (response.status >= 500 && attempt < 2) {
          await new Promise((r) => setTimeout(r, 700 * (attempt + 1)))
          continue
        }
        const detail = isProxy ? ((await response.json().catch(() => null)) as { message?: string } | null) : null
        throw new StudioError('upstream', detail?.message ?? `Der Dienst antwortete mit ${response.status}.`)
      }
      const range = response.headers.get('content-range')?.match(/bytes\s+(\d+)-(\d+)\/(\d+|\*)/i)
      const rangeEnd = range ? Number(range[2]) : null
      const declaredTotal = range && range[3] !== '*' && Number.isFinite(Number(range[3])) ? Number(range[3]) : null
      const buffer = await readResponseBytes(response, onChunk, signal)
      return { response, buffer, rangeEnd, declaredTotal }
    } catch (err) {
      if (err instanceof StudioError) throw err
      if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) throw err
      lastError = err
      if (attempt < 2) await new Promise((r) => setTimeout(r, 700 * (attempt + 1)))
    }
  }
  throw lastError instanceof Error ? lastError : new StudioError('network', 'Verbindung fehlgeschlagen.')
}

/**
 * Parallel HTTP Range downloader.
 *
 * Fetches the first 4 MB chunk to confirm `206 Partial Content` and learn the
 * total byte size, then runs up to `concurrency` (4) parallel Range workers
 * writing straight into a single preallocated buffer. Automatically falls back
 * to single-response or sequential Range mode whenever a host does not support
 * `206` or leaves total length unknown.
 */
export async function downloadMultipartRange(
  url: string,
  options: {
    knownTotal?: number | null
    chunkSize?: number
    concurrency?: number
    isProxy?: boolean
    onProgress?: (progress: StreamProgress) => void
    signal?: AbortSignal
  } = {},
): Promise<Uint8Array> {
  const {
    knownTotal = null,
    chunkSize = MULTIPART_CHUNK_BYTES,
    concurrency = MULTIPART_CONCURRENCY,
    isProxy = true,
    onProgress,
    signal,
  } = options

  let total = knownTotal
  let completedBytes = 0
  const startedAt = performance.now()
  let lastReportedAt = 0

  const emitProgress = (inFlightBytes: number, connections: number, force = false) => {
    if (!onProgress) return
    const now = performance.now()
    if (!force && now - lastReportedAt < 100) return
    lastReportedAt = now
    const loaded = completedBytes + inFlightBytes
    const elapsedSec = Math.max(0.15, (now - startedAt) / 1000)
    onProgress({
      loaded,
      total,
      bytesPerSecond: loaded / elapsedSec,
      connections,
    })
  }

  // Chunk 0: doubles as a Range capability & size probe.
  const first = await fetchRangeChunk(url, 0, chunkSize - 1, {
    signal,
    isProxy,
    onChunk: (n) => emitProgress(n, 1),
  })
  if (first.declaredTotal !== null && first.declaredTotal > 0) {
    total = first.declaredTotal
  }

  // Host ignored Range and sent the full payload in one 200 OK response.
  if (first.response.status !== 206) {
    completedBytes = first.buffer.byteLength
    emitProgress(0, 1, true)
    if (completedBytes < 1024) {
      throw new StudioError(
        'empty',
        completedBytes === 0
          ? 'Die Quelle hat mit „in Ordnung“ geantwortet und dann nichts geschickt. Meist hilft ein zweiter Versuch oder eine andere Qualität.'
          : `Von der Quelle kamen nur ${completedBytes} Bytes — das ist keine abspielbare Datei.`,
      )
    }
    return first.buffer
  }

  completedBytes = first.buffer.byteLength
  const firstNextOffset = first.rangeEnd !== null ? first.rangeEnd + 1 : first.buffer.byteLength
  emitProgress(0, 1, true)

  // Already complete after the first chunk.
  if (
    first.buffer.byteLength === 0 ||
    (total !== null && firstNextOffset >= total) ||
    (total === null && first.buffer.byteLength < chunkSize)
  ) {
    if (completedBytes < 1024) {
      throw new StudioError(
        'empty',
        completedBytes === 0
          ? 'Die Quelle hat mit „in Ordnung“ geantwortet und dann nichts geschickt. Meist hilft ein zweiter Versuch oder eine andere Qualität.'
          : `Von der Quelle kamen nur ${completedBytes} Bytes — das ist keine abspielbare Datei.`,
      )
    }
    return first.buffer
  }

  // Fast parallel multipart path when total size is known and fits in memory.
  if (total !== null && Number.isSafeInteger(total) && total > firstNextOffset && total <= MAX_PREALLOCATE) {
    const whole = new Uint8Array(total)
    whole.set(first.buffer, 0)
    const queue = planMultipartChunks(total, chunkSize, firstNextOffset)
    const workerCount = Math.min(Math.max(1, concurrency), queue.length)
    const inFlight = new Array<number>(workerCount).fill(0)
    const sumInFlight = () => {
      let s = 0
      for (let i = 0; i < workerCount; i++) s += inFlight[i]
      return s
    }

    const worker = async (workerId: number) => {
      for (;;) {
        const job = queue.shift()
        if (!job) return
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
        inFlight[workerId] = 0
        const res = await fetchRangeChunk(url, job.start, job.end, {
          signal,
          isProxy,
          onChunk: (n) => {
            inFlight[workerId] = n
            emitProgress(sumInFlight(), workerCount)
          },
        })
        inFlight[workerId] = 0
        if (res.response.status !== 206) {
          const slice = res.buffer.subarray(job.start, job.end + 1)
          whole.set(slice, job.start)
          completedBytes += slice.byteLength
        } else {
          const expectedLen = job.end - job.start + 1
          const usable = res.buffer.byteLength > expectedLen ? res.buffer.subarray(0, expectedLen) : res.buffer
          whole.set(usable, job.start)
          completedBytes += usable.byteLength
          const nextStart = job.start + usable.byteLength
          if (usable.byteLength > 0 && nextStart <= job.end) {
            queue.unshift({ start: nextStart, end: job.end })
          }
        }
        emitProgress(sumInFlight(), workerCount)
      }
    }

    await Promise.all(Array.from({ length: workerCount }, (_, idx) => worker(idx)))
    emitProgress(0, workerCount, true)
    return whole
  }

  // Sequential Range fallback when total length is unknown (`Content-Range: bytes a-b/*`) or > MAX_PREALLOCATE.
  const parts: Uint8Array[] = [first.buffer]
  let offset = firstNextOffset
  for (; total === null || offset < total; ) {
    const end = offset + chunkSize - 1
    const res = await fetchRangeChunk(url, offset, end, {
      signal,
      isProxy,
      onChunk: (n) => emitProgress(n, 1),
    })
    if (res.response.status === 416 && total === null && offset > 0) break
    if (res.declaredTotal !== null && total === null) total = res.declaredTotal
    if (res.response.status !== 206) {
      parts.length = 0
      parts.push(res.buffer)
      completedBytes = res.buffer.byteLength
      emitProgress(0, 1, true)
      break
    }
    if (res.buffer.byteLength === 0) break
    parts.push(res.buffer)
    completedBytes += res.buffer.byteLength
    emitProgress(0, 1)
    offset = res.rangeEnd !== null ? res.rangeEnd + 1 : offset + res.buffer.byteLength
    if (total === null && res.buffer.byteLength < chunkSize) break
  }

  if (completedBytes < 1024) {
    throw new StudioError(
      'empty',
      completedBytes === 0
        ? 'Die Quelle hat mit „in Ordnung“ geantwortet und dann nichts geschickt. Meist hilft ein zweiter Versuch oder eine andere Qualität.'
        : `Von der Quelle kamen nur ${completedBytes} Bytes — das ist keine abspielbare Datei.`,
    )
  }

  const whole = new Uint8Array(completedBytes)
  let at = 0
  for (const part of parts) {
    whole.set(part, at)
    at += part.byteLength
  }
  emitProgress(0, 1, true)
  return whole
}
