/**
 * „Speichern“ in „Lesen“: everything is kept as it is changed anyway (as in the
 * Merkliste); the button writes the one database (`Sondra.sqlite`, Merkliste
 * and „Lesen“ together) at once, starts a round with Drive when that is on, and
 * says where it went — or, visibly, what did not work.
 *
 * The button and the line that answers it are two pieces (`SaveLesen`,
 * `SaveLesenLine`): the line is long („Gespeichert um 14:32 · auf diesem Gerät
 * · in der App · in Drive“) and, inside the row of buttons, pushed „Mehr“ and
 * the rest onto lines of their own. It stands on its own line instead. Each
 * place (`SavePlace`) keeps its own press, so the editor does not open with a
 * line about a press in the header.
 */

import { create } from 'zustand'

import { driveLinked, useDrive } from '../../../lib/googleDrive'
import { useLesenSync } from '../../../lib/lesenSyncState'
import { saveSondraDb, useSondraDb } from '../../../lib/sondraDb'
import { Button } from '../../ui/primitives'

const clock = (at: number) => new Date(at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })

export type SavePlace = 'header' | 'editor'

interface PressState {
  pressedAt: number
  busy: boolean
  /** The round with Drive after a press: it runs behind the line, never holding the button. */
  driveRound: 'idle' | 'running' | 'done'
}

const IDLE: PressState = { pressedAt: 0, busy: false, driveRound: 'idle' }
const usePress = create<Record<SavePlace, PressState>>(() => ({ header: IDLE, editor: IDLE }))
const setPress = (place: SavePlace, change: Partial<PressState>) => usePress.setState((all) => ({ [place]: { ...all[place], ...change } }))

async function save(place: SavePlace, driveOn: boolean): Promise<void> {
  setPress(place, { pressedAt: Date.now(), busy: true, driveRound: 'idle' })
  try {
    await saveSondraDb()
  } finally {
    setPress(place, { busy: false })
  }
  if (!driveOn) return
  setPress(place, { driveRound: 'running' })
  void Promise.all([import('../../../lib/lesenDrive'), import('../../../lib/lesenDriveIo')])
    .then(([{ syncLesenNow }, { driveIo }]) => syncLesenNow(driveIo))
    .catch(() => undefined)
    .finally(() => setPress(place, { driveRound: 'done' }))
}

export function useSaveLesen(place: SavePlace) {
  const saved = useSondraDb((state) => state.saved)
  const saving = useSondraDb((state) => state.saving)
  const problem = useSondraDb((state) => state.problem)
  const driveOn = useDrive((state) => driveLinked(state) && state.settings.lesen)
  const sync = useLesenSync()
  const { pressedAt, busy, driveRound } = usePress((all) => all[place])

  const driveWord =
    !driveOn || pressedAt === 0 ? null : driveRound === 'running' ? 'Drive: gleicht ab …' : driveRound === 'done' && sync.at >= pressedAt && !sync.problem ? 'in Drive' : null
  const where = saved ? ['auf diesem Gerät', saved.app ? 'in der App' : null, driveWord].filter(Boolean).join(' · ') : ''
  // A failed write (also the one 1.5 s after a change) is said in the header always, in the editor once pressed there.
  const line =
    problem && (pressedAt > 0 || place === 'header')
      ? { ok: false, text: problem }
      : pressedAt === 0
        ? null
        : busy || saving
          ? { ok: true, text: 'Speichert …' }
          : saved
            ? { ok: true, text: `Gespeichert um ${clock(saved.at)} · ${where}` }
            : null
  const driveProblem = pressedAt > 0 && driveOn && driveRound === 'done' && sync.problem ? sync.problem : null
  return { save: () => save(place, driveOn), busy: busy || saving, line, driveProblem }
}

/** The button alone; what it did is said by `SaveLesenLine` of the same place. */
export function SaveLesen({ place, size = 'sm', variant = 'quiet', onSaved }: { place: SavePlace; size?: 'sm' | 'md'; variant?: 'primary' | 'quiet'; onSaved?: () => void }) {
  const { save, busy } = useSaveLesen(place)
  return (
    <Button size={size} variant={variant} disabled={busy} onClick={() => void save().then(onSaved)} title="Alles von „Lesen“ jetzt in die Datenbank schreiben (Sondra.sqlite) — und nach Drive, wenn es verbunden ist">
      {busy ? 'Speichert …' : 'Speichern'}
    </Button>
  )
}

/** Where it went, on a line of its own; nothing until the button of this place was pressed. */
export function SaveLesenLine({ place, className = '' }: { place: SavePlace; className?: string }) {
  const { line, driveProblem } = useSaveLesen(place)
  if (!line && !driveProblem) return null
  return (
    <p className={`m-0 flex min-w-0 flex-wrap gap-x-[12px] gap-y-[2px] text-small ${className}`}>
      {line ? (
        <span role={line.ok ? 'status' : 'alert'} className={`min-w-0 break-words ${line.ok ? 'text-prose' : 'font-medium text-ink'}`}>
          {line.ok ? '' : '! '}
          {line.text}
        </span>
      ) : null}
      {driveProblem ? (
        <span role="alert" className="min-w-0 break-words font-medium text-ink">
          ! {driveProblem}
        </span>
      ) : null}
    </p>
  )
}
