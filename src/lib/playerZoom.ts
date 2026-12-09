/**
 * Zoom in the player (1.3.0: „Zoom soll nicht nur im Reader sein, auch bei Abspielen“). The picture is moved and
 * scaled as one box, `translate(x, y) scale(s)` from its centre; every function here keeps a point the person
 * points at where it is and never lets the picture leave the frame. Pure, so the player and its checks share it.
 */

export interface Zoom {
  scale: number
  /** Shift of the picture's centre from the frame's centre, in CSS pixels. */
  x: number
  y: number
}

export const NO_ZOOM: Zoom = { scale: 1, x: 0, y: 0 }
export const MAX_ZOOM = 5
/** One press of + or − (and one notch of the zoom buttons). */
export const ZOOM_STEP = 1.25

/** Keeps the picture covering the frame: at 2× it may move half a frame to each side, never further. */
export function clampZoom(zoom: Zoom, width: number, height: number): Zoom {
  const scale = Math.min(MAX_ZOOM, Math.max(1, zoom.scale))
  if (scale <= 1.001) return NO_ZOOM
  const reachX = ((scale - 1) * width) / 2
  const reachY = ((scale - 1) * height) / 2
  return {
    scale,
    x: Math.min(reachX, Math.max(-reachX, zoom.x)),
    y: Math.min(reachY, Math.max(-reachY, zoom.y)),
  }
}

/**
 * To `scale`, keeping the point at (`cx`, `cy`) — measured from the frame's centre — under the pointer: the point of
 * the picture there is (c − t) / s before and must be at c after, so t' = c − (c − t) · s' / s.
 */
export function zoomAt(zoom: Zoom, scale: number, cx: number, cy: number, width: number, height: number): Zoom {
  const next = Math.min(MAX_ZOOM, Math.max(1, scale))
  const ratio = next / zoom.scale
  return clampZoom({ scale: next, x: cx - (cx - zoom.x) * ratio, y: cy - (cy - zoom.y) * ratio }, width, height)
}

export function panBy(zoom: Zoom, dx: number, dy: number, width: number, height: number): Zoom {
  return clampZoom({ ...zoom, x: zoom.x + dx, y: zoom.y + dy }, width, height)
}

/** The CSS transform for the picture, with the mirror (Zahnrad → Bild) after it. */
export function zoomTransform(zoom: Zoom, mirror: boolean): string | undefined {
  const parts: string[] = []
  if (zoom.scale > 1) parts.push(`translate(${zoom.x.toFixed(1)}px, ${zoom.y.toFixed(1)}px)`, `scale(${zoom.scale.toFixed(3)})`)
  if (mirror) parts.push('scaleX(-1)')
  return parts.length ? parts.join(' ') : undefined
}

/** Mouse wheels give lines or pixels; a pinch on a trackpad arrives as Ctrl + wheel in small pixel steps. */
export function wheelFactor(deltaY: number, deltaMode: number): number {
  const pixels = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY
  return Math.exp(-Math.max(-120, Math.min(120, pixels)) * 0.0025)
}
