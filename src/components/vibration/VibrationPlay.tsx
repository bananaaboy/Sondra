/**
 * „Vibration ausprobieren“, new in 1.3.18 („der Vibrations-Test ist sehr dry und nicht fun und nicht impressive und nicht
 * im neuen Design“). Before, four short scenes to look at; now four things to play with, all made of the shapes, and
 * every knock is felt as hard as it was:
 *
 * - Kiste: shapes that fall, roll and knock into each other; thrown by the finger, tilted and shaken with the phone.
 * - Polster: a sheet of bubbles to burst, against the clock.
 * - Rad: a wheel that clicks past its fields and plays the one it stops at.
 * - Rhythmus: eight pads, eight rhythms, and a recorder.
 *
 * Under all of them runs the strip with what was felt (`Trace`). Less motion asked for: no box, and the wheel stands
 * at its field at once; bubbles, pads and every buzz stay.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { haptic, HAPTIC_STRENGTH, hush, knock } from '../../lib/haptics'
import { calm } from '../../lib/motion'
import { PADS, RHYTHMS, type Beat } from '../../lib/rhythms'
import type { ShapeName } from '../../lib/shapes'
import { ShapeMark, TouchMark } from '../ShapeArt'
import { Button } from '../ui/primitives'
import { BubbleWrap } from './BubbleWrap'
import { Burst, type BurstHandle } from './Burst'
import { PLAY_SIGNS, RHYTHM_SIGNS, Sign } from './glyphs'
import { LuckyWheel } from './LuckyWheel'
import { loopOf, RhythmPads, type PadsHandle } from './RhythmPads'
import { ShapePit, type PitHandle } from './ShapePit'
import { Trace, type TraceHandle } from './Trace'
import { useRhythm } from './useRhythm'

type Play = 'kiste' | 'polster' | 'rad' | 'rhythmus'
const PLAYS: { id: Play; name: string; shape: ShapeName }[] = [
  { id: 'kiste', name: 'Kiste', shape: 'cookie9' },
  { id: 'polster', name: 'Polster', shape: 'flower' },
  { id: 'rad', name: 'Rad', shape: 'cookie5' },
  { id: 'rhythmus', name: 'Rhythmus', shape: 'clover' },
]
const HINTS: Record<Play, string> = {
  kiste: 'Ziehen, werfen, antippen. Ein Druck daneben schiebt alles weg.',
  polster: 'Mit dem Finger darüberfahren, bis keine Blase mehr übrig ist.',
  rad: 'Anstossen oder in der Mitte drücken.',
  rhythmus: 'Mit mehreren Fingern spielen, oder einen fertigen Rhythmus wählen.',
}
const RECORD_MS = 8000

/**
 * Plays only while the settings are open (1.3.19: „soll stoppen, wenn man aus den Einstellungen geht“). The window stays
 * mounted after it closes, and a rhythm went on in the pocket. It falls silent the moment it closes, and is taken away
 * once the window has gone.
 */
export function VibrationPlay({ enabled, open }: { enabled: boolean; open: boolean }) {
  const [there, setThere] = useState(open)
  if (open && !there) setThere(true)
  useEffect(() => {
    if (open) return undefined
    hush()
    const timer = window.setTimeout(() => setThere(false), 400)
    return () => window.clearTimeout(timer)
  }, [open])
  useEffect(() => hush, [])
  return there ? <Plays enabled={enabled} awake={open} /> : null
}

