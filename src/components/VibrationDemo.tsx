/**
 * „Vibration ausprobieren“ (1.3.1, neu in 1.3.3: „der Vibrationstest ist sehr sehr schlecht … die Animation ist broken
 * und zu simple … es soll satisfying und gut sein“). Four short scenes, each its own little stage, and two things to
 * try by hand:
 *
 * - Hüpfen: a ball falls and bounces three times — shadow, dust and a ripple on the floor at every landing, a tap
 *   each time, softer, the last a tick.
 * - Drehen: a dial turns through six notches — each notch lights with a tick, at the end the centre switches on.
 * - Einrasten: a ring fills while the shape is held (a long press), then it snaps in and bursts („geschafft“).
 * - Daneben: a shape runs into a slot that does not fit, bumps, shakes („falsch“) and slides back.
 * - Selbst ausprobieren: a knob with twelve detents (a tick at each, by finger, mouse or arrow keys) and a button to
 *   hold until it fills (let go too early and it says so).
 *
 * One clock for motion and buzz: every movement is a Web Animation started in the same frame as the timers of the
 * buzzes, and a playhead under the stage runs on that clock across the marks of the buzzes. What 1.3.1 got wrong: the
 * dial turned around the foot of the shape (it swung instead of turning), the ripple was shifted twice (Tailwind's
 * `translate` plus the keyframe's), and a scene kept its last frame into the next. Less motion asked: shapes change
 * without moving, the buzzes stay.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { haptic, type HapticKind } from '../lib/haptics'
import { shapePath, type ShapeName } from '../lib/shapes'
import { lessMotion } from '../lib/snow'

type SceneId = 'huepfen' | 'drehen' | 'einrasten' | 'daneben'

interface Beat {
  /** When, as a share of the scene. */
  at: number
  buzz: HapticKind
}

interface Scene {
  id: SceneId
  label: string
  /** What the scene shows, said for a screen reader and under the stage. */
  says: string
  ms: number
  beats: Beat[]
}

export const SCENES: Scene[] = [
  {
    id: 'huepfen',
    label: 'Hüpfen',
    says: 'Ein Ball fällt und springt auf — bei jeder Landung ein Antippen, jedes leiser, das letzte ein Klicken.',
    ms: 1500,
    beats: [
      { at: 0.32, buzz: 'tap' },
      { at: 0.66, buzz: 'tap' },
      { at: 0.86, buzz: 'tick' },
    ],
  },
  {
    id: 'drehen',
    label: 'Drehen',
    says: 'Ein Rad rastet in sechs Stufen ein — bei jeder ein Klicken, am Ende schaltet es ein.',
    ms: 1300,
    beats: [...[1, 2, 3, 4, 5, 6].map((step) => ({ at: step / 7.4, buzz: 'tick' as HapticKind })), { at: 0.93, buzz: 'toggle-on' }],
  },
  {
    id: 'einrasten',
    label: 'Einrasten',
    says: 'Gedrückt gehalten füllt sich der Ring, dann rastet die Form ein — ein langes Drücken, dann „geschafft“.',
    ms: 1400,
    beats: [
      { at: 0.08, buzz: 'long' },
      { at: 0.66, buzz: 'success' },
    ],
  },
  {
    id: 'daneben',
    label: 'Daneben',
    says: 'Eine Form will in eine Lücke, die nicht passt — sie stösst an, schüttelt sich, und das Handy sagt „falsch“.',
    ms: 1500,
    beats: [
      { at: 0.3, buzz: 'tap' },
      { at: 0.4, buzz: 'error' },
    ],
  },
]

const LANDINGS = [0.32, 0.66, 0.86]
const BURST = 10
const RING = 2 * Math.PI * 58

/** A shape on its own span: the clip morphs, the span moves (the focus ring and transforms never fight the clip). */
function Shape({ name, filled, className = '', style }: { name: ShapeName; filled: boolean; className?: string; style?: CSSProperties }) {
  return (
    <span className={`shape-morph absolute inset-0 ${filled ? 'bg-ink' : 'bg-panel-mid'} ${className}`} style={{ clipPath: shapePath(name), ...style }} />
  )
}

/** A centred box of `size` px, placed by `left`/`top` and negative margins — never by `translate`, which the
 *  animations own. */
