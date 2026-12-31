/**
 * What „Vibration ausprobieren“ can play (1.3.18): eight pads from a breath to a thump, and eight rhythms made of them.
 * Pure data — the pads light where a rhythm knocks, the wheel plays the one it stops at.
 */
import type { HapticKind } from './haptics'
import type { ShapeName } from './shapes'

export interface Pad {
  name: string
  shape: ShapeName
  /** How hard, 0 to 1; a pad with a `kind` instead is one of the phone's own gestures. */
  power: number
  kind?: HapticKind
}

/** From left to right harder; the last two say something. */
export const PADS: Pad[] = [
  { name: 'Hauch', shape: 'circle', power: 0.12 },
  { name: 'Klick', shape: 'squircle', power: 0.27 },
  { name: 'Tupf', shape: 'cookie5', power: 0.42 },
  { name: 'Stups', shape: 'clover', power: 0.58 },
  { name: 'Schlag', shape: 'cookie7', power: 0.78 },
  { name: 'Wumms', shape: 'burst', power: 1 },
  { name: 'Erfolg', shape: 'flower', power: 0.7, kind: 'success' },
  { name: 'Falsch', shape: 'gem', power: 0.9, kind: 'error' },
]
const STRENGTHS = PADS.filter((pad) => !pad.kind)

/** The pad whose strength is nearest. */
export const padOf = (power: number): number => STRENGTHS.reduce((best, pad, index) => (Math.abs(pad.power - power) < Math.abs(STRENGTHS[best].power - power) ? index : best), 0)

export interface Beat {
  /** Milliseconds from the start. */
  at: number
  power: number
  /** The pad that was played; without one the nearest by strength. */
  pad?: number
}
export type RhythmId = 'herz' | 'galopp' | 'wirbel' | 'regen' | 'zug' | 'tippen' | 'feuerwerk' | 'ball'
export interface Rhythm {
  id: RhythmId
  name: string
  shape: ShapeName
  /** After this it begins again. */
  loop: number
  beats: Beat[]
}

const beats = (...list: [at: number, power: number][]): Beat[] => list.map(([at, power]) => ({ at, power }))
const roll = Array.from({ length: 26 }, (_, n): [number, number] => [n * 56, 0.14 + 0.62 * (n / 25) ** 1.6])
/** A ball dropped: each time a little lower, sooner and softer. */
const bounces = (() => {
  const list: [number, number][] = []
  let at = 0
  let power = 1
  let gap = 460
  while (power > 0.1) {
    list.push([Math.round(at), power])
    at += gap
    gap *= 0.76
    power *= 0.76
  }
  return list
})()

/** In the order they stand on the wheel, clockwise from the top. */
export const RHYTHMS: Rhythm[] = [
  { id: 'herz', name: 'Herzschlag', shape: 'cookie4', loop: 940, beats: beats([0, 0.95], [190, 0.5]) },
  { id: 'regen', name: 'Regen', shape: 'circle', loop: 2300, beats: beats([0, 0.2], [130, 0.12], [210, 0.34], [390, 0.15], [470, 0.22], [560, 0.12], [720, 0.42], [810, 0.14], [960, 0.24], [1040, 0.13], [1190, 0.18], [1260, 0.36], [1420, 0.12], [1500, 0.26], [1660, 0.14], [1730, 0.2], [1880, 0.46], [1990, 0.13], [2120, 0.22]) },
  { id: 'galopp', name: 'Galopp', shape: 'cookie7', loop: 520, beats: beats([0, 0.55], [125, 0.4], [250, 0.9]) },
  { id: 'feuerwerk', name: 'Feuerwerk', shape: 'burst', loop: 2500, beats: beats(...Array.from({ length: 9 }, (_, n): [number, number] => [n * 75, 0.1 + n * 0.022]), [880, 1], [990, 0.55], [1060, 0.3], [1120, 0.42], [1200, 0.24], [1260, 0.33], [1350, 0.2], [1420, 0.27], [1520, 0.15], [1620, 0.2], [1760, 0.12], [1900, 0.1]) },
  { id: 'zug', name: 'Dampflok', shape: 'squircle', loop: 1120, beats: beats([0, 0.95], [140, 0.3], [280, 0.6], [420, 0.3], [560, 0.75], [700, 0.3], [840, 0.6], [980, 0.3]) },
  { id: 'ball', name: 'Hüpfball', shape: 'cookie9', loop: 2450, beats: beats(...bounces) },
  { id: 'wirbel', name: 'Trommelwirbel', shape: 'clover', loop: 2300, beats: beats(...roll, [1620, 1]) },
  { id: 'tippen', name: 'Schreibmaschine', shape: 'cookie5', loop: 2100, beats: beats([0, 0.4], [110, 0.34], [250, 0.42], [340, 0.36], [520, 0.44], [640, 0.34], [730, 0.4], [900, 0.36], [1000, 0.42], [1090, 0.34], [1260, 0.4], [1500, 0.2], [1540, 0.2], [1580, 0.2], [1700, 0.95]) },
]
