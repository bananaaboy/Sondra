/**
 * The wheel (1.3.18): pushed with the finger or the button in its middle, it clicks past every field, slows, falls into
 * one — and plays what stands there. While it is held it turns with the hand and clicks all the same. How it runs is
 * `lib/wheel.ts`; the whole disc is one layer that only turns.
 */
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { calm } from '../../lib/motion'
import { RHYTHMS } from '../../lib/rhythms'
import { shapePath } from '../../lib/shapes'
import { FIELD, FIELDS, fieldAt, spinWheel, stepWheel, type Wheel } from '../../lib/wheel'
import type { BurstHandle } from './Burst'
import { RHYTHM_SIGNS, Sign } from './glyphs'
import { useRhythm } from './useRhythm'

/** The disc: round, with a soft bump behind each field. More points than `lib/shapes.ts` has, for it turns large and never changes. */
const DISC = `polygon(${Array.from({ length: 192 }, (_, n) => {
  const angle = (n / 192) * 2 * Math.PI
  const r = (1 + 0.045 * Math.cos(FIELDS * angle)) / 1.045
  return `${(50 + 50 * r * Math.sin(angle)).toFixed(2)}% ${(50 - 50 * r * Math.cos(angle)).toFixed(2)}%`
}).join(', ')})`

