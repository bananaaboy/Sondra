/**
 * Which part of a picture a frame chooses, and how it gets small without the over-sharpened look of one long jump. Plain
 * arithmetic, shared by the page (`CoverImage.tsx`) and the worker that draws covers beside it (`workers/cover.worker.ts`).
 */
export interface Part {
  x: number
  y: number
  zoom: number
}
export const MIDDLE: Part = { x: 50, y: 50, zoom: 1 }

/**
 * The rectangle of a `width` × `height` picture that fills a box of `w` × `h` — the same part `object-fit: cover`,
 * `object-position` and a scale around that point would show. `step`: how often the picture may be halved first and still
 * hold at least as many pixels as the box.
 */
export function partOf(width: number, height: number, { x, y, zoom }: Part, w: number, h: number): { sx: number; sy: number; sw: number; sh: number; step: number } {
  const fit = Math.max(w / width, h / height)
  const left = (w - width * fit) * (x / 100)
  const top = (h - height * fit) * (y / 100)
  const originX = w * (x / 100)
  const originY = h * (y / 100)
  const sw = w / zoom / fit
  const sh = h / zoom / fit
  return {
    sx: Math.min(width - sw, Math.max(0, (originX * (1 - 1 / zoom) - left) / fit)),
    sy: Math.min(height - sh, Math.max(0, (originY * (1 - 1 / zoom) - top) / fit)),
    sw,
    sh,
    step: sw > w ? Math.floor(Math.log2(sw / w)) : 0,
  }
}
