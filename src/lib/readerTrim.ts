/**
 * Automatic margin detection for scanned manga, manhwa and comic pages (1.3.6).
 *
 * Scans downscaled RGBA pixels from all four edges to detect uniform white or
 * black scan borders and returns conservative fractional insets (`0..0.22`)
 * with breathing room so panels, bleed art and speech bubbles are never clipped.
 * Completely blank or near-empty separator pages return zero insets.
 */

export interface TrimInsets {
  top: number
  right: number
  bottom: number
  left: number
}

export const ZERO_TRIM: TrimInsets = Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 })

/** Maximum fraction clipped from any single edge. */
export const TRIM_MAX_EDGE = 0.22
/** Breathing room kept outside the detected content edge. */
export const TRIM_BREATHING_ROOM = 0.015
/** Insets smaller than this after breathing room are ignored to avoid needless work. */
export const TRIM_MIN_RESULT = 0.01
/** Longest side of the downscaled probe canvas (keeps measurement under ~2 ms). */
export const TRIM_SAMPLE_MAX = 240

const WHITE_LUMA = 242
const BLACK_LUMA = 18
const MAX_CHROMA = 18
const ALPHA_TRANSPARENT = 16
/** If less than this share of width or height holds content, treat the page as blank. */
const MIN_CONTENT_SPAN = 0.22

/** Pixel classification: 0 = content, 1 = white margin, 2 = black margin, 3 = transparent. */
type PixelKind = 0 | 1 | 2 | 3
type MarginMode = 0 | 1 | 2

function pixelKind(rgba: Uint8ClampedArray | Uint8Array, offset: number): PixelKind {
  const a = rgba[offset + 3]
  if (a < ALPHA_TRANSPARENT) return 3
  const r = rgba[offset]
  const g = rgba[offset + 1]
  const b = rgba[offset + 2]
  const max = r >= g ? (r >= b ? r : b) : g >= b ? g : b
  const min = r <= g ? (r <= b ? r : b) : g <= b ? g : b
  if (max - min > MAX_CHROMA) return 0
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
  if (luma >= WHITE_LUMA) return 1
  if (luma <= BLACK_LUMA) return 2
  return 0
}

function edgeModeFromCounts(white: number, black: number, transparent: number, total: number): MarginMode {
  if (total <= 0) return 0
  if ((white + transparent) / total >= 0.95 && (white > 0 || transparent === total)) return 1
  if ((black + transparent) / total >= 0.95 && black > 0) return 2
  return 0
}

function clampInset(raw: number): number {
  const afterPad = raw - TRIM_BREATHING_ROOM
  if (afterPad < TRIM_MIN_RESULT) return 0
  return Math.round(Math.min(TRIM_MAX_EDGE, afterPad) * 10000) / 10000
}

export function hasTrim(insets: TrimInsets | undefined | null): boolean {
  return Boolean(insets && (insets.top > 0 || insets.right > 0 || insets.bottom > 0 || insets.left > 0))
}

/** Effective aspect ratio (width / height) of a page once its trim insets are applied. */
export function trimmedRatio(ratio: number, insets: TrimInsets | undefined | null): number {
  if (!hasTrim(insets) || !insets) return ratio
  const visibleW = Math.max(0.1, 1 - insets.left - insets.right)
  const visibleH = Math.max(0.1, 1 - insets.top - insets.bottom)
  return ratio * (visibleW / visibleH)
}

/**
 * Pure margin detector over RGBA pixel bytes (`width * height * 4`).
 * Returns fractional insets (`0..TRIM_MAX_EDGE`) or `ZERO_TRIM` when no clear
 * uniform margin exists or the page is essentially empty.
 */