function Plays({ enabled, awake }: { enabled: boolean; awake: boolean }) {
  const plays = calm() ? PLAYS.filter((one) => one.id !== 'kiste') : PLAYS
  const [play, setPlay] = useState<Play>(plays[0].id)
  const [said, setSaid] = useState('')
  const [sensor, setSensor] = useState(false)
  const burst = useRef<BurstHandle>(null)
  const trace = useRef<TraceHandle>(null)
  const pit = useRef<PitHandle>(null)

  const stage = useRef<HTMLDivElement>(null)
  /** Somebody has it in front of them. */
  const felt = useRef(awake)
  felt.current = awake

  const getBurst = useCallback(() => burst.current, [])
  const feel = useCallback((power: number) => {
    if (!felt.current) return
    knock(power)
    trace.current?.note(power)
  }, [])
  const done = useCallback(() => {
    if (!felt.current) return
    haptic('success')
    trace.current?.note(HAPTIC_STRENGTH.success)
  }, [])

  /* -- Rhythmus: the pads are played by a hand, by a ready rhythm, or by what was recorded. -- */
  const hit = useRef<PadsHandle['hit'] | null>(null)
  const light = useCallback((fn: PadsHandle['hit']) => void (hit.current = fn), [])
  const { playing, play: start, stop } = useRhythm((beat, pad) => void (felt.current && hit.current?.(pad, beat.power)))
  const [recording, setRecording] = useState(false)
  const [own, setOwn] = useState<{ loop: number; beats: Beat[] } | null>(null)
  const tape = useRef<{ beats: Beat[]; timer: number }>({ beats: [], timer: 0 })
  useEffect(() => () => window.clearTimeout(tape.current.timer), [])
  const finish = () => {
    window.clearTimeout(tape.current.timer)
    setRecording(false)
    const made = loopOf(tape.current.beats, performance.now())
    if (!made.beats.length) {
      setSaid('Nichts gespielt — es bleibt beim Alten.')
      return
    }
    setOwn(made)
    setSaid(`Ihr Rhythmus: ${made.beats.length} ${made.beats.length === 1 ? 'Stoss' : 'Stösse'}, er läuft im Kreis.`)
    start({ id: 'eigener', ...made })
  }
  const record = () => {
    stop()
    tape.current.beats = []
    window.clearTimeout(tape.current.timer)
    tape.current.timer = window.setTimeout(() => latestFinish.current(), RECORD_MS)
    setRecording(true)
    setSaid('Spielen Sie auf den Feldern, dann „Fertig“.')
    haptic('toggle-on')
  }
  const latestFinish = useRef(finish)
  latestFinish.current = finish

  const halt = useCallback(() => {
    stop()
    window.clearTimeout(tape.current.timer)
    setRecording(false)
  }, [stop])
  useEffect(() => {
    if (!awake) halt()
  }, [awake, halt])
  // Scrolled away it stops as well: a phone that buzzes for something one no longer sees is a riddle.
  useEffect(() => {
    const node = stage.current
    if (!node) return undefined
    const eye = new IntersectionObserver((entries) => {
      if (entries.at(-1)?.isIntersecting === false) halt()
    })
    eye.observe(node)
    return () => eye.disconnect()
  }, [halt])

  const hint = play === 'kiste' && sensor ? 'Kippen und schütteln Sie das Handy — oder werfen Sie die Formen mit dem Finger.' : HINTS[play]
  let actions: ReactNode = null
  if (play === 'kiste')
    actions = (
      <>
        <Button size="sm" onClick={() => pit.current?.shake()} data-pit-shake>
          Schütteln
        </Button>
        <Button size="sm" variant="quiet" onClick={() => pit.current?.turnOver()} data-pit-turn>
          Auf den Kopf stellen
        </Button>
      </>
    )
  if (play === 'rhythmus') {
    const pill = (on: boolean) => `press inline-flex items-center gap-[6px] rounded-pill px-[12px] py-[6px] text-small transition-colors ${on ? 'bg-ink font-semibold text-on-ink' : 'bg-panel-soft text-ink hover:bg-panel-mid'}`
    actions = (
      <>
        <Button size="sm" onClick={recording ? finish : record} data-record={recording ? 'on' : 'off'}>
          <ShapeMark shape={recording ? 'squircle' : 'circle'} tint="bg-on-ink" className="size-[12px]" />
          {recording ? 'Fertig' : 'Aufnehmen'}
        </Button>
        {own ? (
          <button type="button" data-rhythm="eigener" aria-pressed={playing === 'eigener'} disabled={recording} onClick={() => (playing === 'eigener' ? stop() : start({ id: 'eigener', ...own }))} className={`${pill(playing === 'eigener')} disabled:opacity-40`}>
            <Sign className="size-[16px]">{PLAY_SIGNS.rhythmus}</Sign>
            Ihrer
          </button>
        ) : null}
        {RHYTHMS.map((rhythm) => (
          <button
            key={rhythm.id}
            type="button"
            data-rhythm={rhythm.id}
            aria-pressed={playing === rhythm.id}
            disabled={recording}
            onClick={() => {
              setSaid('')
              if (playing === rhythm.id) stop()
              else start(rhythm)
            }}
            className={`${pill(playing === rhythm.id)} disabled:opacity-40`}
          >
            <Sign className="size-[16px]">{RHYTHM_SIGNS[rhythm.id]}</Sign>
            {rhythm.name}
          </button>
        ))}
      </>
    )
  }

  return (
    <div className="flex flex-col gap-[14px]" data-vibration-play={play}>
      <div role="radiogroup" aria-label="Vibration ausprobieren" className="flex justify-between gap-[4px] min-[480px]:justify-start min-[480px]:gap-[22px]">
        {plays.map((one) => (
          <button
            key={one.id}
            type="button"
            role="radio"
            aria-checked={play === one.id}
            data-play={one.id}
            onClick={() => {
              if (play !== one.id) haptic('tick')
              setSaid('')
              halt()
              setPlay(one.id)
            }}
            className="group flex min-w-0 flex-col items-center gap-[6px] rounded-nav"
          >
            <TouchMark shape={one.shape} size={52} on={play === one.id}>
              <Sign className="size-[22px]">{PLAY_SIGNS[one.id]}</Sign>
            </TouchMark>
            <span className={`text-small ${play === one.id ? 'font-semibold text-ink' : 'text-prose'}`}>{one.name}</span>
          </button>
        ))}
      </div>

      <div ref={stage} className={`relative isolate overflow-hidden rounded-card bg-panel-soft ${play === 'rhythmus' ? 'h-[clamp(204px,34svh,270px)]' : 'h-[clamp(214px,48svh,420px)]'}`} data-play-stage>
        <div key={play} className="part-in absolute inset-0">
          {play === 'kiste' ? <ShapePit ref={pit} feel={feel} burst={getBurst} onSensor={() => setSensor(true)} /> : null}
          {play === 'polster' ? <BubbleWrap feel={feel} done={done} burst={getBurst} onSaid={setSaid} /> : null}
          {play === 'rad' ? <LuckyWheel feel={feel} done={done} burst={getBurst} onSaid={setSaid} /> : null}
          {play === 'rhythmus' ? (
            <RhythmPads
              burst={getBurst}
              light={light}
              note={(power) => trace.current?.note(power)}
              onPlay={(pad) => {
                if (recording) tape.current.beats.push({ at: performance.now(), power: PADS[pad].power, pad })
              }}
            />
          ) : null}
        </div>
        <Burst ref={burst} />
      </div>

      <Trace ref={trace} />
      {actions ? <div className="flex flex-wrap gap-[8px]">{actions}</div> : null}
      <p role="status" className="m-0 min-h-[3em] text-small text-prose" data-play-said>
        {said || hint}
        {enabled ? '' : ' Die Vibration ist aus — das Handy bleibt still.'}
      </p>
    </div>
  )
}