export function LuckyWheel({ feel, done, burst, onSaid }: { feel: (power: number) => void; done: () => void; burst: () => BurstHandle | null; onSaid: (text: string) => void }) {
  const stage = useRef<HTMLDivElement>(null)
  const disc = useRef<HTMLDivElement>(null)
  const flap = useRef<HTMLSpanElement>(null)
  const hub = useRef<HTMLSpanElement>(null)
  const [won, setWon] = useState<number | null>(null)
  const it = useRef({ wheel: { angle: 0, speed: 0, resting: true } as Wheel, frame: 0, last: 0, spun: false, grip: null as null | { turn: number; way: { at: number; angle: number }[] } })
  const tell = useRef({ feel, done, burst, onSaid })
  tell.current = { feel, done, burst, onSaid }
  const { play, stop } = useRhythm((beat) => {
    tell.current.feel(beat.power)
    hub.current?.animate?.([{ scale: 1 + 0.26 * beat.power }, { scale: 1 }], { duration: 260, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' })
    const box = stage.current
    if (box && beat.power > 0.4) tell.current.burst()?.ring(box.clientWidth / 2, box.clientHeight / 2, beat.power)
  })

  const draw = () => {
    if (disc.current) disc.current.style.transform = `rotate(${it.current.wheel.angle.toFixed(4)}rad)`
  }
  /** A peg went by: the pointer is pushed aside and springs back. */
  const peg = (direction: number, speed: number) => {
    tell.current.feel(Math.min(0.7, 0.24 + Math.abs(speed) * 0.02))
    flap.current?.animate?.([{ rotate: `${direction > 0 ? 24 : -24}deg` }, { rotate: '0deg' }], { duration: Math.max(70, Math.min(240, 900 / (Math.abs(speed) + 2))), easing: 'cubic-bezier(0.3, 1.5, 0.5, 1)' })
  }
  const landed = () => {
    const field = fieldAt(it.current.wheel.angle)
    if (!it.current.spun) return
    it.current.spun = false
    setWon(field)
    tell.current.done()
    tell.current.onSaid(`${RHYTHMS[field].name} — das Handy spielt es vor.`)
    const box = stage.current
    if (box) tell.current.burst()?.crumbs(box.clientWidth / 2, box.clientHeight / 2, 22, Math.min(box.clientWidth, box.clientHeight) * 0.46)
    window.setTimeout(() => {
      if (!it.current.spun && it.current.wheel.resting && stage.current) play(RHYTHMS[field], RHYTHMS[field].loop < 1200 ? 4 : 2)
    }, 620)
  }
  const tick = (time: number) => {
    const state = it.current
    state.frame = 0
    const dt = Math.min(0.04, Math.max(0.001, (time - state.last) / 1000))
    state.last = time
    const { ticks, landed: lies } = stepWheel(state.wheel, dt)
    if (ticks) peg(state.wheel.speed, state.wheel.speed)
    draw()
    if (lies) landed()
    else if (!state.wheel.resting) state.frame = requestAnimationFrame(tick)
  }
  const run = () => {
    if (it.current.frame) return
    it.current.last = performance.now()
    it.current.frame = requestAnimationFrame(tick)
  }
  const spin = (speed = 13 + Math.random() * 8) => {
    stop()
    setWon(null)
    it.current.spun = true
    tell.current.feel(0.6)
    if (calm()) {
      it.current.wheel = { angle: Math.floor(Math.random() * FIELDS) * FIELD, speed: 0, resting: true }
      draw()
      landed()
      return
    }
    spinWheel(it.current.wheel, speed)
    run()
  }
  useEffect(() => () => cancelAnimationFrame(it.current.frame), [])
  // Scrolled out of sight, it falls silent (and a wheel nobody sees wins nothing).
  useEffect(() => {
    const node = stage.current
    if (!node) return undefined
    const eye = new IntersectionObserver((entries) => {
      if (entries.at(-1)?.isIntersecting !== false) return
      stop()
      it.current.spun = false
    })
    eye.observe(node)
    return () => eye.disconnect()
  }, [stop])

  const angleOf = (event: PointerEvent) => {
    const box = disc.current?.parentElement?.getBoundingClientRect()
    return box ? Math.atan2(event.clientY - box.top - box.height / 2, event.clientX - box.left - box.width / 2) : 0
  }
  const down = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture?.(event.pointerId)
    stop()
    const state = it.current
    cancelAnimationFrame(state.frame)
    state.frame = 0
    state.spun = false
    state.wheel.speed = 0
    state.wheel.resting = true
    const angle = angleOf(event)
    state.grip = { turn: angle, way: [{ at: event.timeStamp, angle: state.wheel.angle }] }
  }
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const { grip, wheel } = it.current
    if (!grip) return
    const angle = angleOf(event)
    let by = angle - grip.turn
    if (by > Math.PI) by -= 2 * Math.PI
    if (by < -Math.PI) by += 2 * Math.PI
    grip.turn = angle
    const before = Math.floor(wheel.angle / FIELD + 0.5)
    wheel.angle += by
    if (Math.floor(wheel.angle / FIELD + 0.5) !== before) peg(by, 4)
    grip.way.push({ at: event.timeStamp, angle: wheel.angle })
    grip.way = grip.way.filter((one) => event.timeStamp - one.at < 90)
    draw()
  }
  const up = (event: PointerEvent<HTMLDivElement>) => {
    const { grip, wheel } = it.current
    if (!grip) return
    it.current.grip = null
    const first = grip.way.find((one) => event.timeStamp - one.at < 120)
    const speed = first && event.timeStamp > first.at ? ((wheel.angle - first.angle) / (event.timeStamp - first.at)) * 1000 : 0
    if (Math.abs(speed) > 2.4) spin(speed * 1.25)
    else {
      spinWheel(wheel, speed)
      run()
    }
  }

  return (
    <div ref={stage} data-wheel className="absolute inset-0 grid touch-none select-none place-items-center [container-type:size]">
      <div className="relative mt-[14px] size-[min(100cqw-24px,100cqh-42px)]">
        <div className="absolute inset-0 cursor-grab active:cursor-grabbing" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <div ref={disc} className="absolute inset-0 will-change-transform">
            <span className="absolute inset-0 bg-panel-strong" style={{ clipPath: DISC }} />
            {RHYTHMS.map((rhythm, index) => {
              const chosen = won === index
              return (
                <span key={rhythm.id} className="absolute inset-0" style={{ transform: `rotate(${index * 45}deg)` }}>
                  <span className="absolute left-1/2 grid aspect-square w-[19%] -translate-x-1/2 place-items-center" style={{ top: '6.5%' }}>
                    <span className={`shape-morph absolute inset-0 ${chosen ? 'scale-[1.16] bg-ink' : index % 2 ? 'bg-panel-soft' : 'bg-canvas'}`} style={{ clipPath: shapePath(chosen ? 'burst' : rhythm.shape) }} />
                    <Sign className={`relative size-[46%] transition-colors ${chosen ? 'text-on-ink' : 'text-ink'}`}>{RHYTHM_SIGNS[rhythm.id]}</Sign>
                  </span>
                  {/* The peg between this field and the next. */}
                  <span className="absolute inset-0" style={{ transform: 'rotate(22.5deg)' }}>
                    <span className="absolute left-1/2 size-[2.6%] -translate-x-1/2 rounded-pill bg-ink" style={{ top: '7.5%' }} />
                  </span>
                </span>
              )
            })}
          </div>
        </div>
        <button type="button" aria-label="Rad drehen" data-wheel-spin onClick={() => spin()} className="group absolute top-1/2 left-1/2 grid aspect-square w-[31%] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-pill">
          <span ref={hub} className="absolute inset-0 grid place-items-center">
            <span className="shape-morph absolute inset-0 bg-ink group-hover:rotate-12 group-active:scale-90" style={{ clipPath: shapePath(won === null ? 'cookie9' : RHYTHMS[won].shape) }} />
            {won === null ? <span className="relative text-small font-semibold text-on-ink">Drehen</span> : <Sign className="relative size-[42%] text-on-ink">{RHYTHM_SIGNS[RHYTHMS[won].id]}</Sign>}
          </span>
        </button>
        <span ref={flap} aria-hidden className="absolute -top-[14px] left-1/2 -ml-[11px] h-[30px] w-[22px] origin-[50%_20%] bg-ink" style={{ clipPath: 'polygon(50% 100%, 4% 34%, 0% 18%, 12% 4%, 30% 0%, 70% 0%, 88% 4%, 100% 18%, 96% 34%)' }} />
      </div>
    </div>
  )
}
