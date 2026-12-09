/**
 * „Vibration ausprobieren“ (1.3.1: „eine neue Option, wo man Vibration auf dem Handy testen kann … eine Demo wie bei
 * OnePlus, wo eine kleine simple Animation läuft und dazu perfekt die Vibration angepasst wird“). Three short scenes
 * with one of the lock's shapes: it bounces (a tap at each landing, softer each time), it turns a dial (a tick at
 * each notch, then the switch's „on“), it is held and snaps into place (a long press, then „geschafft“).
 *
 * The buzzes are the ones Sondra uses everywhere (`haptic`), timed to the frames: the motion is a Web Animation whose
 * keyframes are the moments of the buzzes, so both start from the same clock. Less motion asked: the shape changes
 * without moving, the buzzes stay.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { haptic, type HapticKind } from '../lib/haptics'
import { shapePath, type ShapeName } from '../lib/shapes'
import { lessMotion } from '../lib/snow'

interface Beat {
  /** When, as a share of the scene. */
  at: number
  buzz?: HapticKind
  shape?: ShapeName
  filled?: boolean
}

interface Scene {
  id: string
  label: string
  /** What the scene shows, said for a screen reader and under the stage. */
  says: string
  ms: number
  frames: Keyframe[]
  beats: Beat[]
}

export const SCENES: Scene[] = [
  {
    id: 'huepfen',
    label: 'Hüpfen',
    says: 'Ein Ball fällt und springt dreimal auf — bei jeder Landung ein Antippen, jedes leiser.',
    ms: 1500,
    frames: [
      { offset: 0, transform: 'translateY(-64px) scale(0.92, 1.06)', easing: 'cubic-bezier(0.5, 0, 1, 0.6)' },
      { offset: 0.32, transform: 'translateY(0) scale(1.22, 0.78)', easing: 'cubic-bezier(0, 0.5, 0.5, 1)' },
      { offset: 0.5, transform: 'translateY(-32px) scale(0.96, 1.04)', easing: 'cubic-bezier(0.5, 0, 1, 0.6)' },
      { offset: 0.66, transform: 'translateY(0) scale(1.14, 0.86)', easing: 'cubic-bezier(0, 0.5, 0.5, 1)' },
      { offset: 0.77, transform: 'translateY(-12px) scale(1, 1)', easing: 'cubic-bezier(0.5, 0, 1, 0.6)' },
      { offset: 0.86, transform: 'translateY(0) scale(1.06, 0.94)', easing: 'ease-out' },
      { offset: 1, transform: 'translateY(0) scale(1, 1)' },
    ],
    beats: [
      { at: 0, shape: 'circle', filled: true },
      { at: 0.32, buzz: 'tap', shape: 'cookie9' },
      { at: 0.4, shape: 'circle' },
      { at: 0.66, buzz: 'tap', shape: 'cookie7' },
      { at: 0.72, shape: 'circle' },
      { at: 0.86, buzz: 'tick', shape: 'squircle' },
    ],
  },
  {
    id: 'drehen',
    label: 'Drehen',
    says: 'Ein Rad rastet in sechs Stufen ein — bei jeder ein Klicken, am Ende schaltet es ein.',
    ms: 1300,
    frames: [0, 1, 2, 3, 4, 5, 6].map((step): Keyframe => ({
      offset: step / 7,
      transform: `rotate(${step * 30}deg) scale(${step % 2 ? 1.04 : 1})`,
      easing: 'cubic-bezier(0.2, 1.6, 0.4, 1)',
    })).concat([{ offset: 1, transform: 'rotate(180deg) scale(1.12)' }]),
    beats: [
      { at: 0, shape: 'cookie4', filled: false },
      ...[1, 2, 3, 4, 5, 6].map((step) => ({ at: step / 7, buzz: 'tick' as HapticKind, shape: (step % 2 ? 'cookie5' : 'cookie4') as ShapeName })),
      { at: 0.93, buzz: 'toggle-on', shape: 'flower', filled: true },
    ],
  },
  {
    id: 'einrasten',
    label: 'Einrasten',
    says: 'Eine Form wird gedrückt gehalten, wächst und rastet ein — ein langes Drücken, dann „geschafft“.',
    ms: 1400,
    frames: [
      { offset: 0, transform: 'scale(0.62) rotate(0deg)', easing: 'cubic-bezier(0.3, 0, 0.7, 1)' },
      { offset: 0.55, transform: 'scale(0.9) rotate(-12deg)', easing: 'cubic-bezier(0.6, 0, 0.9, 0.4)' },
      { offset: 0.66, transform: 'scale(1.24) rotate(8deg)', easing: 'cubic-bezier(0.2, 1.4, 0.4, 1)' },
      { offset: 0.82, transform: 'scale(0.96) rotate(0deg)', easing: 'ease-out' },
      { offset: 1, transform: 'scale(1) rotate(0deg)' },
    ],
    beats: [
      { at: 0, shape: 'squircle', filled: false },
      { at: 0.08, buzz: 'long', shape: 'gem' },
      { at: 0.66, buzz: 'success', shape: 'burst', filled: true },
      { at: 0.84, shape: 'flower' },
    ],
  },
]

