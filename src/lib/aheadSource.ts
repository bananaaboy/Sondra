/**
 * A file read over the network in pieces, faster (1.3.9). A chapter lies in Drive as one archive, and a page of it cost
 * two questions, each waiting its 100–300 ms. Here:
 *
 * - pieces come in blocks and stay for a while, so what lies side by side is asked for once;
 * - blocks missing next to each other are one question, and the same block is never asked for twice at a time;
 * - the end of the file (an archive's list of pages) is fetched along with its beginning;
 * - once someone reads on (a few pages, not just a cover), the following megabytes come ahead of them.
 */
import type { ByteSource } from './zipRead'

export interface AheadOptions {
  block?: number
  /** How far ahead of the reading. */
  ahead?: number
  /** Bytes kept in memory. */
  keep?: number
  /** The most one question fetches. */
  most?: number
  /** Pieces read before anything is fetched ahead. */
  after?: number
}

const MB = 1024 * 1024
/** A piece of this size is a whole file (RAR, PDF): it goes straight through and is not kept a second time. */
const WHOLE = 8 * MB

export function aheadSource(raw: ByteSource, { block = 128 * 1024, ahead = 6 * MB, keep = 40 * MB, most = 2 * MB, after = 3 }: AheadOptions = {}): ByteSource {
  const { size } = raw
  const last = Math.max(0, Math.ceil(size / block) - 1)
  /** Block → its bytes, the longest unused first. */
  const blocks = new Map<number, Promise<Uint8Array>>()
  const limit = Math.max(8, Math.floor(keep / block))
  let reads = 0
  let first = true
  let fetchingAhead = false
  /** Where the reading is: the end of the furthest piece asked for lately. */
  let mark = 0

  /** One question for the blocks `from`–`to`. */
  const fetchRun = (from: number, to: number): Promise<unknown> => {
    const start = from * block
    const run = raw.read(start, Math.min(size, (to + 1) * block))
    for (let index = from; index <= to; index += 1) {
      const at = index * block - start
      // A copy of its own: a view would keep the whole answer in memory for one block.
      const piece = run.then((bytes) => bytes.slice(at, at + block))
      piece.catch(() => blocks.get(index) === piece && blocks.delete(index))
      blocks.set(index, piece)
    }
    return run
  }
  const fetchMissing = (from: number, to: number): Promise<unknown>[] => {
    const runs: Promise<unknown>[] = []
    let open = -1
    for (let index = from; index <= to + 1; index += 1) {
      const missing = index <= to && !blocks.has(index)
      if (missing && open < 0) open = index
      if (open >= 0 && (!missing || (index - open + 1) * block > most)) {
        const end = missing ? index : index - 1
        runs.push(fetchRun(open, end))
        open = -1
      }
    }
    return runs
  }
  const tidy = () => {
    for (const index of blocks.keys()) {
      if (blocks.size <= limit) return
      blocks.delete(index)
    }
  }
  /** Fetches on behind the reading, one question at a time: a page asked for now goes first. */
  const readAhead = () => {
    if (fetchingAhead || reads < after) return
    const from = Math.floor(mark / block)
    const to = Math.min(last, Math.floor((mark + ahead) / block))
    let start = from
    while (start <= to && blocks.has(start)) start += 1
    if (start > to) return
    let end = start
    while (end < to && !blocks.has(end + 1) && (end - start + 2) * block <= most) end += 1
    fetchingAhead = true
    fetchRun(start, end).then(
      () => {
        fetchingAhead = false
        tidy()
        readAhead()
      },
      // Offline, or Drive had enough: whoever reads that place asks again, and hears why.
      () => (fetchingAhead = false),
    )
  }

  return {
    size,
    async read(start, end) {
      const from = Math.max(0, start)
      const to = Math.min(size, end)
      if (to <= from) return new Uint8Array(0)
      if (to - from > WHOLE) return raw.read(from, to)
      if (first) {
        first = false
        // The list of an archive's pages is at its end and is wanted next.
        if (last > 0) fetchMissing(last, last).forEach((run) => run.catch(() => undefined))
      }
      const a = Math.floor(from / block)
      const b = Math.floor((to - 1) / block)
      const runs = fetchMissing(a, b)
      // The blocks below say what went wrong; a run on its own must not end as an unhandled rejection.
      runs.forEach((run) => run.catch(() => undefined))
      const wanted: [number, Promise<Uint8Array>][] = []
      for (let index = a; index <= b; index += 1) {
        const piece = blocks.get(index)!
        // Used again: the last to go.
        blocks.delete(index)
        blocks.set(index, piece)
        wanted.push([index, piece])
      }
      const out = new Uint8Array(to - from)
      let short = to - from
      for (const [index, piece] of wanted) {
        const bytes = await piece
        const at = index * block
        const part = bytes.subarray(Math.max(0, from - at), Math.min(bytes.length, to - at))
        out.set(part, Math.max(at, from) - from)
        if (at + bytes.length < Math.min(to, at + block)) short = Math.min(short, at + bytes.length - from)
      }
      tidy()
      // The end is the list, not a page someone reads.
      if (to < size && a < last) {
        reads += 1
        mark = to
        readAhead()
      }
      return short < out.length ? out.slice(0, Math.max(0, short)) : out
    },
  }
}

/** The sources of the files read last, by path: opening a chapter again asks for nothing that is still here. */
export function sourcesKept(most = 3): (path: string, make: () => ByteSource) => ByteSource {
  const kept = new Map<string, ByteSource>()
  return (path, make) => {
    const source = kept.get(path) ?? make()
    kept.delete(path)
    kept.set(path, source)
    if (kept.size > most) kept.delete(kept.keys().next().value as string)
    return source
  }
}
