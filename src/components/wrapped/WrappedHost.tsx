/**
 * Where Sondra Wrapped opens: mounted once in the app, it loads the scenes only when asked (`openWrapped`).
 */

import { useEffect, useState } from 'react'
import { wrappedWindow } from '../../lib/wrapped'
import { shapePath } from '../../lib/shapes'
import { useVault } from '../../lib/useVault'
import { Locked } from '../VaultGate'
import { Dialog } from '../ui/primitives'
import { later } from '../../lib/later'

const Wrapped = later(() => import('./Wrapped').then((code) => code.default))
const OPEN_EVENT = 'sondra:wrapped'

export function openWrapped(year: number): void {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: year }))
}

export function WrappedHost() {
  const [year, setYear] = useState<number | null>(null)
  useEffect(() => {
    const open = (event: Event) => {
      const asked = (event as CustomEvent<number>).detail
      setYear(typeof asked === 'number' ? asked : wrappedWindow().year)
    }
    window.addEventListener(OPEN_EVENT, open)
    return () => window.removeEventListener(OPEN_EVENT, open)
  }, [])
  const { hidden } = useVault()
  if (year === null) return null
  if (hidden)
    return (
      <Dialog open onClose={() => setYear(null)} title={`Sondra Wrapped ${year}`} size="lg">
        <Locked what="Ihr Rückblick" />
      </Dialog>
    )
  return (
    <Wrapped year={year} onClose={() => setYear(null)} />
  )
}

/** The way in on the start page, while it is open (1 January to 7 February). */
export function WrappedBanner() {
  const window_ = wrappedWindow()
  const [hover, setHover] = useState(false)
  if (!window_.open) return null
  return (
    <button
      type="button"
      onClick={() => openWrapped(window_.year)}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      data-wrapped-banner
      className="press group relative flex items-center gap-[16px] overflow-hidden rounded-card bg-stage px-[20px] py-[18px] text-left text-stage-ink"
    >
      <span aria-hidden className="relative grid size-[56px] shrink-0 place-items-center">
        <span className="shape-morph absolute inset-0 bg-stage-accent" style={{ clipPath: shapePath(hover ? 'flower' : 'cookie9') }} />
      </span>
      <span className="flex min-w-0 flex-col gap-[2px]">
        <span className="text-subheading font-semibold">Sondra Wrapped {window_.year}</span>
        <span className="text-small text-stage-muted">Ihr Jahr in Sondra — was Sie geschaut und gelesen haben.</span>
      </span>
      <span aria-hidden className="ml-auto text-subheading text-stage-accent transition-transform duration-[var(--dur-base)] group-hover:translate-x-[4px]">
        →
      </span>
    </button>
  )
}
