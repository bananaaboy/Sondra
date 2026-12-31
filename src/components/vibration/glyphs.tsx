/** The signs of the four plays and the eight rhythms, drawn in a 24-unit box like every other sign of the pages. */
import type { ReactNode } from 'react'
import type { RhythmId } from '../../lib/rhythms'

export function Sign({ children, className = 'size-[20px]' }: { children: ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  )
}

export const PLAY_SIGNS = {
  kiste: <path d="M4 6v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6M10.6 16.4a2.9 2.9 0 1 1-5.8 0 2.9 2.9 0 0 1 5.8 0M18.4 14.8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0M13 7.6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0" />,
  polster: <path d="M9.6 7a2.6 2.6 0 1 1-5.2 0 2.6 2.6 0 0 1 5.2 0M19.6 7a2.6 2.6 0 1 1-5.2 0 2.6 2.6 0 0 1 5.2 0M9.6 17a2.6 2.6 0 1 1-5.2 0 2.6 2.6 0 0 1 5.2 0M17 13.2v1.6M17 19.2v1.6M13.2 17h1.6M19.2 17h1.6" />,
  rad: <path d="M12 4.5a8 8 0 1 1 0 16 8 8 0 0 1 0-16M12 4.5v16M4 12.5h16M12 1.8v2.7" />,
  rhythmus: <path d="M4 10v4M8 6.5v11M12 9.5v5M16 4v16M20 9v6" />,
} as const

export const RHYTHM_SIGNS: Record<RhythmId, ReactNode> = {
  herz: <path d="M12 19.5s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 6.9a4.2 4.2 0 0 1 7.5 2.6c0 5.4-7.5 10-7.5 10z" />,
  regen: <path d="M12 3.8c3.8 4.5 5.7 7.5 5.7 10.2a5.7 5.7 0 0 1-11.4 0c0-2.7 1.9-5.7 5.7-10.2zM9.4 14.4a2.6 2.6 0 0 0 2.2 2.5" />,
  galopp: <path d="M7.6 19.8H5.2C4.2 17 3.7 14.4 3.7 12a8.3 8.3 0 0 1 16.6 0c0 2.4-.5 5-1.5 7.8h-2.4c.8-2.8 1.1-5 1.1-7.3a5.5 5.5 0 0 0-11 0c0 2.3.3 4.5 1.1 7.3z" />,
  feuerwerk: <path d="M12 3.5v4.2M12 16.3v4.2M3.5 12h4.2M16.3 12h4.2M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3" />,
  zug: <path d="M4.5 16.6v-5.8h6V6H19v10.6zM7.2 10.8V7.2M13.6 9.4h2.6M9.9 18.6a1.7 1.7 0 1 1-3.4 0 1.7 1.7 0 0 1 3.4 0M17.4 18.6a1.7 1.7 0 1 1-3.4 0 1.7 1.7 0 0 1 3.4 0" />,
  ball: <path d="M16.6 7.6a4.1 4.1 0 1 1-8.2 0 4.1 4.1 0 0 1 8.2 0M4 20.5h16M4.5 16.5c1.2-1.6 2.6-1.6 3.8 0M15.7 16.5c1.2-1.6 2.6-1.6 3.8 0" />,
  wirbel: <path d="M4 11c0-1.8 3.6-3.2 8-3.2s8 1.4 8 3.2-3.6 3.2-8 3.2S4 12.8 4 11zM4 11v5.6c0 1.8 3.6 3.2 8 3.2s8-1.4 8-3.2V11M9 4.2l3.4 5M19 3.6l-4.4 5.6" />,
  tippen: <path d="M4.5 6.5h15a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 16V8a1.5 1.5 0 0 1 1.5-1.5zM7 10h.01M10.3 10h.01M13.7 10h.01M17 10h.01M8 14h8" />,
}
