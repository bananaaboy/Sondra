/**
 * Covers in a tile: the part of a picture a frame chooses, made for its box at the device's own pixels from a pyramid of
 * halvings — never a large picture the browser shrinks in one step, which looked over-sharpened.
 *
 * Drawn by a worker and shown as an ordinary picture, one drawn pixel for one shown (1.3.19, `lib/coverTiles.ts`): as a
 * canvas every tile was a surface of its own that the page carried along with each scrolled frame, and coming back to a
 * list drew every cover again. Where the worker cannot (an old browser, a drawing, a picture whose host lets it only be
 * shown) and while someone is moving the part (`live`), the page draws into a canvas as before.
 *
 * Its own module so the Merkliste and the Ordner page („In Staffel einordnen“) draw a poster the same way without one
 * loading the other.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { MIDDLE as MIDDLE_PART, partOf } from '../lib/coverPart'
import { coverAddress } from '../lib/coverStore'
import { drawnByPage, tileLike, tileNow, tileOf } from '../lib/coverTiles'
import { halve, pictureSize, type CoverFrame, type Picture } from '../lib/merkliste'

export const MIDDLE: CoverFrame = MIDDLE_PART

/* -- The box, in device pixels ------------------------------------------------------------------------------------- */

interface Box {
  w: number
  h: number
}
const watched = new WeakMap<Element, (box: Box) => void>()
let observer: ResizeObserver | null = null
/** So one pixel drawn is one pixel shown — also after the page is zoomed or the window moves to another screen. */
function watchBox(node: Element, tell: (box: Box) => void): () => void {
  observer ??= new ResizeObserver((entries) => {
    for (const entry of entries) {
      // The exact device box where it is right; where it disagrees with the CSS box times the pixel ratio by more than
      // rounding (an emulated ratio, an older engine), the product.
      const device = entry.devicePixelContentBoxSize?.[0]
      const pick = (exact: number | undefined, css: number) => {
        const scaled = css * devicePixelRatio
        return Math.round(exact !== undefined && Math.abs(exact - scaled) <= 1 ? exact : scaled)
      }
      const w = pick(device?.inlineSize, entry.contentRect.width)
      const h = pick(device?.blockSize, entry.contentRect.height)
      if (w > 0 && h > 0) watched.get(entry.target)?.({ w, h })
    }
  })
  watched.set(node, tell)
  try {
    observer.observe(node, { box: 'device-pixel-content-box' })
  } catch {
    observer.observe(node)
  }
  return () => {
    observer?.unobserve(node)
    watched.delete(node)
  }
}

/** Milliseconds a box has to keep its size before a picture that already stands is drawn anew for it. */
const SETTLED = 160

/** A cover filling its box, showing the part someone chose (`CoverFrame`) — the same on every tile. */
export function CoverImage({
  src,
  frame,
  live = false,
  onError,
  onLoad,
}: {
  src: string
  frame?: CoverFrame
  /** The part is being moved: every step is drawn at once. */
  live?: boolean
  onError?: () => void
  /** With the picture's own size, once it is there. */
  onLoad?: (size: { width: number; height: number }) => void
}) {
  const [onPage, setOnPage] = useState<string | null>(null)
  const passed = { src, frame, onError, onLoad }
  return live || onPage === src || drawnByPage(src) ? <DrawnCover {...passed} /> : <TileCover {...passed} onPage={() => setOnPage(src)} />
}

interface Passed {
  src: string
  frame?: CoverFrame
  onError?: () => void
  onLoad?: (size: { width: number; height: number }) => void
}
const FILLS = 'absolute inset-0 h-full w-full'

