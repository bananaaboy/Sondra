/**
 * The box of shapes (1.3.18): they fall in, look around, and every knock is felt as hard as it was. Drag and throw them,
 * tap one and it jumps in another shape, tap beside them and everything flies off; tilt or shake the phone and they
 * go where „down“ is. The movement is `lib/pit.ts`; here it is only drawn — one `transform` per shape and frame, no
 * React in between — and the clock stops as soon as everything lies still or nobody can see it.
 */
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { blowPit, fillPit, pitRests, shakePit, stepPit, type Body } from '../../lib/pit'
import { shapePath, type ShapeName } from '../../lib/shapes'
import type { BurstHandle } from './Burst'

export interface PitHandle {
  shake: () => void
  turnOver: () => void
}

const DOWN = 1900
/** What a metre per second squared of the sensor is worth in the box. */
const PER_MS2 = DOWN / 9.81
const WAY: ShapeName[] = ['squircle', 'cookie9', 'flower', 'cookie4', 'burst', 'clover', 'cookie7', 'gem', 'cookie5']
const TINTS = [
  { skin: 'bg-ink', eye: 'bg-on-ink' },
  { skin: 'bg-panel-strong', eye: 'bg-ink' },
  { skin: 'bg-[color-mix(in_oklab,var(--color-ink)_58%,var(--color-panel-mid))]', eye: 'bg-canvas' },
  { skin: 'bg-canvas', eye: 'bg-ink' },
]

interface Grip {
  index: number
  dx: number
  dy: number
  from: { x: number; y: number }
  at: number
  moved: boolean
}

