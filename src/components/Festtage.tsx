/**
 * The Festtage on the page (new in 1.3.18), in three places that each have their own room:
 *
 *  - `FestTop`: the garland under the header, across the whole width (`fest/Frieze.tsx`),
 *  - `FestBottom`: a small scene standing on the footer's rule (`fest/Ground.tsx`),
 *  - `Festtage`: what drifts over the page (`fest/Weather.tsx`).
 *
 * Garland and scene are part of the page and never lie over it. A device that asks for less motion gets both, still,
 * and nothing that drifts. Which day it is and what was chosen: `lib/festtage.ts`; where everything stands: `lib/festScene.ts`.
 */
import { activeFesttag, useFesttage, type FesttagId } from '../lib/festtage'
import { lessMotion } from '../lib/snow'
import { FestFrieze } from './fest/Frieze'
import { FestGround } from './fest/Ground'
import { FestWeather } from './fest/Weather'

const useActive = (): FesttagId | null => activeFesttag(useFesttage((state) => state.choices))

export function FestTop() {
  const id = useActive()
  return id ? <FestFrieze key={id} id={id} moving={!lessMotion()} /> : null
}

export function FestBottom() {
  const id = useActive()
  return id ? <FestGround key={id} id={id} moving={!lessMotion()} /> : null
}

export function Festtage() {
  const id = useActive()
  return id && !lessMotion() ? <FestWeather key={id} id={id} /> : null
}
