/** The goal of the week on the start page (1.3.10, `lib/weekGoal.ts`): how far it is, and the window to set it. */
import { useEffect, useMemo, useRef, useState } from 'react'

import { haptic } from '../lib/haptics'
import { currentStandPrefix, readStands } from '../lib/manga'
import { onLesenChange } from '../lib/lesenStore'
import { useLesenShown, useMerkView } from '../lib/profiles'
import { doingOf, GOAL_MAX, reached, setWeekGoal, usualWeek, useWeekGoal, weekCount, weeksInRow } from '../lib/weekGoal'
import { ProgressBar } from './MerkParts'
import { ShapeMark } from './ShapeArt'
import { Button, Dialog } from './ui/primitives'

function useDoing() {
  const items = useMerkView()
  const shows = useLesenShown()
  const [version, setVersion] = useState(0)
  useEffect(() => onLesenChange((key) => key === 'sondra:lesen:stand' && setVersion((n) => n + 1)), [])
  return useMemo(() => doingOf(items, readStands(), currentStandPrefix(), shows), [items, shows, version])
}

function Counter({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  const step = (by: number) => {
    haptic('tick')
    onChange(Math.min(GOAL_MAX, Math.max(0, value + by)))
  }
  const key = 'press grid size-[44px] shrink-0 place-items-center rounded-nav bg-panel-mid text-subheading text-ink hover:bg-panel-strong disabled:opacity-40'
  return (
    <div role="group" aria-label={label} className="flex items-center gap-[12px]">
      <span className="flex-1 text-body text-ink">{label}</span>
      <button type="button" aria-label={`${label}: eins weniger`} disabled={value === 0} onClick={() => step(-1)} className={key}>
        −
      </button>
      <input
        inputMode="numeric"
        aria-label={`${label} in der Woche`}
        value={value}
        onFocus={(event) => event.target.select()}
        onChange={(event) => onChange(Math.min(GOAL_MAX, Number(event.target.value.replace(/\D/g, '')) || 0))}
        className="value w-[64px] rounded-nav bg-canvas py-[9px] text-center text-body text-ink ring-1 ring-inset ring-line"
      />
      <button type="button" aria-label={`${label}: eins mehr`} onClick={() => step(1)} className={key}>
        +
      </button>
    </div>
  )
}

function GoalDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const goal = useWeekGoal((state) => state.goal)
  const doing = useDoing()
  const usual = useMemo(() => usualWeek(doing, Date.now()), [doing])
  const [episodes, setEpisodes] = useState(0)
  const [chapters, setChapters] = useState(0)
  useEffect(() => {
    if (!open) return
    const has = goal && (goal.episodes > 0 || goal.chapters > 0)
    setEpisodes(has ? goal.episodes : usual.episodes || 5)
    setChapters(has ? goal.chapters : usual.chapters || 0)
  }, [open])
  const save = (a: number, b: number) => {
    setWeekGoal(a, b)
    haptic('success')
    onClose()
  }
  return (
    <Dialog open={open} onClose={onClose} title="Wochenziel" size="md">
      <div className="flex flex-col gap-[18px]" data-week-goal-dialog>
        <p className="m-0 text-body text-prose">
          Von Montag bis Sonntag. {usual.episodes + usual.chapters > 0 ? `In den letzten vier Wochen waren es im Schnitt ${usual.episodes} Folgen und ${usual.chapters} Kapitel.` : 'Null heisst: dafür kein Ziel.'}
        </p>
        <Counter label="Folgen" value={episodes} onChange={setEpisodes} />
        <Counter label="Kapitel" value={chapters} onChange={setChapters} />
        <div className="flex flex-wrap gap-[8px]">
          <Button disabled={episodes + chapters === 0} onClick={() => save(episodes, chapters)}>
            Übernehmen
          </Button>
          {goal && goal.episodes + goal.chapters > 0 ? (
            <Button variant="quiet" onClick={() => save(0, 0)}>
              Kein Ziel mehr
            </Button>
          ) : null}
        </div>
      </div>
    </Dialog>
  )
}

function Row({ count, goal, unit }: { count: number; goal: number; unit: string }) {
  if (goal === 0) return null
  return (
    <div className="flex min-w-0 flex-1 basis-[200px] flex-col gap-[6px]">
      <p className="m-0 flex max-w-none items-baseline justify-between gap-[10px] text-small text-ink">
        {unit}
        <span className="value" data-week-count={unit}>
          {count} von {goal}
        </span>
      </p>
      <ProgressBar fraction={Math.min(1, count / goal)} label={`${unit} diese Woche`} thick />
    </div>
  )
}

export function WeekGoal() {
  const goal = useWeekGoal((state) => state.goal)
  const doing = useDoing()
  const [open, setOpen] = useState(false)
  const active = goal !== null && goal.episodes + goal.chapters > 0
  const count = weekCount(doing, Date.now())
  const done = active && reached(goal, count)
  const row = active ? weeksInRow(goal, doing, Date.now()) : 0
  const was = useRef(done)
  useEffect(() => {
    if (done && !was.current) haptic('success')
    was.current = done
  }, [done])
  return (
    <>
      {active ? (
        <section aria-labelledby="start-woche" data-week-goal={done ? 'done' : 'open'} className="rise flex flex-wrap items-center gap-x-[28px] gap-y-[14px] rounded-card bg-panel-soft px-[16px] py-[14px]">
          <div className="flex min-w-0 items-center gap-[12px]">
            <ShapeMark shape={done ? 'burst' : 'cookie5'} tint={done ? 'bg-ink' : 'bg-panel-strong'} className={`size-[36px] ${done ? 'text-on-ink' : 'text-ink'}`}>
              <svg aria-hidden viewBox="0 0 24 24" className="size-[17px]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d={done ? 'M6 12.5l4 4 8-9' : 'M12 6.5V12l3.5 2.5'} />
              </svg>
            </ShapeMark>
            <div className="flex min-w-0 flex-col">
              <h2 id="start-woche" className="m-0 text-body font-semibold text-ink">
                {done ? 'Wochenziel erreicht' : 'Diese Woche'}
              </h2>
              <p className="m-0 text-small text-prose">{row > 1 ? `${row} Wochen in Folge` : done ? 'Bis Montag zählt alles weiter.' : 'Bis Sonntagabend'}</p>
            </div>
          </div>
          <Row unit="Folgen" count={count.episodes} goal={goal.episodes} />
          <Row unit="Kapitel" count={count.chapters} goal={goal.chapters} />
          <Button size="sm" variant="quiet" onClick={() => setOpen(true)}>
            Ändern
          </Button>
        </section>
      ) : (
        <button type="button" data-week-goal="none" onClick={() => setOpen(true)} className="press self-start text-small text-ink underline decoration-rule underline-offset-[4px] hover:decoration-ink">
          Wochenziel setzen …
        </button>
      )}
      <GoalDialog open={open} onClose={() => setOpen(false)} />
    </>
  )
}