export const ShapePit = forwardRef<PitHandle, { feel: (power: number) => void; burst: () => BurstHandle | null; onSensor: () => void }>(function ShapePit({ feel, burst, onSensor }, handle) {
  const stage = useRef<HTMLDivElement>(null)
  const nodes = useRef<(HTMLSpanElement | null)[]>([])
  const skins = useRef<(HTMLSpanElement | null)[]>([])
  const eyes = useRef<(HTMLSpanElement | null)[]>([])
  const [bodies, setBodies] = useState<Body[]>([])
  const world = useRef({ bodies: [] as Body[], box: { width: 0, height: 0 }, gravity: { x: 0, y: DOWN }, over: 1, frame: 0, last: 0, still: 0, seen: true, turned: [] as number[], grips: new Map<number, Grip>() })
  const tell = useRef({ feel, burst, onSensor })
  tell.current = { feel, burst, onSensor }

  const morph = (index: number) => {
    const skin = skins.current[index]
    const now = performance.now()
    if (!skin || now - (world.current.turned[index] ?? 0) < 380) return
    world.current.turned[index] = now
    const step = Number(skin.dataset.step ?? index) + 1
    skin.dataset.step = String(step)
    skin.style.clipPath = shapePath(WAY[step % WAY.length])
  }

  const draw = () => {
    world.current.bodies.forEach((body, index) => {
      const node = nodes.current[index]
      if (!node) return
      node.style.transform = `translate3d(${(body.x - body.r).toFixed(1)}px, ${(body.y - body.r).toFixed(1)}px, 0) rotate(${body.angle.toFixed(3)}rad)`
      const eye = eyes.current[index]
      if (!eye) return
      // They look where they are going; the turn of the body is taken out again.
      const reach = body.r * 0.16
      const speed = Math.hypot(body.vx, body.vy)
      const pull = speed < 20 ? 0 : (Math.min(1, speed / 500) * reach) / speed
      const cos = Math.cos(-body.angle)
      const sin = Math.sin(-body.angle)
      eye.style.transform = `translate(${((body.vx * cos - body.vy * sin) * pull).toFixed(1)}px, ${((body.vx * sin + body.vy * cos) * pull).toFixed(1)}px)`
    })
  }

  const tick = (time: number) => {
    const it = world.current
    it.frame = 0
    const dt = Math.min(0.04, Math.max(0.001, (time - it.last) / 1000))
    it.last = time
    const hits = stepPit(it.bodies, it.box, { x: it.gravity.x * it.over, y: it.gravity.y * it.over }, dt)
    if (hits.length) tell.current.feel(hits[0].power)
    for (const hit of hits.slice(0, 3)) {
      if (hit.power > 0.3) tell.current.burst()?.ring(hit.x, hit.y, hit.power)
      for (const index of [hit.a, hit.b]) {
        if (index === undefined || hit.power < 0.28) continue
        const skin = skins.current[index]
        // Squeezed and springing back, as hard as the knock; a hard one shuts the eyes and changes the shape.
        skin?.animate?.([{ scale: 1 - 0.24 * hit.power }, { scale: 1 + 0.1 * hit.power, offset: 0.45 }, { scale: 1 }], { duration: 320, easing: 'ease-out' })
        if (hit.power > 0.5) eyes.current[index]?.animate?.([{ scale: '1 0.12' }, { scale: '1 0.12', offset: 0.6 }, { scale: '1 1' }], { duration: 340 })
        if (hit.power > 0.66) morph(index)
      }
    }
    draw()
    it.still = pitRests(it.bodies) ? it.still + 1 : 0
    if (it.seen && it.still < 24) it.frame = requestAnimationFrame(tick)
  }
  const wake = () => {
    const it = world.current
    it.still = 0
    if (it.frame || !it.seen) return
    it.last = performance.now()
    it.frame = requestAnimationFrame(tick)
  }

  useImperativeHandle(handle, () => ({
    shake() {
      shakePit(world.current.bodies)
      tell.current.feel(0.8)
      wake()
    },
    turnOver() {
      world.current.over *= -1
      tell.current.feel(0.5)
      wake()
    },
  }))

  // As wide as the page lets it be; a new size keeps the shapes, the walls push them in.
  useLayoutEffect(() => {
    const node = stage.current
    if (!node) return undefined
    const it = world.current
    const measure = () => {
      it.box = { width: node.clientWidth, height: node.clientHeight }
      if (!it.box.width) return
      if (!it.bodies.length) {
        it.bodies = fillPit(it.box)
        setBodies(it.bodies)
      }
      wake()
    }
    measure()
    const size = new ResizeObserver(measure)
    size.observe(node)
    const eye = new IntersectionObserver((entries) => {
      it.seen = entries.at(-1)?.isIntersecting ?? true
      if (it.seen) wake()
    })
    eye.observe(node)
    return () => {
      size.disconnect()
      eye.disconnect()
      cancelAnimationFrame(it.frame)
      it.frame = 0
    }
  }, [])
  useLayoutEffect(draw, [bodies])

  // „Down“ is where the phone says it is. Computers have no such sensor, or send empty readings.
  useEffect(() => {
    let told = false
    const moved = (event: DeviceMotionEvent) => {
      const it = world.current
      const pull = event.accelerationIncludingGravity
      if (!it.seen || typeof pull?.x !== 'number' || typeof pull.y !== 'number') return
      if (!told) {
        told = true
        tell.current.onSensor()
      }
      // The sensor's x points to the right edge and its y to the top edge, and it reads what holds the phone up.
      const x = -pull.x
      const y = pull.y
      const turn = ((window.screen?.orientation?.angle ?? 0) * Math.PI) / 180
      const gx = x * Math.cos(turn) + y * Math.sin(turn)
      let gy = -x * Math.sin(turn) + y * Math.cos(turn)
      // Flat on the table there is no „down“ in the picture: a little of it stays, else they would hang in the air.
      const lying = Math.hypot(gx, gy)
      if (lying < 3) gy += 3 - lying
      const next = { x: gx * PER_MS2, y: gy * PER_MS2 }
      const changed = Math.hypot(next.x - it.gravity.x, next.y - it.gravity.y)
      if (it.frame || changed > 0.7 * PER_MS2) it.gravity = next
      if (changed > 0.7 * PER_MS2) wake()
    }
    window.addEventListener('devicemotion', moved)
    return () => window.removeEventListener('devicemotion', moved)
  }, [])

  const placeOf = (event: PointerEvent) => {
    const box = stage.current?.getBoundingClientRect()
    return { x: event.clientX - (box?.left ?? 0), y: event.clientY - (box?.top ?? 0) }
  }
  const down = (event: PointerEvent<HTMLDivElement>) => {
    const it = world.current
    const at = placeOf(event)
    event.currentTarget.setPointerCapture?.(event.pointerId)
    const near = it.bodies
      .map((body, index) => ({ index, far: Math.hypot(body.x - at.x, body.y - at.y) - body.r }))
      .filter((one) => one.far < 10)
      .sort((a, b) => a.far - b.far)[0]
    if (!near) {
      blowPit(it.bodies, at)
      tell.current.feel(0.85)
      tell.current.burst()?.ring(at.x, at.y, 1)
      tell.current.burst()?.crumbs(at.x, at.y, 7, 70)
      wake()
      return
    }
    const body = it.bodies[near.index]
    it.grips.set(event.pointerId, { index: near.index, dx: body.x - at.x, dy: body.y - at.y, from: at, at: event.timeStamp, moved: false })
    body.hold = { x: body.x, y: body.y }
    tell.current.feel(0.25)
    wake()
  }
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const grip = world.current.grips.get(event.pointerId)
    if (!grip) return
    const at = placeOf(event)
    if (Math.hypot(at.x - grip.from.x, at.y - grip.from.y) > 8) grip.moved = true
    world.current.bodies[grip.index].hold = { x: at.x + grip.dx, y: at.y + grip.dy }
    wake()
  }
  const up = (event: PointerEvent<HTMLDivElement>) => {
    const grip = world.current.grips.get(event.pointerId)
    if (!grip) return
    world.current.grips.delete(event.pointerId)
    const body = world.current.bodies[grip.index]
    body.hold = null
    if (!grip.moved && event.timeStamp - grip.at < 260) {
      // Only tapped: it jumps, and comes down as something else.
      body.vy -= 760 * world.current.over
      body.vx += (Math.random() - 0.5) * 260
      body.spin += (Math.random() - 0.5) * 14
      morph(grip.index)
      tell.current.feel(0.55)
    }
    wake()
  }

  return (
    <div ref={stage} data-pit className="absolute inset-0 cursor-grab touch-none select-none active:cursor-grabbing" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onContextMenu={(event) => event.preventDefault()}>
      {bodies.map((body, index) => {
        const tint = TINTS[index % TINTS.length]
        const dot = Math.max(4, body.r * 0.17)
        return (
          <span key={index} ref={(node) => void (nodes.current[index] = node)} data-pit-body className="pointer-events-none absolute top-0 left-0 will-change-transform" style={{ width: body.r * 2, height: body.r * 2 }}>
            <span ref={(node) => void (skins.current[index] = node)} data-step={index} className={`shape-morph absolute inset-0 grid place-items-center ${tint.skin}`} style={{ clipPath: shapePath(WAY[index % WAY.length]) }}>
              <span ref={(node) => void (eyes.current[index] = node)} className="flex" style={{ gap: body.r * 0.3 }}>
                {[0, 1].map((n) => (
                  <span key={n} className={`rounded-pill ${tint.eye}`} style={{ width: dot, height: dot * 1.35 }} />
                ))}
              </span>
            </span>
          </span>
        )
      })}
    </div>
  )
})