export function detectTrimInsets(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): TrimInsets {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 8 || height < 8) return ZERO_TRIM
  if (rgba.length < width * height * 4) return ZERO_TRIM

  const rowMode = (y: number): MarginMode => {
    let white = 0
    let black = 0
    let transparent = 0
    const rowStart = y * width * 4
    for (let x = 0; x < width; x += 1) {
      const k = pixelKind(rgba, rowStart + x * 4)
      if (k === 1) white += 1
      else if (k === 2) black += 1
      else if (k === 3) transparent += 1
    }
    return edgeModeFromCounts(white, black, transparent, width)
  }

  const colMode = (x: number, y0: number, y1: number): MarginMode => {
    let white = 0
    let black = 0
    let transparent = 0
    for (let y = y0; y < y1; y += 1) {
      const k = pixelKind(rgba, (y * width + x) * 4)
      if (k === 1) white += 1
      else if (k === 2) black += 1
      else if (k === 3) transparent += 1
    }
    return edgeModeFromCounts(white, black, transparent, y1 - y0)
  }

  const isMarginRow = (y: number, mode: MarginMode): boolean => {
    const maxBad = width >= 60 ? Math.floor(width * 0.015) : 0
    let bad = 0
    let run = 0
    const rowStart = y * width * 4
    for (let x = 0; x < width; x += 1) {
      const k = pixelKind(rgba, rowStart + x * 4)
      if (k === mode || k === 3) {
        run = 0
      } else {
        bad += 1
        run += 1
        // Any 2+ contiguous content pixels immediately halt the scan so thin lines stay safe.
        if (run >= 2 || bad > maxBad) return false
      }
    }
    return true
  }

  const isMarginCol = (x: number, y0: number, y1: number, mode: MarginMode): boolean => {
    const span = y1 - y0
    const maxBad = span >= 60 ? Math.floor(span * 0.015) : 0
    let bad = 0
    let run = 0
    for (let y = y0; y < y1; y += 1) {
      const k = pixelKind(rgba, (y * width + x) * 4)
      if (k === mode || k === 3) {
        run = 0
      } else {
        bad += 1
        run += 1
        if (run >= 2 || bad > maxBad) return false
      }
    }
    return true
  }

  const topMode = rowMode(0)
  let topRows = 0
  if (topMode !== 0) {
    while (topRows < height && isMarginRow(topRows, topMode)) topRows += 1
  }
  if (topRows >= height) return ZERO_TRIM

  const bottomMode = rowMode(height - 1)
  let bottomRows = 0
  if (bottomMode !== 0) {
    while (height - 1 - bottomRows >= topRows && isMarginRow(height - 1 - bottomRows, bottomMode)) bottomRows += 1
  }

  const innerY0 = topRows
  const innerY1 = height - bottomRows
  if ((innerY1 - innerY0) / height < MIN_CONTENT_SPAN) return ZERO_TRIM

  const leftMode = colMode(0, innerY0, innerY1)
  let leftCols = 0
  if (leftMode !== 0) {
    while (leftCols < width && isMarginCol(leftCols, innerY0, innerY1, leftMode)) leftCols += 1
  }
  if (leftCols >= width) return ZERO_TRIM

  const rightMode = colMode(width - 1, innerY0, innerY1)
  let rightCols = 0
  if (rightMode !== 0) {
    while (width - 1 - rightCols >= leftCols && isMarginCol(width - 1 - rightCols, innerY0, innerY1, rightMode)) rightCols += 1
  }

  const innerX0 = leftCols
  const innerX1 = width - rightCols
  if ((innerX1 - innerX0) / width < MIN_CONTENT_SPAN) return ZERO_TRIM

  // Verify the inner region actually contains content rather than a couple of stray dust pixels.
  const marginModes = new Set<MarginMode>([topMode, bottomMode, leftMode, rightMode].filter((m): m is MarginMode => m !== 0))
  if (marginModes.size === 0) return ZERO_TRIM
  let contentPixels = 0
  const minContentPixels = Math.max(8, Math.floor(width * height * 0.002))
  outer: for (let y = innerY0; y < innerY1; y += 1) {
    const rowStart = y * width * 4
    for (let x = innerX0; x < innerX1; x += 1) {
      const k = pixelKind(rgba, rowStart + x * 4)
      if (k !== 3 && !(k !== 0 && marginModes.has(k))) {
        contentPixels += 1
        if (contentPixels >= minContentPixels) break outer
      }
    }
  }
  if (contentPixels < minContentPixels) return ZERO_TRIM

  const top = clampInset(topRows / height)
  const right = clampInset(rightCols / width)
  const bottom = clampInset(bottomRows / height)
  const left = clampInset(leftCols / width)
  if (top === 0 && right === 0 && bottom === 0 && left === 0) return ZERO_TRIM
  return { top, right, bottom, left }
}

