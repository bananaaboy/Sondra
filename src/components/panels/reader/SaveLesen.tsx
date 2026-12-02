/**
 * „Speichern“ in „Lesen“: everything is kept as it is changed anyway (as in the
 * Merkliste); the button writes the one database (`Sondra.sqlite`, Merkliste
 * and „Lesen“ together) at once, starts a round with Drive when that is on, and
 * says where it went — or, visibly, what did not work.
 */

import { useState } from 'react'

import { driveLinked, useDrive } from '../../../lib/googleDrive'
import { useLesenSync } from '../../../lib/lesenSyncState'
import { saveSondraDb, useSondraDb } from '../../../lib/sondraDb'
import { Button } from '../../ui/primitives'

const clock = (at: number) => new Date(at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })

export function useSaveLesen() {
  const saved = useSondraDb((state) => state.saved)
  const saving = useSondraDb((state) => state.saving)
  const problem = useSondraDb((state) => state.problem)
  const driveOn = useDrive((state) => driveLinked(state) && state.settings.lesen)
  const sync = useLesenSync()
  const [pressedAt, setPressedAt] = useState(0)
  const [busy, setBusy] = useState(false)
  /** The round with Drive after a press: it runs behind the line, never holding the button. */
  const [driveRound, setDriveRound] = useState<'idle' | 'running' | 'done'>('idle')

  const save = async () => {
    const at = Date.now()
    setPressedAt(at)
    setBusy(true)
    try {
      await saveSondraDb()
    } finally {
      setBusy(false)
    }
    if (driveOn) {
      setDriveRound('running')
      void Promise.all([import('../../../lib/lesenDrive'), import('../../../lib/lesenDriveIo')])
        .then(([{ syncLesenNow }, { driveIo }]) => syncLesenNow(driveIo))
        .catch(() => undefined)
        .finally(() => setDriveRound('done'))
    }
  }

  const driveWord =
    !driveOn || pressedAt === 0 ? null : driveRound === 'running' ? 'Drive: gleicht ab …' : driveRound === 'done' && sync.at >= pressedAt && !sync.problem ? 'in Drive' : null
  const where = saved ? ['auf diesem Gerät', saved.app ? 'in der App' : null, driveWord].filter(Boolean).join(' · ') : ''
  const line = problem
    ? { ok: false, text: problem }
    : busy || saving
      ? { ok: true, text: 'Speichert …' }
      : saved && pressedAt > 0
        ? { ok: true, text: `Gespeichert um ${clock(saved.at)} · ${where}` }
        : null
  const driveProblem = pressedAt > 0 && driveOn && driveRound === 'done' && sync.problem ? sync.problem : null
  return { save, busy: busy || saving, line, driveProblem }
}

/** The button with the line that says where it went. */
export function SaveLesen({ size = 'sm', variant = 'quiet', onSaved }: { size?: 'sm' | 'md'; variant?: 'primary' | 'quiet'; onSaved?: () => void }) {
  const { save, busy, line, driveProblem } = useSaveLesen()
  return (
    <span className="inline-flex flex-wrap items-center gap-x-[10px] gap-y-[4px]">
      <Button size={size} variant={variant} disabled={busy} onClick={() => void save().then(onSaved)} title="Alles von „Lesen“ jetzt in die Datenbank schreiben (Sondra.sqlite) — und nach Drive, wenn es verbunden ist">
        {busy ? 'Speichert …' : 'Speichern'}
      </Button>
      {line ? (
        <span role={line.ok ? 'status' : 'alert'} className={`text-small ${line.ok ? 'text-prose' : 'font-medium text-ink'}`}>
          {line.ok ? '' : '! '}
          {line.text}
        </span>
      ) : null}
      {driveProblem ? (
        <span role="alert" className="text-small font-medium text-ink">
          ! {driveProblem}
        </span>
      ) : null}
    </span>
  )
}
