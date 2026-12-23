/** Downloads for later (1.3.10, Windows app): the window where the time is chosen, and what is planned. */
import { useEffect, useState } from 'react'

import { clockOf, missed, movePlan, nextAt, removePlan, startPlan, untilText, usePlans, whenText, type DownloadPlan } from '../../lib/downloadPlan'
import type { PowerAfter } from '../../lib/power'
import { PowerAfterSelect } from '../PowerAfter'
import { ShapeMark } from '../ShapeArt'
import { Button, Dialog, Notice, TextInput, Toggle } from '../ui/primitives'

/** Half a minute is often enough for „in 9 Std. 12 Min.“ */
function useNow(running: boolean): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!running) return
    setNow(Date.now())
    const every = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(every)
  }, [running])
  return now
}
const inAnHour = () => clockOf(Date.now() + 60 * 60_000)

export interface PlanChoice {
  at: number
  after: PowerAfter
  wake: boolean
}
/** Chooses the time for `count` downloads, or a new one for a plan that is there (`moving`). */
export function PlanDialog({ open, count, moving = false, inSession, onClose, onPlan }: { open: boolean; count: number; moving?: boolean; inSession: boolean; onClose: () => void; onPlan: (choice: PlanChoice) => void }) {
  const now = useNow(open)
  const [time, setTime] = useState('02:00')
  const [after, setAfter] = useState<PowerAfter>('none')
  const [wake, setWake] = useState(true)
  // „Danach“ is never kept from the last time: a switch from yesterday would turn the computer off.
  useEffect(() => {
    if (open) setAfter('none')
  }, [open])
  const at = nextAt(time, new Date(now))
  const quick = [
    { label: 'Nachts um 2', value: '02:00' },
    { label: 'Morgens um 6', value: '06:00' },
    { label: 'In einer Stunde', value: inAnHour() },
  ]
  return (
    <Dialog open={open} onClose={onClose} title={moving ? 'Neue Zeit' : count === 1 ? 'Später laden' : `${count} Downloads später laden`} size="md">
      <form
        className="flex flex-col gap-[16px]"
        data-plan-dialog
        onSubmit={(event) => {
          event.preventDefault()
          if (at !== null) onPlan({ at, after, wake })
        }}
      >
        <div className="flex flex-wrap items-end gap-[12px]">
          <label className="flex flex-col gap-[6px] text-small text-prose">
            Beginnt um
            <TextInput type="time" value={time} onChange={(event) => setTime(event.target.value)} required className="w-[132px]!" autoFocus />
          </label>
          <div role="group" aria-label="Vorschläge" className="flex flex-wrap gap-[6px] pb-[4px]">
            {quick.map(({ label, value }) => (
              <button key={label} type="button" aria-pressed={time === value} onClick={() => setTime(value)} className={`press rounded-pill px-[12px] py-[7px] text-small ${time === value ? 'bg-ink text-on-ink' : 'bg-panel-soft text-ink hover:bg-panel-mid'}`}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <p className="m-0 max-w-none text-body text-ink" role="status" data-plan-when>
          {at === null ? 'Geben Sie eine Uhrzeit ein.' : `Beginnt ${whenText(at, new Date(now))}, ${untilText(at, now)}`.replace(/\.?$/, '.')}
        </p>
        {moving ? null : (
          <>
            <Toggle label="Computer bis dahin wach halten" checked={wake} onChange={setWake} hint="Er geht nicht in den Ruhezustand; der Bildschirm darf ausgehen. Ein Laptop braucht dafür das Netzteil." />
            <PowerAfterSelect value={after} onChange={setAfter} />
          </>
        )}
        {inSession && after !== 'none' ? (
          <Notice tone="warn" title="Die Dateien gingen in die Sitzung">
            Danach geht der Computer aus. Wählen Sie unter „Wohin die Datei geht“ besser einen Ordner oder Google Drive.
          </Notice>
        ) : null}
        <p className="m-0 max-w-none text-small text-prose">Sondra muss dann noch laufen. Das Fenster darf zu sein: Sondra steht dann neben der Uhr.</p>
        <div className="flex flex-wrap gap-[8px]">
          <Button type="submit" disabled={at === null}>
            {moving ? 'Zeit ändern' : 'Planen'}
          </Button>
          <Button type="button" variant="quiet" onClick={onClose}>
            Abbrechen
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

function PlanRow({ plan, now, shut, onMove }: { plan: DownloadPlan; now: number; shut: boolean; onMove: () => void }) {
  const late = missed(plan, now)
  const [all, setAll] = useState(false)
  const shown = shut ? [] : plan.items.slice(0, all ? undefined : 3)
  return (
    <li className="flex max-w-none flex-col gap-[8px] border-t border-rule/60 py-[12px] first:border-t-0" data-plan={plan.id}>
      <div className="flex flex-wrap items-center justify-between gap-x-[16px] gap-y-[8px]">
        <p className="m-0 max-w-none text-body text-ink">
          <b className="font-semibold">{plan.items.length === 1 ? 'Ein Download' : `${plan.items.length} Downloads`}</b> {whenText(plan.at, new Date(now))}
          <span className="text-prose">
            {late ? ' — verpasst, Sondra war nicht offen' : ` — ${untilText(plan.at, now)}`}
            {plan.after === 'none' ? '' : plan.after === 'shutdown' ? ', danach herunterfahren' : ', danach Ruhezustand'}
          </span>
        </p>
        <div className="flex flex-wrap gap-[8px]">
          <Button size="sm" variant={late ? 'primary' : 'quiet'} onClick={() => startPlan(plan)}>
            Jetzt laden
          </Button>
          <Button size="sm" variant="quiet" onClick={onMove}>
            Neue Zeit
          </Button>
          <Button size="sm" variant="quiet" onClick={() => removePlan(plan.id)}>
            Entfernen
          </Button>
        </div>
      </div>
      {shut ? (
        <p className="m-0 max-w-none text-small text-prose">Die Titel stehen nach dem Entsperren da.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-[2px] p-0">
          {shown.map((item) => (
            <li key={item.url} className="max-w-none truncate text-small text-prose" title={item.url}>
              {item.title}
            </li>
          ))}
        </ul>
      )}
      {!shut && plan.items.length > 3 ? (
        <button type="button" onClick={() => setAll(!all)} className="press self-start rounded-nav text-small text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink">
          {all ? 'Weniger zeigen' : `${plan.items.length - 3} weitere zeigen`}
        </button>
      ) : null}
    </li>
  )
}

/** What is planned; nothing at all while nothing is. */
export function PlannedDownloads({ shut }: { shut: boolean }) {
  const plans = usePlans((state) => state.plans)
  const now = useNow(plans.length > 0)
  const [moving, setMoving] = useState<string | null>(null)
  if (plans.length === 0) return null
  return (
    <section aria-label="Geplante Downloads" className="rise flex flex-col gap-[8px]" data-planned>
      <h3 className="m-0 flex items-center gap-[10px] text-subheading text-ink">
        <ShapeMark shape="cookie9" tint="bg-panel-mid" />
        Geplant
      </h3>
      <ul className="m-0 flex list-none flex-col p-0">
        {plans.map((plan) => (
          <PlanRow key={plan.id} plan={plan} now={now} shut={shut} onMove={() => setMoving(plan.id)} />
        ))}
      </ul>
      <PlanDialog
        open={moving !== null}
        count={1}
        moving
        inSession={false}
        onClose={() => setMoving(null)}
        onPlan={({ at }) => {
          if (moving) movePlan(moving, at)
          setMoving(null)
        }}
      />
    </section>
  )
}
