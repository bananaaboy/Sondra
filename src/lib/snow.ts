/**
 * Snow in December (1.3.1: „jetzt wo es Dezember ist soll es ein bisschen in Sondra schneien“). A few flakes drift
 * over the page — never over the reader, the player filling the window or a dialog (they sit above), never catching a
 * click. Pure rules here, the drawing in `components/Snow.tsx`.
 *
 * „Im Dezember“ is the default: from the 1st to the 31st, by the device's calendar. „Immer“ and „Aus“ are a choice in
 * „Einstellungen“ → „Darstellung“. A device that asks for less motion gets none, whatever is chosen — and the setting
 * says so instead of seeming broken.
 */
import { create } from 'zustand'

export type SnowChoice = 'december' | 'always' | 'off'

const KEY = 'sondra:schnee'

function read(): SnowChoice {
  try {
    const value = localStorage.getItem(KEY)
    return value === 'always' || value === 'off' ? value : 'december'
  } catch {
    return 'december'
  }
}

export const useSnow = create<{ choice: SnowChoice }>(() => ({ choice: read() }))

export function setSnow(choice: SnowChoice): void {
  try {
    if (choice === 'december') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, choice)
  } catch {
    /* for this visit */
  }
  useSnow.setState({ choice })
}

/** Whether the season and the choice let it snow (motion aside). */
export function snowing(choice: SnowChoice, now = new Date()): boolean {
  return choice === 'always' || (choice === 'december' && now.getMonth() === 11)
}

export const lessMotion = (): boolean => {
  try {
    return matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

export interface Flake {
  x: number
  y: number
  r: number
  /** Falling speed in px per second. */
  vy: number
  /** Sway: how far, how fast, where in its swing. */
  sway: number
  freq: number
  phase: number
  alpha: number
}

/** A flake somewhere in a box of w × h (at the top when `top`). Deterministic for a given `random`. */
export function makeFlake(w: number, h: number, random: () => number = Math.random, top = false): Flake {
  const depth = random()
  return {
    x: random() * w,
    y: top ? -10 - random() * 40 : random() * h,
    r: 1 + depth * 2.4,
    vy: 14 + depth * 34,
    sway: 6 + random() * 18,
    freq: 0.25 + random() * 0.5,
    phase: random() * Math.PI * 2,
    alpha: 0.35 + depth * 0.5,
  }
}

/** How many: few on a small screen, never a blizzard. */
export const flakeCount = (w: number, h: number): number => Math.round(Math.min(70, Math.max(18, (w * h) / 22_000)))

/** One step of `dt` seconds; a flake below the box comes back at the top. */
export function stepFlake(flake: Flake, dt: number, t: number, w: number, h: number, random: () => number = Math.random): Flake {
  const y = flake.y + flake.vy * dt
  if (y > h + 10) return makeFlake(w, h, random, true)
  const x = (flake.x + Math.sin(t * flake.freq * 2 * Math.PI + flake.phase) * flake.sway * dt + w) % w
  return { ...flake, x, y }
}
