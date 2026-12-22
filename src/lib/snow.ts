/**
 * Snow in December (1.3.1: „jetzt wo es Dezember ist soll es ein bisschen in Sondra schneien“). A few flakes drift
 * over the page — never over the reader, the player filling the window or a dialog (they sit above), never catching a
 * click. Flake geometry and reduced-motion check live here; seasonal state and persistence moved to `lib/festtage.ts`,
 * with `SnowChoice`, `useSnow`, `setSnow` and `snowing` kept compatible for callers.
 */
import { create } from 'zustand'
import { setFesttagChoice, useFesttage, type FesttagMode } from './festtage'

export type SnowChoice = 'december' | 'always' | 'off'

const toSnowChoice = (mode: FesttagMode): SnowChoice => (mode === 'season' ? 'december' : mode)
const toFesttagMode = (choice: SnowChoice): FesttagMode => (choice === 'december' ? 'season' : choice)

export const useSnow = create<{ choice: SnowChoice }>(() => ({
  choice: toSnowChoice(useFesttage.getState().choices.schnee),
}))

useFesttage.subscribe((state) => {
  const next = toSnowChoice(state.choices.schnee)
  if (useSnow.getState().choice !== next) {
    useSnow.setState({ choice: next })
  }
})

export function setSnow(choice: SnowChoice): void {
  setFesttagChoice('schnee', toFesttagMode(choice))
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

/** How many: few on a small screen, never a blizzard. A phone gets a handful — each one costs a little in every frame. */
export const flakeCount = (w: number, h: number): number => Math.round(w < 640 ? Math.min(12, Math.max(8, (w * h) / 30_000)) : Math.min(48, Math.max(18, (w * h) / 26_000)))

/** One step of `dt` seconds; a flake below the box comes back at the top. */
export function stepFlake(flake: Flake, dt: number, t: number, w: number, h: number, random: () => number = Math.random): Flake {
  const y = flake.y + flake.vy * dt
  if (y > h + 10) return makeFlake(w, h, random, true)
  const x = (flake.x + Math.sin(t * flake.freq * 2 * Math.PI + flake.phase) * flake.sway * dt + w) % w
  return { ...flake, x, y }
}
