/**
 * Snow in December (1.3.1: „jetzt wo es Dezember ist soll es ein bisschen in Sondra schneien“). A few flakes drift
 * over the page — never over the reader, the player filling the window or a dialog (they sit above), never catching a
 * click. The reduced-motion check lives here; seasonal state
 * and persistence moved to `lib/festtage.ts`, with `SnowChoice`, `useSnow`, `setSnow` and `snowing` kept for callers.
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
