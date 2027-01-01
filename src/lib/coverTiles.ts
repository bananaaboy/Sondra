/**
 * The pictures of tiles, each at exactly the device's pixels it stands on (1.3.19). Drawn by a worker
 * (`workers/cover.worker.ts`) and shown as an ordinary picture, one drawn pixel for one shown, so nothing is scaled and
 * nothing looks sharpened. What was drawn once stays for the session: a list one comes back to stands complete at once.
 *
 * Where a browser cannot draw in a worker, or a picture may not be read (its host allows only showing it), the answer is
 * null and `CoverImage` draws on the page as before. Everything here lives in memory only.
 */
import { MIDDLE, type Part } from './coverPart'

export type CoverJob = { id: number; from: Blob | string } & ({ kind: 'tile'; part: Part; w: number; h: number } | { kind: 'small'; tallest: number })
export interface CoverAnswer {
  id: number
  /** Null: this picture cannot be read here. */
  blob: Blob | null
  width: number
  height: number
}

let worker: Worker | null = null
let broken = typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined'
let count = 0
const asked = new Map<number, (answer: CoverAnswer | null) => void>()

type Ask = CoverJob extends infer Job ? (Job extends CoverJob ? Omit<Job, 'id'> : never) : never
function ask(job: Ask): Promise<CoverAnswer | null> {
  if (broken) return Promise.resolve(null)
  try {
    if (!worker) {
      worker = new Worker(new URL('../workers/cover.worker.ts', import.meta.url), { type: 'module' })
      worker.addEventListener('message', ({ data }: MessageEvent<CoverAnswer>) => {
        const answer = asked.get(data.id)
        asked.delete(data.id)
        answer?.(data)
      })
      worker.addEventListener('error', () => {
        broken = true
        worker = null
        for (const answer of asked.values()) answer(null)
        asked.clear()
      })
    }
    const id = ++count
    const used = worker
    return new Promise((resolve) => {
      asked.set(id, resolve)
      used.postMessage({ ...job, id } as CoverJob)
    })
  } catch {
    broken = true
    return Promise.resolve(null)
  }
}

/** A picture at most `tallest` pixels high, or null where it cannot be made here. */
export async function smallPicture(blob: Blob, tallest: number): Promise<Blob | null> {
  return (await ask({ kind: 'small', from: blob, tallest }))?.blob ?? null
}

/* -- Tiles ------------------------------------------------------------------------------------------------------- */

export interface Tile {
  url: string
  /** Of the whole picture it was cut from. */
  width: number
  height: number
  /** Held, decoded: shown again, it is there in the same frame. */
  image: HTMLImageElement
}

const MOST = 700
/** By picture, then by part and size; the one last used stands last. */
const tiles = new Map<string, Map<string, Tile>>()
let held = 0
const pending = new Map<string, Map<string, Promise<Tile | null>>>()
/** Pictures only the page can draw: a drawing (SVG), one whose host does not let it be read. */
const pageOnly = new Set<string>()
export const drawnByPage = (src: string): boolean => broken || pageOnly.has(src)
const partKey = ({ x, y, zoom }: Part) => `${x},${y},${zoom}`
const nameOf = (part: Part, w: number, h: number) => `${partKey(part)};${w}x${h}`

export function tileNow(src: string, part: Part | undefined, w: number, h: number): Tile | null {
  const own = tiles.get(src)
  const name = nameOf(part ?? MIDDLE, w, h)
  const tile = own?.get(name)
  if (!own || !tile) return null
  own.delete(name)
  own.set(name, tile)
  return tile
}
/** The same part of the picture in another size — better than nothing until the right one is drawn. */
export function tileLike(src: string, part: Part | undefined): Tile | null {
  const begins = `${partKey(part ?? MIDDLE)};`
  let found: Tile | null = null
  for (const [name, tile] of tiles.get(src) ?? []) if (name.startsWith(begins)) found = tile
  return found
}

function keep(src: string, name: string, tile: Tile): void {
  const own = tiles.get(src) ?? new Map<string, Tile>()
  // The picture last drawn for moves to the end: the first to go is the one longest unused.
  tiles.delete(src)
  tiles.set(src, own.set(name, tile))
  held += 1
  while (held > MOST) {
    const [oldest, its] = tiles.entries().next().value ?? []
    if (!oldest || !its || oldest === src) break
    for (const { url } of its.values()) URL.revokeObjectURL(url)
    held -= its.size
    tiles.delete(oldest)
  }
}

/** The tile of `src` at `w` × `h` device pixels; null where the page has to draw it itself. `address`: where its bytes lie. */
export function tileOf(src: string, address: () => Promise<string>, part: Part | undefined, w: number, h: number): Promise<Tile | null> {
  const now = tileNow(src, part, w, h)
  if (now) return Promise.resolve(now)
  const name = nameOf(part ?? MIDDLE, w, h)
  const own = pending.get(src) ?? new Map<string, Promise<Tile | null>>()
  const known = own.get(name)
  if (known) return known
  const making = (async () => {
    if (drawnByPage(src)) return null
    const from = await address()
    if (/^https?:/.test(from) && !from.startsWith(`${location.origin}/`)) {
      pageOnly.add(src)
      return null
    }
    const answer = await ask({ kind: 'tile', from: /^(blob|data):/.test(from) ? from : await (await fetch(from, { cache: 'no-store' })).blob(), part: part ?? MIDDLE, w, h })
    if (!answer?.blob) {
      pageOnly.add(src)
      return null
    }
    const url = URL.createObjectURL(answer.blob)
    const image = new Image()
    image.src = url
    await image.decode()
    const tile: Tile = { url, width: answer.width, height: answer.height, image }
    keep(src, name, tile)
    return tile
  })().catch(() => null)
  pending.set(src, own.set(name, making))
  void making.then(() => {
    own.delete(name)
    if (own.size === 0) pending.delete(src)
  })
  return making
}
