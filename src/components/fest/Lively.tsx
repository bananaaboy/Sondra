/**
 * A drawing of which one part moves: a lit face, a flame, two ears (1.3.19). A part that moves inside an `<svg>` is
 * painted anew in every frame, by the page's own thread. So the drawing stands still, and the part lies over it as a
 * picture of its own, on a layer of its own.
 */
import type { ReactNode } from 'react'

const PARTS: Record<string, string> = {
  pumpkin: 'glow',
  'pumpkin-small': 'glow',
  'pumpkin-big': 'glow',
  'pumpkin-low': 'glow',
  'lantern-sun': 'glow',
  'fir-lit': 'glow',
  alp: 'glow',
  fire: 'flame',
  bunny: 'ears',
}
export const livelyPart = (kind: string): string | undefined => PARTS[kind]

export function Lively({ part, from, children }: { part: string | undefined; from: number; children: ReactNode }) {
  if (!part) return <>{children}</>
  return (
    <span className="relative block size-full">
      <span className="fest-without block size-full">{children}</span>
      <span data-go={part} data-go-from={from} className="fest-alone absolute inset-0 block">
        {children}
      </span>
    </span>
  )
}