const centred = (size: number, x = '50%', y = '50%'): CSSProperties => ({ position: 'absolute', width: size, height: size, left: x, top: y, marginLeft: -size / 2, marginTop: -size / 2 })

export function VibrationDemo({ enabled }: { enabled: boolean }) {
  const [shown, setShown] = useState<SceneId>('huepfen')
  const [playing, setPlaying] = useState<SceneId | null>(null)
  const [run, setRun] = useState(0)
  const [fired, setFired] = useState(0)
  const [shape, setShape] = useState<ShapeName>('circle')
  const [filled, setFilled] = useState(true)
  const [lit, setLit] = useState(0)
  const timers = useRef<number[]>([])
  const anims = useRef<Animation[]>([])
  const el = useRef<Record<string, HTMLElement | SVGElement | null>>({})
  const ref = (key: string) => (node: HTMLElement | SVGElement | null) => {
    el.current[key] = node
  }

  const stop = () => {
    for (const timer of timers.current) window.clearTimeout(timer)
    timers.current = []
    for (const animation of anims.current) animation.cancel()
    anims.current = []
  }
  useEffect(() => stop, [])

  const play = (scene: Scene) => {
    stop()
    setShown(scene.id)
    setPlaying(scene.id)
    setFired(0)
    setLit(0)
    setShape(scene.id === 'huepfen' ? 'circle' : scene.id === 'drehen' ? 'cookie4' : scene.id === 'einrasten' ? 'squircle' : 'gem')
    setFilled(scene.id !== 'drehen')
    setRun((value) => value + 1)
  }

  // Started after the stage of the scene is drawn, in one frame: the motion and the buzzes share this moment.
  useLayoutEffect(() => {
    if (!run || !playing) return
    const scene = SCENES.find((item) => item.id === playing)
    if (!scene) return
    const ms = scene.ms
    const still = lessMotion()
    const go = (key: string, frames: Keyframe[], options: KeyframeAnimationOptions = {}) => {
      const node = el.current[key]
      if (still || !node || typeof node.animate !== 'function') return
      anims.current.push(node.animate(frames, { duration: ms, fill: 'both', ...options }))
    }
    go('head', [{ left: '0%' }, { left: '100%' }], { easing: 'linear' })

    if (scene.id === 'huepfen') {
      const up = 'cubic-bezier(0, 0.55, 0.45, 1)'
      const down = 'cubic-bezier(0.55, 0, 1, 0.45)'
      go('ball', [
        { offset: 0, transform: 'translateY(-104px) scale(0.94, 1.06)', easing: down },
        { offset: 0.3, transform: 'translateY(0) scale(0.92, 1.08)' },
        { offset: 0.32, transform: 'translateY(0) scale(1.28, 0.72)', easing: up },
        { offset: 0.36, transform: 'translateY(-8px) scale(0.92, 1.08)', easing: up },
        { offset: 0.5, transform: 'translateY(-50px) scale(1, 1)', easing: down },
        { offset: 0.64, transform: 'translateY(0) scale(0.96, 1.04)' },
        { offset: 0.66, transform: 'translateY(0) scale(1.18, 0.82)', easing: up },
        { offset: 0.76, transform: 'translateY(-18px) scale(1, 1)', easing: down },
        { offset: 0.85, transform: 'translateY(0) scale(1, 1)' },
        { offset: 0.86, transform: 'translateY(0) scale(1.08, 0.92)', easing: 'cubic-bezier(0.2, 1.4, 0.4, 1)' },
        { offset: 1, transform: 'translateY(0) scale(1, 1)' },
      ])
      go('shadow', [
        { offset: 0, transform: 'scale(0.4)', opacity: 0.08, easing: down },
        { offset: 0.32, transform: 'scale(1.15)', opacity: 0.32, easing: up },
        { offset: 0.5, transform: 'scale(0.7)', opacity: 0.16, easing: down },
        { offset: 0.66, transform: 'scale(1.08)', opacity: 0.3, easing: up },
        { offset: 0.76, transform: 'scale(0.9)', opacity: 0.22, easing: down },
        { offset: 0.86, transform: 'scale(1)', opacity: 0.28 },
        { offset: 1, transform: 'scale(1)', opacity: 0.26 },
      ])
      LANDINGS.forEach((at, index) => {
        const strength = 1 - index * 0.3
        go(`ripple${index}`, [
          { transform: 'scale(0.4)', opacity: 0.55 * strength },
          { transform: `scale(${1.6 + strength})`, opacity: 0 },
        ], { duration: 560, delay: at * ms, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' })
        if (index < 2)
          for (const side of [-1, 1])
            for (const n of [0, 1])
              go(`dust${index}${side}${n}`, [
                { transform: 'translate(0, 0) scale(1)', opacity: 0.7 * strength },
                { transform: `translate(${side * (26 + n * 16) * strength}px, ${-(10 + n * 12) * strength}px) scale(0.3)`, opacity: 0 },
              ], { duration: 460, delay: at * ms, easing: 'cubic-bezier(0.1, 0.8, 0.3, 1)' })
      })
    }

    if (scene.id === 'drehen') {
      const frames: Keyframe[] = [{ offset: 0, transform: 'rotate(0deg)' }]
      for (let step = 1; step <= 6; step += 1) {
        const at = step / 7.4
        frames.push({ offset: at - 0.035, transform: `rotate(${(step - 1) * 30 + 6}deg)`, easing: 'cubic-bezier(0.3, 0, 0.6, 1)' })
        frames.push({ offset: at, transform: `rotate(${step * 30 + 4}deg)`, easing: 'cubic-bezier(0.2, 1.6, 0.4, 1)' })
        frames.push({ offset: Math.min(at + 0.04, 0.92), transform: `rotate(${step * 30}deg)` })
      }
      frames.push({ offset: 1, transform: 'rotate(180deg)' })
      go('knob', frames)
      go('dial', [
        { offset: 0, transform: 'scale(1)' },
        { offset: 0.92, transform: 'scale(1)', easing: 'cubic-bezier(0.2, 1.5, 0.4, 1)' },
        { offset: 0.96, transform: 'scale(1.06)' },
        { offset: 1, transform: 'scale(1)' },
      ])
      go('dialRing', [{ transform: 'scale(0.9)', opacity: 0.5 }, { transform: 'scale(1.5)', opacity: 0 }], { duration: 620, delay: 0.93 * ms, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' })
    }

    if (scene.id === 'einrasten') {
      go('fill', [
        { offset: 0, strokeDashoffset: RING },
        { offset: 0.08, strokeDashoffset: RING, easing: 'cubic-bezier(0.4, 0, 0.9, 0.6)' },
        { offset: 0.64, strokeDashoffset: 0 },
        { offset: 1, strokeDashoffset: 0 },
      ])
      // Held: it grows and trembles a little; then it snaps in.
      const tremble: Keyframe[] = [{ offset: 0, transform: 'scale(0.7) rotate(0deg)' }]
      for (let n = 1; n <= 9; n += 1) tremble.push({ offset: 0.08 + (n / 9) * 0.54, transform: `scale(${0.7 + (n / 9) * 0.18}) rotate(${n % 2 ? -2.5 - n * 0.4 : 2.5 + n * 0.4}deg)` })
      tremble.push({ offset: 0.66, transform: 'scale(1.26) rotate(0deg)', easing: 'cubic-bezier(0.2, 1.5, 0.4, 1)' })
      tremble.push({ offset: 0.8, transform: 'scale(0.96) rotate(0deg)' }, { offset: 1, transform: 'scale(1) rotate(0deg)' })
      go('core', tremble)
      go('flash', [{ transform: 'scale(0.8)', opacity: 0.6 }, { transform: 'scale(1.7)', opacity: 0 }], { duration: 600, delay: 0.66 * ms, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' })
      for (let n = 0; n < BURST; n += 1) {
        const angle = (n / BURST) * Math.PI * 2
        const far = n % 2 ? 84 : 70
        go(`spark${n}`, [
          { transform: 'translate(0, 0) scale(1)', opacity: 1 },
          { transform: `translate(${Math.cos(angle) * far}px, ${Math.sin(angle) * far}px) scale(0.2)`, opacity: 0 },
        ], { duration: 640, delay: 0.66 * ms, easing: 'cubic-bezier(0.1, 0.8, 0.3, 1)' })
      }
    }

    if (scene.id === 'daneben') {
      go('mover', [
        { offset: 0, transform: 'translateX(-70px)', easing: 'cubic-bezier(0.5, 0, 1, 0.7)' },
        { offset: 0.3, transform: 'translateX(14px)' },
        { offset: 0.34, transform: 'translateX(4px)' },
        { offset: 0.4, transform: 'translateX(10px) rotate(-8deg)' },
        { offset: 0.46, transform: 'translateX(-2px) rotate(8deg)' },
        { offset: 0.52, transform: 'translateX(8px) rotate(-6deg)' },
        { offset: 0.58, transform: 'translateX(0) rotate(4deg)' },
        { offset: 0.64, transform: 'translateX(4px) rotate(0deg)', easing: 'cubic-bezier(0.3, 0, 0.2, 1)' },
        { offset: 1, transform: 'translateX(-70px)' },
      ])
      go('slot', [
        { offset: 0, transform: 'translateX(0)' },
        { offset: 0.3, transform: 'translateX(0)' },
        { offset: 0.34, transform: 'translateX(5px)' },
        { offset: 0.42, transform: 'translateX(-2px)' },
        { offset: 0.5, transform: 'translateX(0)' },
        { offset: 1, transform: 'translateX(0)' },
      ])
      go('bump', [{ transform: 'scale(0.6)', opacity: 0.6 }, { transform: 'scale(1.8)', opacity: 0 }], { duration: 480, delay: 0.3 * ms, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' })
    }

    // The buzzes, and what changes with them.
    scene.beats.forEach((beat, index) => {
      timers.current.push(
        window.setTimeout(() => {
          haptic(beat.buzz)
          setFired(index + 1)
          if (scene.id === 'huepfen') setShape(index === 2 ? 'squircle' : index === 0 ? 'cookie9' : 'cookie7')
          if (scene.id === 'drehen') {
            if (beat.buzz === 'tick') setLit(index + 1)
            else {
              setShape('flower')
              setFilled(true)
            }
          }
          if (scene.id === 'einrasten') {
            setShape(beat.buzz === 'success' ? 'burst' : 'gem')
            setFilled(beat.buzz === 'success')
          }
        }, beat.at * ms),
      )
    })
    if (scene.id === 'huepfen') timers.current.push(window.setTimeout(() => setShape('circle'), 0.42 * ms), window.setTimeout(() => setShape('circle'), 0.74 * ms))
    if (scene.id === 'einrasten') timers.current.push(window.setTimeout(() => setShape('flower'), 0.84 * ms))
    timers.current.push(window.setTimeout(() => setPlaying(null), ms + 160))
  }, [run])

  const scene = SCENES.find((item) => item.id === shown) ?? SCENES[0]
  const current = playing ? scene : null
  const layer = (id: SceneId) => `absolute inset-0 transition-opacity duration-200 ${shown === id ? 'opacity-100' : 'pointer-events-none opacity-0'}`

  return (
    <div className="flex flex-col gap-[14px]" data-vibration-demo>
      <span className="text-small text-prose">Vibration ausprobieren</span>
      <div className="relative h-[200px] overflow-hidden rounded-card bg-panel-soft" aria-hidden data-demo-stage={shown}>
        {/* Hüpfen: floor, shadow, ripples, dust, ball. */}
        <div className={layer('huepfen')}>
          <span className="absolute h-[2px] w-[132px] rounded-pill bg-rule" style={{ left: 'calc(50% - 66px)', bottom: 40 }} />
          <span ref={ref('shadow')} className="absolute h-[10px] w-[52px] rounded-pill bg-ink opacity-25" style={{ left: 'calc(50% - 26px)', bottom: 36 }} />
          {LANDINGS.map((_, index) => (
            <span key={index} ref={ref(`ripple${index}`)} className="absolute h-[16px] w-[60px] rounded-pill border-2 border-ink opacity-0" style={{ left: 'calc(50% - 30px)', bottom: 33 }} />
          ))}
          {[0, 1].map((index) =>
            [-1, 1].map((side) =>
              [0, 1].map((n) => (
                <span key={`${index}${side}${n}`} ref={ref(`dust${index}${side}${n}`)} className="absolute size-[6px] rounded-pill bg-ink opacity-0" style={{ left: `calc(50% + ${side * 22 - 3}px)`, bottom: 40 }} />
              )),
            ),
          )}
          <span ref={ref('ball')} className="absolute block size-[56px]" style={{ left: 'calc(50% - 28px)', bottom: 41, transformOrigin: '50% 100%' }}>
            <Shape name={shown === 'huepfen' ? shape : 'circle'} filled />
          </span>
        </div>

        {/* Drehen: a dial with notches, a knob that turns around its own centre, a switch in the middle. */}
        <div className={layer('drehen')}>
          <span ref={ref('dialRing')} className="rounded-pill border-2 border-ink opacity-0" style={centred(140)} />
          <span ref={ref('dial')} className="rounded-pill bg-canvas" style={centred(140)}>
            {Array.from({ length: 12 }, (_, index) => (
              <span
                key={index}
                className={`absolute h-[10px] w-[3px] rounded-pill transition-colors duration-150 ${index > 0 && index <= lit ? 'bg-ink' : index === 0 ? 'bg-prose' : 'bg-rule'}`}
                style={{ left: 'calc(50% - 1.5px)', top: 'calc(50% - 5px)', transform: `rotate(${index * 30}deg) translateY(-58px)` }}
              />
            ))}
            <span ref={ref('knob')} className="rounded-pill bg-panel-mid" style={centred(92)}>
              <span className="absolute h-[24px] w-[5px] rounded-pill bg-ink" style={{ left: 'calc(50% - 2.5px)', top: 8 }} />
            </span>
            <span style={centred(30)}>
              <Shape name={shown === 'drehen' ? shape : 'cookie4'} filled={shown === 'drehen' ? filled : false} className={shown === 'drehen' && filled ? '' : 'ring-0'} />
            </span>
          </span>
        </div>

        {/* Einrasten: a ring that fills, a shape that is held, sparks when it snaps in. */}
        <div className={layer('einrasten')}>
          <span ref={ref('flash')} className="rounded-pill bg-ink opacity-0" style={centred(80)} />
          {Array.from({ length: BURST }, (_, n) => (
            <span key={n} ref={ref(`spark${n}`)} className={`rounded-pill bg-ink opacity-0`} style={centred(n % 2 ? 6 : 9)} />
          ))}
          <svg viewBox="0 0 140 140" style={centred(140)}>
            <circle cx="70" cy="70" r="58" fill="none" strokeWidth="6" className="stroke-rule" />
            <circle ref={ref('fill')} cx="70" cy="70" r="58" fill="none" strokeWidth="6" strokeLinecap="round" className="stroke-ink" strokeDasharray={RING} strokeDashoffset={shown === 'einrasten' && !playing ? 0 : RING} transform="rotate(-90 70 70)" />
          </svg>
          <span ref={ref('core')} style={centred(64)}>
            <Shape name={shown === 'einrasten' ? shape : 'squircle'} filled={shown === 'einrasten' ? filled : false} />
          </span>
        </div>

        {/* Daneben: a slot that does not fit, a shape that runs into it. */}
        <div className={layer('daneben')}>
          <span ref={ref('slot')} style={centred(64, 'calc(50% + 46px)')}>
            <span className="absolute inset-0 bg-rule" style={{ clipPath: shapePath('clover') }} />
            <span className="absolute inset-[6px] bg-panel-soft" style={{ clipPath: shapePath('clover') }} />
          </span>
          <span ref={ref('bump')} className="rounded-pill border-2 border-ink opacity-0" style={centred(48, 'calc(50% + 14px)')} />
          <span ref={ref('mover')} style={centred(52, 'calc(50% - 6px)')}>
            <Shape name="gem" filled />
          </span>
        </div>
      </div>

      {/* The clock both run on: a mark per buzz, lit as it comes, and the playhead across. */}
      <div className="relative mx-[6px] h-[14px]" aria-hidden data-demo-timeline>
        <span className="absolute inset-x-0 top-[6px] h-[2px] rounded-pill bg-rule" />
        {scene.beats.map((beat, index) => (
          <span
            key={`${scene.id}${index}`}
            className={`absolute top-[2px] size-[10px] rounded-pill transition-[background-color,transform] duration-150 ${playing && index < fired ? 'scale-125 bg-ink' : 'bg-panel-mid'}`}
            style={{ left: `calc(${beat.at * 100}% - 5px)` }}
            title={beat.buzz}
          />
        ))}
        <span ref={ref('head')} className="absolute top-0 h-[14px] w-[2px] rounded-pill bg-ink" style={{ left: playing ? undefined : '0%', marginLeft: -1, opacity: playing ? 1 : 0.35 }} />
      </div>

      <div role="group" aria-label="Vibration ausprobieren" className="flex flex-wrap gap-[6px]">
        {SCENES.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => play(item)}
            aria-pressed={playing === item.id}
            data-demo={item.id}
            className={`press rounded-pill px-[14px] py-[6px] text-small transition-colors ${playing === item.id ? 'bg-ink font-semibold text-on-ink' : shown === item.id ? 'bg-rule/70 text-ink' : 'bg-panel-mid text-ink hover:bg-rule/60'}`}
          >
            {item.label}
          </button>
        ))}
      </div>
      <p className="m-0 min-h-[2.6em] text-small text-prose" aria-live="polite">
        {current ? current.says : enabled ? 'Tippen Sie auf eine der vier — Bewegung und Vibration laufen auf derselben Uhr, die Punkte zeigen jeden Stoss.' : 'Die Vibration ist aus: die Bewegung läuft, das Handy bleibt still.'}
      </p>

      <span className="mt-[4px] text-small text-prose">Selbst ausprobieren</span>
      <div className="grid grid-cols-2 gap-[10px]">
        <Knob />
        <Hold />
      </div>
    </div>
  )
}

/** A knob with twelve detents: it follows the hand, a little magnetic, and ticks at each one. */
function Knob() {
  const [turn, setTurn] = useState(0)
  const [step, setStep] = useState(0)
  const drag = useRef<{ angle: number; turn: number; cx: number; cy: number } | null>(null)
  const stepRef = useRef(0)
  const node = useRef<HTMLDivElement>(null)

  const angleOf = (event: PointerEvent, cx: number, cy: number) => (Math.atan2(event.clientX - cx, cy - event.clientY) * 180) / Math.PI
  const settle = (raw: number) => {
    const next = Math.round(raw / 30)
    if (next !== stepRef.current) {
      stepRef.current = next
      setStep(next)
      haptic('tick')
    }
    // Magnetic: between two detents it leans to the nearer one.
    setTurn(next * 30 + (raw - next * 30) * 0.35)
  }
  const down = (event: PointerEvent<HTMLDivElement>) => {
    const box = node.current?.getBoundingClientRect()
    if (!box) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const cx = box.left + box.width / 2
    const cy = box.top + box.height / 2
    drag.current = { angle: angleOf(event, cx, cy), turn: stepRef.current * 30, cx, cy }
  }
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const held = drag.current
    if (!held) return
    let delta = angleOf(event, held.cx, held.cy) - held.angle
    if (delta > 180) delta -= 360
    if (delta < -180) delta += 360
    held.angle += delta
    held.turn += delta
    settle(held.turn)
  }
  const up = () => {
    drag.current = null
    setTurn(stepRef.current * 30)
  }
  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    const by = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -1 : 0
    if (!by) return
    event.preventDefault()
    settle((stepRef.current + by) * 30)
    setTurn((stepRef.current) * 30)
  }
  const value = ((step % 12) + 12) % 12

  return (
    <div className="flex flex-col items-center gap-[8px] rounded-card bg-panel-soft px-[10px] py-[14px]">
      <div
        ref={node}
        role="slider"
        tabIndex={0}
        aria-label="Drehknopf"
        aria-valuemin={0}
        aria-valuemax={11}
        aria-valuenow={value}
        data-demo-knob
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onKeyDown={key}
        className="relative size-[112px] cursor-grab touch-none rounded-pill bg-canvas outline-none focus-visible:ring-2 focus-visible:ring-ink active:cursor-grabbing"
      >
        {Array.from({ length: 12 }, (_, index) => (
          <span
            key={index}
            className={`absolute h-[8px] w-[3px] rounded-pill transition-colors duration-100 ${index === value ? 'bg-ink' : 'bg-rule'}`}
            style={{ left: 'calc(50% - 1.5px)', top: 'calc(50% - 4px)', transform: `rotate(${index * 30}deg) translateY(-48px)` }}
          />
        ))}
        <span className="rounded-pill bg-panel-mid shadow-none transition-transform duration-75 ease-out" style={{ ...centred(70), transform: `rotate(${turn}deg)` }}>
          <span className="absolute h-[18px] w-[4px] rounded-pill bg-ink" style={{ left: 'calc(50% - 2px)', top: 6 }} />
        </span>
      </div>
      <span className="text-small text-prose">
        Drehen · <span className="font-mono text-ink">{String(value + 1).padStart(2, '0')}</span>/12
      </span>
    </div>
  )
}

/** Hold until the ring is full: a tap when pressed, „geschafft“ when full — let go too early and it says so. */
function Hold() {
  const [state, setState] = useState<'idle' | 'holding' | 'done' | 'early'>('idle')
  const ring = useRef<SVGCircleElement>(null)
  const core = useRef<HTMLSpanElement>(null)
  const sparks = useRef<(HTMLSpanElement | null)[]>([])
  const fill = useRef<Animation | null>(null)
  const timer = useRef<number | null>(null)
  const HOLD_MS = 900
  const R = 2 * Math.PI * 40

  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current)
      fill.current?.cancel()
    },
    [],
  )

  const start = () => {
    if (state === 'holding') return
    haptic('tap')
    setState('holding')
    fill.current?.cancel()
    if (!lessMotion() && ring.current?.animate) {
      fill.current = ring.current.animate([{ strokeDashoffset: R }, { strokeDashoffset: 0 }], { duration: HOLD_MS, easing: 'cubic-bezier(0.4, 0, 0.9, 0.7)', fill: 'forwards' })
      core.current?.animate?.([{ transform: 'scale(1)' }, { transform: 'scale(0.84)' }], { duration: HOLD_MS, easing: 'ease-in', fill: 'forwards' })
    }
    timer.current = window.setTimeout(() => {
      timer.current = null
      haptic('success')
      setState('done')
      if (lessMotion()) return
      core.current?.animate?.([{ transform: 'scale(0.84)' }, { transform: 'scale(1.22)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 520, easing: 'cubic-bezier(0.2, 1.4, 0.4, 1)', fill: 'forwards' })
      sparks.current.forEach((spark, n) => {
        const angle = (n / 8) * Math.PI * 2
        spark?.animate?.([
          { transform: 'translate(0, 0) scale(1)', opacity: 1 },
          { transform: `translate(${Math.cos(angle) * 58}px, ${Math.sin(angle) * 58}px) scale(0.2)`, opacity: 0 },
        ], { duration: 560, easing: 'cubic-bezier(0.1, 0.8, 0.3, 1)' })
      })
    }, HOLD_MS)
  }
  const end = () => {
    if (state !== 'holding') return
    if (timer.current) {
      window.clearTimeout(timer.current)
      timer.current = null
      haptic('toggle-off')
      setState('early')
      fill.current?.reverse()
      core.current?.animate?.([{ transform: 'scale(0.84)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out', fill: 'forwards' })
    }
  }

  return (
    <div className="flex flex-col items-center gap-[8px] rounded-card bg-panel-soft px-[10px] py-[14px]">
      <button
        type="button"
        aria-label="Gedrückt halten"
        data-demo-hold={state}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture?.(event.pointerId)
          start()
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onKeyDown={(event) => {
          if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
            event.preventDefault()
            start()
          }
        }}
        onKeyUp={(event) => {
          if (event.key === ' ' || event.key === 'Enter') end()
        }}
        onContextMenu={(event) => event.preventDefault()}
        className="relative size-[112px] touch-none select-none rounded-pill outline-none focus-visible:ring-2 focus-visible:ring-ink"
      >
        {Array.from({ length: 8 }, (_, n) => (
          <span key={n} ref={(node) => void (sparks.current[n] = node)} className="rounded-pill bg-ink opacity-0" style={centred(7)} />
        ))}
        <svg viewBox="0 0 100 100" className="absolute inset-0 size-full">
          <circle cx="50" cy="50" r="40" fill="none" strokeWidth="6" className="stroke-rule" />
          <circle ref={ring} cx="50" cy="50" r="40" fill="none" strokeWidth="6" strokeLinecap="round" className="stroke-ink" strokeDasharray={R} strokeDashoffset={state === 'done' ? 0 : R} transform="rotate(-90 50 50)" />
        </svg>
        <span ref={core} style={centred(50)}>
          <Shape name={state === 'done' ? 'flower' : state === 'holding' ? 'gem' : 'squircle'} filled={state === 'done'} />
        </span>
      </button>
      <span className="text-small text-prose" aria-live="polite">
        {state === 'done' ? 'Geschafft' : state === 'holding' ? 'Halten …' : state === 'early' ? 'Zu früh losgelassen' : 'Gedrückt halten'}
      </span>
    </div>
  )
}
