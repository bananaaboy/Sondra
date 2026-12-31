/** Plays a rhythm: one timer per knock, begun again after each round (1.3.18). Stops with the component. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { padOf, type Beat } from '../../lib/rhythms'

export interface Playable {
  id: string
  loop: number
  beats: Beat[]
}

export function useRhythm(onBeat: (beat: Beat, pad: number) => void) {
  const [playing, setPlaying] = useState<string | null>(null)
  const timers = useRef<number[]>([])
  const heard = useRef(onBeat)
  heard.current = onBeat

  const stop = useCallback(() => {
    for (const timer of timers.current) window.clearTimeout(timer)
    timers.current = []
    setPlaying(null)
  }, [])

  const play = useCallback(
    (rhythm: Playable, rounds = Infinity) => {
      stop()
      if (!rhythm.beats.length) return
      setPlaying(rhythm.id)
      const began = performance.now()
      const round = (n: number) => {
        // Reckoned from the first moment, so that late timers do not add up.
        const wait = (at: number) => Math.max(0, began + n * rhythm.loop + at - performance.now())
        timers.current = rhythm.beats.map((beat) => window.setTimeout(() => heard.current(beat, beat.pad ?? padOf(beat.power)), wait(beat.at)))
        timers.current.push(window.setTimeout(() => (n + 1 < rounds ? round(n + 1) : stop()), wait(rhythm.loop)))
      }
      round(0)
    },
    [stop],
  )

  // Nobody feels a phone that lies there with another page on it.
  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === 'hidden') stop()
    }
    document.addEventListener('visibilitychange', hidden)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      for (const timer of timers.current) window.clearTimeout(timer)
    }
  }, [stop])

  return { playing, play, stop }
}