export function VibrationDemo({ enabled }: { enabled: boolean }) {
  const shapeRef = useRef<HTMLSpanElement>(null)
  const timers = useRef<number[]>([])
  const [playing, setPlaying] = useState<string | null>(null)
  const [shape, setShape] = useState<ShapeName>('squircle')
  const [filled, setFilled] = useState(true)
  const [pulse, setPulse] = useState(0)

  const stop = () => {
    for (const timer of timers.current) window.clearTimeout(timer)
    timers.current = []
    shapeRef.current?.getAnimations?.().forEach((animation) => animation.cancel())
  }
  useEffect(() => stop, [])

  const play = (scene: Scene) => {
    stop()
    setPlaying(scene.id)
    const node = shapeRef.current
    const still = lessMotion()
    // One clock for both: the animation starts, and every buzz is set against the same moment.
    if (node && !still && typeof node.animate === 'function') node.animate(scene.frames, { duration: scene.ms, fill: 'forwards' })
    for (const beat of scene.beats) {
      timers.current.push(
        window.setTimeout(() => {
          if (beat.shape) setShape(beat.shape)
          if (beat.filled !== undefined) setFilled(beat.filled)
          if (beat.buzz) {
            haptic(beat.buzz)
            setPulse((value) => value + 1)
          }
        }, beat.at * scene.ms),
      )
    }
    timers.current.push(window.setTimeout(() => setPlaying(null), scene.ms + 120))
  }

  const current = SCENES.find((scene) => scene.id === playing)

  return (
    <div className="flex flex-col gap-[12px]" data-vibration-demo>
      <span className="text-small text-prose">Vibration ausprobieren</span>
      <div className="relative grid h-[150px] place-items-end justify-items-center overflow-hidden rounded-card bg-panel-soft pb-[26px]" aria-hidden>
        {/* The floor the ball lands on; a ring spreads from the shape at each buzz. */}
        <span className="absolute bottom-[24px] left-1/2 h-[2px] w-[96px] -translate-x-1/2 rounded-pill bg-rule" />
        <span key={pulse} className={`absolute bottom-[26px] left-1/2 size-[56px] -translate-x-1/2 rounded-pill ring-2 ring-ink/30 ${pulse ? 'demo-ring' : 'opacity-0'}`} />
        <span ref={shapeRef} className="relative block size-[56px] origin-bottom" style={{ transformOrigin: '50% 100%' } as CSSProperties}>
          <span className={`shape-morph absolute inset-0 ${filled ? 'bg-ink' : 'bg-panel-mid ring-0'}`} style={{ clipPath: shapePath(shape) }} />
        </span>
      </div>
      <div role="group" aria-label="Vibration ausprobieren" className="flex flex-wrap gap-[6px]">
        {SCENES.map((scene) => (
          <button
            key={scene.id}
            type="button"
            onClick={() => play(scene)}
            aria-pressed={playing === scene.id}
            data-demo={scene.id}
            className={`press rounded-pill px-[14px] py-[6px] text-small transition-colors ${playing === scene.id ? 'bg-ink font-semibold text-on-ink' : 'bg-panel-mid text-ink hover:bg-rule/60'}`}
          >
            {scene.label}
          </button>
        ))}
      </div>
      <p className="m-0 text-small text-prose" aria-live="polite">
        {current ? current.says : enabled ? 'Tippen Sie auf eine der drei — Bewegung und Vibration laufen im selben Takt.' : 'Die Vibration ist aus: die Bewegung läuft, das Handy bleibt still.'}
      </p>
    </div>
  )
}