function TileCover({ src, frame, onLoad, onPage }: Passed & { onPage: () => void }) {
  const boxRef = useRef<HTMLImageElement>(null)
  const [box, setBox] = useState<Box | null>(null)
  const [, drawn] = useState(0)
  const calls = useRef({ onLoad, onPage })
  calls.current = { onLoad, onPage }
  const { x, y, zoom } = frame ?? MIDDLE
  const exact = box ? tileNow(src, { x, y, zoom }, box.w, box.h) : null
  const tile = exact ?? tileLike(src, { x, y, zoom })
  // There from the start: it stands. Made only now: it comes in.
  const [stood] = useState(tile !== null)

  useLayoutEffect(() => (boxRef.current ? watchBox(boxRef.current, (next) => setBox((old) => (old?.w === next.w && old.h === next.h ? old : next))) : undefined), [])
  const waits = tile !== null
  useEffect(() => {
    if (!box || exact) return undefined
    let alive = true
    const timer = window.setTimeout(
      () =>
        void tileOf(src, () => coverAddress(src), { x, y, zoom }, box.w, box.h).then((made) => {
          if (!alive) return
          if (made) drawn((n) => n + 1)
          else calls.current.onPage()
        }),
      waits ? SETTLED : 0,
    )
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
    // Whether another size stands already only decides how long to wait, not that it is made.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, x, y, zoom, box, exact])
  const { width, height } = tile ?? { width: 0, height: 0 }
  useEffect(() => {
    if (width > 0) calls.current.onLoad?.({ width, height })
  }, [src, width, height])

  return (
    <img
      ref={boxRef}
      src={tile?.url}
      alt=""
      aria-hidden
      draggable={false}
      data-cover={tile ? 'there' : 'coming'}
      decoding="sync"
      className={`${FILLS} object-cover ${tile ? 'opacity-100' : 'opacity-0'} ${stood ? '' : 'transition-opacity duration-[var(--dur-base)]'}`}
    />
  )
}

/* -- Drawn by the page --------------------------------------------------------------------------------------------- */

/**
 * A loaded cover and the same picture at half, a quarter, an eighth … of its size, made once and shared by every tile
 * that shows it. Each drawing picks the step just larger than it needs and makes only one short last step from there.
 */
interface CoverSource {
  width: number
  height: number
  levels: Picture[]
}

const coverSources = new Map<string, Promise<CoverSource>>()

/**
 * A cover from another address is kept sealed beside the ones of „Lesen“ (1.3.16) and in the person's Drive (1.3.17,
 * `coverStore.ts`), and fetched past the browser's own cache, which would hold it readable.
 */
function loadCover(src: string): Promise<CoverSource> {
  const known = coverSources.get(src)
  if (known) return known
  const loading = coverAddress(src).then((address) => new Promise<CoverSource>((resolve, reject) => {
    const image = new Image()
    image.decoding = 'async'
    image.onload = () =>
      image.naturalWidth && image.naturalHeight
        ? resolve({ width: image.naturalWidth, height: image.naturalHeight, levels: [image] })
        : reject(new Error('empty'))
    image.onerror = () => reject(new Error('unreadable'))
    image.src = address
  }))
  // A cover that failed may answer later; it is not remembered as broken.
  loading.catch(() => coverSources.delete(src))
  coverSources.set(src, loading)
  return loading
}

function coverLevel(source: CoverSource, step: number): Picture {
  while (source.levels.length <= step) {
    const next = halve(source.levels[source.levels.length - 1])
    if (!next) break
    source.levels.push(next)
  }
  return source.levels[Math.min(step, source.levels.length - 1)]
}

function drawCover(canvas: HTMLCanvasElement, source: CoverSource, frame: CoverFrame, { w, h }: Box) {
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  const context = canvas.getContext('2d')
  if (!context) return
  const { sx, sy, sw, sh, step } = partOf(source.width, source.height, frame, w, h)
  const level = coverLevel(source, step)
  const scale = pictureSize(level).width / source.width
  context.clearRect(0, 0, w, h)
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.drawImage(level, sx * scale, sy * scale, sw * scale, sh * scale, 0, 0, w, h)
}

function DrawnCover({ src, frame, onError, onLoad }: Passed) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [loaded, setLoaded] = useState<{ src: string; source: CoverSource } | null>(null)
  const [size, setSize] = useState<Box | null>(null)
  const callbacks = useRef({ onError, onLoad })
  callbacks.current = { onError, onLoad }

  useEffect(() => {
    let alive = true
    loadCover(src).then(
      (source) => {
        if (!alive) return
        setLoaded({ src, source })
        callbacks.current.onLoad?.({ width: source.width, height: source.height })
      },
      () => {
        if (alive) callbacks.current.onError?.()
      },
    )
    return () => {
      alive = false
    }
  }, [src])

  const measured = useCallback((next: Box) => setSize((old) => (old?.w === next.w && old.h === next.h ? old : next)), [])
  useLayoutEffect(() => (canvasRef.current ? watchBox(canvasRef.current, measured) : undefined), [measured])

  const source = loaded && loaded.src === src ? loaded.source : null
  const { x, y, zoom } = frame ?? MIDDLE
  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (canvas && source && size) drawCover(canvas, source, { x, y, zoom }, size)
  }, [source, size, x, y, zoom])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      data-cover={source && size ? 'there' : 'coming'}
      className={`${FILLS} transition-opacity duration-[var(--dur-base)] ${source && size ? 'opacity-100' : 'opacity-0'}`}
    />
  )
}