/* -- Browser measurement helper with bounded in-memory cache ---------------------------------------- */

const MAX_CACHE = 400
const cache = new Map<string, TrimInsets>()
const inflight = new Map<string, Promise<TrimInsets>>()
let sharedCanvas: HTMLCanvasElement | null = null
let sharedContext: CanvasRenderingContext2D | null = null

function rememberCache(key: string, insets: TrimInsets): TrimInsets {
  if (!key) return insets
  if (cache.has(key)) cache.delete(key)
  cache.set(key, insets)
  if (cache.size > MAX_CACHE) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  return insets
}

export function cachedTrim(key: string): TrimInsets | undefined {
  return cache.get(key)
}

export function clearTrimCache(key?: string): void {
  if (key === undefined) cache.clear()
  else cache.delete(key)
}

function getProbeContext(width: number, height: number): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null
  if (!sharedCanvas) {
    sharedCanvas = document.createElement('canvas')
    sharedContext = sharedCanvas.getContext('2d', { willReadFrequently: true })
  }
  if (!sharedCanvas || !sharedContext) return null
  if (sharedCanvas.width !== width) sharedCanvas.width = width
  if (sharedCanvas.height !== height) sharedCanvas.height = height
  return sharedContext
}

/**
 * Synchronously measures trim insets of an already decoded `HTMLImageElement`
 * on a tiny downscaled canvas (<= 240 px). Safely returns `ZERO_TRIM` on
 * cross-origin taint or unavailable canvas context.
 */
export function measureImageTrim(image: HTMLImageElement, cacheKey?: string): TrimInsets {
  const key = cacheKey ?? image.currentSrc ?? image.src ?? ''
  if (key) {
    const hit = cache.get(key)
    if (hit) return hit
  }
  const nw = image.naturalWidth
  const nh = image.naturalHeight
  if (!nw || !nh) return ZERO_TRIM
  const scale = Math.min(1, TRIM_SAMPLE_MAX / Math.max(nw, nh))
  const w = Math.max(1, Math.round(nw * scale))
  const h = Math.max(1, Math.round(nh * scale))
  try {
    const ctx = getProbeContext(w, h)
    if (!ctx) return ZERO_TRIM
    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(image, 0, 0, w, h)
    const { data } = ctx.getImageData(0, 0, w, h)
    return rememberCache(key, detectTrimInsets(data, w, h))
  } catch {
    // Cross-origin tainted canvas or restricted context: fall back without cropping.
    return rememberCache(key, ZERO_TRIM)
  }
}

/** Async helper for an `HTMLImageElement`, waiting for decode if needed. */
export async function detectImageTrim(image: HTMLImageElement, cacheKey?: string): Promise<TrimInsets> {
  const key = cacheKey ?? image.currentSrc ?? image.src ?? ''
  if (key) {
    const hit = cache.get(key)
    if (hit) return hit
  }
  if (image.complete && image.naturalWidth > 0) return measureImageTrim(image, key)
  try {
    await image.decode()
    return measureImageTrim(image, key)
  } catch {
    if (image.complete && image.naturalWidth > 0) return measureImageTrim(image, key)
    return ZERO_TRIM
  }
}

/** Async helper that loads a page URL (e.g. a blob URL) and measures its trim insets. */
export function detectTrimFromUrl(url: string): Promise<TrimInsets> {
  const hit = cache.get(url)
  if (hit) return Promise.resolve(hit)
  const running = inflight.get(url)
  if (running) return running
  if (typeof Image === 'undefined') return Promise.resolve(ZERO_TRIM)
  const task = new Promise<TrimInsets>((resolve) => {
    const img = new Image()
    img.decoding = 'async'
    img.src = url
    const finish = () => resolve(measureImageTrim(img, url))
    img.decode().then(finish, () => {
      if (img.complete && img.naturalWidth > 0) return finish()
      img.onload = finish
      img.onerror = () => resolve(ZERO_TRIM)
    })
  }).finally(() => inflight.delete(url))
  inflight.set(url, task)
  return task
}
